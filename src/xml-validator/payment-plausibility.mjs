import { decimalText, parseDecimal, percentOf } from './decimal.mjs';
import { money, one, value } from './amount-evidence.mjs';
import { all, calendarDate, ciiDate, leaf } from './document-fields.mjs';

// Compare BT-9 only for an outstanding amount. A CII date on an optional
// discount, penalty or installment is not evidence of the final deadline.
function checkDate(root, settlement, syntax, due, audit) {
    const cii = syntax === 'cii';
    const dates = cii ? all(settlement,
        'ram:SpecifiedTradePaymentTerms[not(ram:ApplicableTradePaymentDiscountTerms or ' +
        'ram:ApplicableTradePaymentPenaltyTerms or ram:PartialPaymentAmount)]/ram:DueDateDateTime') :
        all(root, syntax === 'ubl-invoice' ? 'cbc:DueDate' : 'cac:PaymentMeans/cbc:PaymentDueDate');
    if (!dates.length || (due !== null && due <= 0n)) return;
    if (due === null || dates.length !== 1) return audit.skip();

    const issue = cii ? ciiDate(one(one(one(root, 'rsm:ExchangedDocument'), 'ram:IssueDateTime'), 'udt:DateTimeString')) :
        calendarDate(value(root, 'cbc:IssueDate'));
    const deadline = cii ? ciiDate(one(dates[0], 'udt:DateTimeString')) : calendarDate(leaf(dates[0]));
    if (!issue || !deadline) return audit.skip();
    if (deadline >= issue) return audit.ok();
    audit.review({
        id: 'payment-date', title: 'Fälligkeit vor Rechnungsdatum', location: 'BT-9 / BT-2',
        detail: 'Der positive Zahlbetrag ist bereits vor dem Ausstellungsdatum fällig. Bitte Zahlungsvereinbarung und Termine prüfen.'
    });
}

function checkDiscount(term, index, currency, audit) {
    const discounts = all(term, 'ram:ApplicableTradePaymentDiscountTerms');
    if (!discounts.length) return;
    if (discounts.length !== 1) return audit.skip();
    const [discount] = discounts;
    // Never use the invoice total as an assumed discount basis.
    const basis = parseDecimal(money(one(discount, 'ram:BasisAmount'), currency, false));
    const rate = parseDecimal(value(discount, 'ram:CalculationPercent'));
    const actual = parseDecimal(money(one(discount, 'ram:ActualDiscountAmount'), currency, false));
    if (basis === null || rate === null || actual === null) return audit.skip();
    audit.compare('payment-discount', 'Skontobetrag', 'Zahlungsbedingung ' + (index + 1),
        decimalText(actual), decimalText(percentOf(basis, rate)), currency,
        'Der Skontobetrag wird aus der angegebenen Skontobasis und dem Prozentsatz berechnet.');
}

function checkInstallments(terms, cii, due, { currency, totals }, audit) {
    const marker = cii ? 'ram:PartialPaymentAmount' : 'cbc:InstallmentDueDate';
    if (!terms.some(term => all(term, marker).length)) return;
    // A single partial amount need not settle the invoice. Alternatives,
    // advances and payments in different currencies make the sum ambiguous.
    if (terms.length < 2 || due === null || due <= 0n ||
        (totals.prepaid !== undefined && parseDecimal(totals.prepaid) !== 0n)) return audit.skip();
    const alternatives = cii ? 'ram:ApplicableTradePaymentDiscountTerms | ram:ApplicableTradePaymentPenaltyTerms' :
        'cbc:SettlementDiscountPercent | cbc:SettlementDiscountAmount | cbc:PenaltySurchargePercent | cbc:PenaltyAmount | ' +
        'cbc:PrepaidPaymentReferenceID | cac:ExchangeRate';
    let sum = 0n;
    for (const term of terms) {
        if (all(term, alternatives).length || (!cii && !calendarDate(value(term, marker)))) return audit.skip();
        const amount = parseDecimal(money(one(term, cii ? marker : 'cbc:Amount'), currency, !cii));
        if (amount === null || amount < 0n) return audit.skip();
        sum += amount;
    }
    audit.compare('payment-installments', 'Summe der Teilzahlungen', 'Zahlungsbedingungen / BT-115',
        totals.due, decimalText(sum), currency,
        'Bitte prüfen, ob die genannten Teilzahlungen zusammen den offenen Zahlbetrag decken.');
}

export function checkPaymentTerms(doc, evidence, audit) {
    const { syntax, currency, totals } = evidence;
    const cii = syntax === 'cii';
    const root = one(doc, cii ? '/rsm:CrossIndustryInvoice' : syntax === 'ubl-invoice' ? '/inv:Invoice' : '/cn:CreditNote');
    const settlement = cii ? one(one(root, 'rsm:SupplyChainTradeTransaction'), 'ram:ApplicableHeaderTradeSettlement') : root;
    if (!settlement) return audit.skip();
    const terms = all(settlement, cii ? 'ram:SpecifiedTradePaymentTerms' : 'cac:PaymentTerms');
    if (terms.length > 256) return audit.skip();
    const due = parseDecimal(totals.due);
    checkDate(root, settlement, syntax, due, audit);
    if (cii) terms.forEach((term, index) => checkDiscount(term, index, currency, audit));
    checkInstallments(terms, cii, due, evidence, audit);
}
