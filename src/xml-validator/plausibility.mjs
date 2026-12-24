// Advisory calculations are independent of schema, Schematron and tax-law
// assessments. Each equation uses reported operands, never corrected results.
import { readAmountEvidence } from './amount-evidence.mjs';
import { ONE, decimalText, parseDecimal, percentOf, roundMoney } from './decimal.mjs';
import { checkPaymentTerms } from './payment-plausibility.mjs';

const decimal = x => typeof x === 'bigint' ? x : parseDecimal(x);
const optional = x => x === undefined ? 0n : decimal(x);
const negate = x => x === null ? null : -x;
function sum(values) {
    let total = 0n;
    for (const value of values) {
        const amount = decimal(value);
        if (amount === null) return null;
        total += amount;
    }
    return total;
}

export function unassessedPlausibility(scopeDetail) {
    return { status: 'not-assessed', currency: '', checked: 0, open: 0, findings: [], truncated: false, scopeDetail };
}

function createAudit(currency) {
    let checked = 0, open = 0, truncated = false;
    const findings = [];
    const gaps = new Set();
    function skip(reason = 'Zahlungsbedingungen') {
        open++;
        if (gaps.size < 3) gaps.add(reason);
    }
    function review(finding) {
        checked++;
        if (findings.length < 100) findings.push(finding);
        else truncated = true;
    }
    function compare(id, title, location, reported, calculated, unit, detail) {
        const actual = decimal(reported), expected = decimal(calculated);
        if (actual === null || expected === null) skip(location);
        else if (actual === expected) checked++;
        else review({ id, title, location, detail, unit, actual: decimalText(actual),
            expected: decimalText(expected), difference: decimalText(actual - expected) });
    }
    return {
        review, compare, skip, ok() { checked++; },
        money(id, title, location, actual, expected, detail) {
            compare(id, title, location, actual, expected, currency, detail);
        },
        result() {
            const status = findings.length ? 'review' : !checked ? 'not-assessed' : open ? 'partial' : 'consistent';
            const scopeDetail = 'Lokale Nachrechnung in ' + currency + ' mit zwei Nachkommastellen. '
                + 'Halbe Cent werden vom Nullpunkt weg gerundet. Differenz = angegeben minus berechnet. '
                + 'Nur strukturierte Zahlungsbedingungen werden berücksichtigt.'
                + (open ? ' Offen wegen fehlender oder nicht vergleichbarer Angaben, unter anderem bei ' + [...gaps].join(', ') + '.' : '');
            return { status, currency, checked, open, findings, truncated, scopeDetail };
        }
    };
}

function signed(entry) {
    const amount = decimal(entry.amount);
    return entry.charge === true ? amount : entry.charge === false ? negate(amount) : null;
}

function checkAdjustments(entries, location, audit) {
    for (const [i, entry] of entries.entries()) {
        if (entry.percent === undefined && entry.basis === undefined) continue;
        audit.money('adjustment-amount', 'Zu- oder Abschlag nach Prozentsatz', location + ' · Zu-/Abschlag ' + (i + 1),
            entry.amount, percentOf(decimal(entry.basis), decimal(entry.percent)),
            'Bezugsbetrag mal Prozentsatz, geteilt durch 100.');
    }
}

function checkLine(line, audit) {
    const where = 'Position ' + line.index;
    const price = decimal(line.price);
    if (line.grossPrice !== undefined || line.discount !== undefined) {
        const discount = line.discounts ? sum(line.discounts) : optional(line.discount);
        audit.money('unit-price', 'Nettopreis je Preisbasismenge', where + ' · BT-146',
            price, sum([line.grossPrice, negate(discount)]), 'Bruttopreis vor Preisnachlass abzüglich Preisnachlass.');
    }
    checkAdjustments(line.adjustments, where, audit);
    const quantity = decimal(line.quantity);
    const base = line.baseQuantity === undefined ? ONE : decimal(line.baseQuantity);
    if (!line.unit || (line.baseUnit !== undefined && line.baseUnit !== line.unit)
        || quantity === null || price === null || base === null || base <= 0n) {
        audit.skip(where + ' · Menge oder Preisbasis');
        return;
    }
    const subtotal = roundMoney(price * quantity, base);
    const changes = line.adjustments.map(entry => roundMoney(signed(entry)));
    audit.money('line-amount', 'Nettobetrag der Position', where + ' · BT-131',
        line.amount, sum([subtotal, ...changes]),
        'Menge mal Nettopreis geteilt durch Preisbasismenge, gerundet und um die Zu- und Abschläge der Position ergänzt.');
}

const zeroCategories = new Set(['AE', 'E', 'G', 'K', 'O', 'Z']);
function taxRate({ category, rate }) {
    if (zeroCategories.has(category)) return optional(rate) === 0n ? 0n : null;
    if (!['S', 'L', 'M'].includes(category)) return null;
    const percentage = decimal(rate);
    return percentage !== null && percentage >= 0n ? percentage : null;
}

function taxKey(tax) {
    const rate = taxRate(tax);
    return rate === null ? null : tax.category + '/' + rate;
}

function checkTaxes({ lines, adjustments, taxes, totals }, audit) {
    // Match by category AND numeric rate. Repeated groups do not provide
    // enough information to allocate individual contributors between them.
    const bases = new Map(), duplicates = new Set();
    for (const tax of taxes) {
        const key = taxKey(tax);
        if (bases.has(key)) duplicates.add(key);
        bases.set(key, 0n);
    }
    let complete = lines.length > 0;
    function contribute(tax, value) {
        const key = taxKey(tax);
        if (key === null || !bases.has(key)) complete = false;
        else bases.set(key, sum([bases.get(key), value]));
    }
    for (const line of lines) contribute(line.tax, line.amount);
    for (const entry of adjustments) contribute(entry.tax, signed(entry));
    for (const [index, tax] of taxes.entries()) {
        const rate = taxRate(tax);
        const key = taxKey(tax);
        const where = 'Steuergruppe ' + (index + 1)
            + (rate === null ? '' : ' · ' + tax.category + ' ' + decimalText(rate).replace('.', ',') + ' %');
        const expected = complete && key !== null && !duplicates.has(key) ? bases.get(key) : null;
        audit.money('vat-basis', 'Steuerbemessungsgrundlage', where + ' · BT-116', tax.basis, expected,
            'Positionsbeträge und Zu- und Abschläge der Rechnung mit derselben Steuerkategorie und demselben Satz.');
        audit.money('vat-amount', 'Umsatzsteuer der Steuergruppe', where + ' · BT-117',
            tax.amount, percentOf(decimal(tax.basis), rate), 'Bemessungsgrundlage mal Steuersatz, geteilt durch 100.');
    }
    audit.money('vat-total', 'Umsatzsteuer insgesamt', 'Rechnung · BT-110', totals.vat,
        taxes.length ? sum(taxes.map(tax => tax.amount)) : null, 'Summe der angegebenen Steuerbeträge in Rechnungswährung.');
}

function adjustmentTotal(adjustments, charge, reported, audit) {
    const entries = adjustments.filter(entry => entry.charge === charge);
    const ambiguous = adjustments.some(entry => entry.charge === null);
    if (reported === undefined && !entries.length && !ambiguous) return 0n;
    const calculated = ambiguous ? null : sum(entries.map(entry => entry.amount));
    audit.money(charge ? 'charges' : 'allowances', charge ? 'Summe der Zuschläge' : 'Summe der Abschläge',
        charge ? 'Rechnung · BT-108' : 'Rechnung · BT-107', reported, calculated,
        'Summe der Einzelbeträge auf Rechnungsebene ohne die bereits in den Positionen enthaltenen Beträge.');
    return reported === undefined ? calculated : decimal(reported);
}

function checkAmounts({ lines, adjustments, taxes, totals, minimum }, audit) {
    for (const line of lines) checkLine(line, audit);
    audit.money('line-sum', 'Summe der Positionsbeträge', 'Rechnung · BT-106', totals.lines,
        lines.length ? sum(lines.map(line => line.amount)) : null, 'Summe der abgerechneten Nettopositionen.');
    checkAdjustments(adjustments, 'Rechnung', audit);
    const charges = adjustmentTotal(adjustments, true, totals.charges, audit);
    const allowances = adjustmentTotal(adjustments, false, totals.allowances, audit);
    audit.money('net', 'Nettorechnungsbetrag', 'Rechnung · BT-109', totals.net,
        sum([totals.lines, charges, negate(allowances)]), 'Positionssumme zuzüglich Zuschläge und abzüglich Abschläge.');
    checkTaxes({ lines, adjustments, taxes, totals }, audit);
    audit.money('gross', 'Bruttorechnungsbetrag', 'Rechnung · BT-112', totals.gross,
        sum([totals.net, totals.vat]), 'Nettorechnungsbetrag zuzüglich der angegebenen Umsatzsteuer.');
    // MINIMUM can report a lower balance without representing the advance.
    if (minimum && totals.prepaid === undefined) {
        audit.skip('MINIMUM · Vorauszahlungen und Rundung');
        return;
    }
    audit.money('due', 'Offener Zahlbetrag', 'Rechnung · BT-115', totals.due,
        sum([totals.gross, negate(optional(totals.prepaid)), optional(totals.rounding)]),
        'Bruttorechnungsbetrag abzüglich Vorauszahlungen, zuzüglich des vorzeichenbehafteten Rundungsbetrags.');
}

export function assessPlausibilityDocument(doc) {
    const evidence = readAmountEvidence(doc);
    if (evidence.problem) return unassessedPlausibility(evidence.problem);
    const audit = createAudit(evidence.currency);
    checkAmounts(evidence, audit);
    checkPaymentTerms(doc, evidence, audit);
    return audit.result();
}
