// Keep the original decimal strings, including trailing zeros. An absent
// optional value may have a default. An ambiguous value (null) never does.
import { ONE, parseDecimal } from './decimal.mjs';
import { historicalProfiles } from './historical-profiles.mjs';
import { all, ns } from './document-fields.mjs';

export { one, money, value };

function one(node, name) {
    if (node == null) return node;
    const matches = all(node, name);
    return matches.length > 1 ? null : matches[0];
}
function scalar(node) {
    if (node == null) return node;
    const raw = node.content;
    if (raw.length > 256) return null;
    const text = raw.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
    return text && text.length <= 130 ? text : null;
}
const leaf = node => node?.get('*') ? null : scalar(node);
const value = (node, name) => leaf(one(node, name));
const attr = (node, name) => node == null ? node : scalar(node.get('@' + name) ?? undefined);
const isCurrency = code => /^[A-Z]{3}$/.test(code);

function money(node, currency, required) {
    if (node == null) return node;
    const code = attr(node, 'currencyID');
    if (code !== currency && (required || code !== undefined)) return null;
    return leaf(node);
}

function indicator(text) {
    if (text === 'true' || text === '1') return true;
    if (text === 'false' || text === '0') return false;
    return null;
}

function tax(node, cii) {
    if (node == null) return { category: node, rate: node };
    const scheme = cii ? value(node, 'ram:TypeCode') : value(one(node, 'cac:TaxScheme'), 'cbc:ID');
    if (scheme !== 'VAT') return { category: null, rate: null };
    return {
        category: value(node, cii ? 'ram:CategoryCode' : 'cbc:ID'),
        rate: value(node, cii ? 'ram:RateApplicablePercent' : 'cbc:Percent')
    };
}

function adjustments(node, currency, cii) {
    return all(node, cii ? 'ram:SpecifiedTradeAllowanceCharge' : 'cac:AllowanceCharge').map(entry => ({
        charge: indicator(cii ? value(one(entry, 'ram:ChargeIndicator'), 'udt:Indicator') : value(entry, 'cbc:ChargeIndicator')),
        amount: money(one(entry, cii ? 'ram:ActualAmount' : 'cbc:Amount'), currency, !cii),
        basis: money(one(entry, cii ? 'ram:BasisAmount' : 'cbc:BaseAmount'), currency, !cii),
        percent: value(entry, cii ? 'ram:CalculationPercent' : 'cbc:MultiplierFactorNumeric'),
        tax: tax(one(entry, cii ? 'ram:CategoryTradeTax' : 'cac:TaxCategory'), cii)
    }));
}

function ciiPrices(agreement, quantity, currency) {
    const net = one(agreement, 'ram:NetPriceProductTradePrice');
    const gross = one(agreement, 'ram:GrossPriceProductTradePrice');
    const basis = one(net, 'ram:BasisQuantity');
    const grossBasis = one(gross, 'ram:BasisQuantity');
    const baseQuantity = leaf(basis);
    const baseUnit = attr(basis, 'unitCode');
    const grossUnit = attr(grossBasis, 'unitCode');
    const unit = attr(quantity, 'unitCode');
    const netCount = basis === undefined ? ONE : parseDecimal(baseQuantity);
    const grossCount = grossBasis === undefined ? ONE : parseDecimal(leaf(grossBasis));
    const sameBasis = netCount !== null && netCount > 0n && netCount === grossCount &&
        baseUnit !== null && grossUnit !== null &&
        (baseUnit ?? unit) === (grossUnit ?? unit);
    const discounts = all(gross, 'ram:AppliedTradeAllowanceCharge').map(entry =>
        indicator(value(one(entry, 'ram:ChargeIndicator'), 'udt:Indicator')) === false ?
            money(one(entry, 'ram:ActualAmount'), currency, false) ?? null : null);
    return {
        price: money(one(net, 'ram:ChargeAmount'), currency, false), baseQuantity, baseUnit,
        grossPrice: gross === undefined ? undefined : sameBasis ? money(one(gross, 'ram:ChargeAmount'), currency, false) ?? null : null,
        discount: gross === null || discounts.length > 1 ? null : discounts[0],
        ...(discounts.length > 1 ? { discounts } : {})
    };
}

function ciiLine(node, index, settlement, currency) {
    const quantity = one(one(node, 'ram:SpecifiedLineTradeDelivery'), 'ram:BilledQuantity');
    const totals = one(settlement, 'ram:SpecifiedTradeSettlementLineMonetarySummation');
    return {
        index, quantity: leaf(quantity), unit: attr(quantity, 'unitCode'),
        ...ciiPrices(one(node, 'ram:SpecifiedLineTradeAgreement'), quantity, currency),
        amount: money(one(totals, 'ram:LineTotalAmount'), currency, false),
        tax: tax(one(settlement, 'ram:ApplicableTradeTax'), true),
        adjustments: adjustments(settlement, currency, true)
    };
}

function ublLine(node, index, credit, currency) {
    const quantity = one(node, credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity');
    const price = one(node, 'cac:Price');
    const basis = one(price, 'cbc:BaseQuantity');
    const discount = one(price, 'cac:AllowanceCharge');
    const validDiscount = indicator(value(discount, 'cbc:ChargeIndicator')) === false;
    return {
        index, quantity: leaf(quantity), unit: attr(quantity, 'unitCode'),
        price: money(one(price, 'cbc:PriceAmount'), currency, true),
        baseQuantity: leaf(basis), baseUnit: attr(basis, 'unitCode'),
        grossPrice: money(one(discount, 'cbc:BaseAmount'), currency, true),
        discount: validDiscount ? money(one(discount, 'cbc:Amount'), currency, true) ?? null :
            discount === undefined ? undefined : null,
        amount: money(one(node, 'cbc:LineExtensionAmount'), currency, true),
        tax: tax(one(one(node, 'cac:Item'), 'cac:ClassifiedTaxCategory'), false),
        adjustments: adjustments(node, currency, false)
    };
}

// BT-110 and BT-111 may appear in either order. Never substitute the
// accounting-currency total or combine its groups with the document total.
function vatTotal(nodes, currency, cii) {
    if (nodes.length > 2) return null;
    let selected;
    for (const node of nodes) {
        const amount = cii ? node : one(node, 'cbc:TaxAmount');
        const code = attr(amount, 'currencyID');
        if (!isCurrency(code)) return null;
        if (code === currency) {
            if (selected) return null;
            selected = node;
        } else if (!cii && node.get('cac:TaxSubtotal', ns)) return null;
    }
    return nodes.length && !selected ? null : selected;
}

function readAmounts(header, currency, lines, totals, cii) {
    const amount = name => money(one(totals, name), currency, !cii);
    const vat = vatTotal(cii ? all(totals, 'ram:TaxTotalAmount') : all(header, 'cac:TaxTotal'), currency, cii);
    const groups = cii ? all(header, 'ram:ApplicableTradeTax') : all(vat, 'cac:TaxSubtotal');
    if (groups.length > 256) return { problem: 'Das Prüflimit von 256 Steuergruppen ist überschritten.' };
    const changes = adjustments(header, currency, cii);
    // FeRD EXTENDED adds freight to BT-108 and the corresponding BT-116.
    if (cii) {
        for (const charge of all(header, 'ram:SpecifiedLogisticsServiceCharge')) {
            changes.push({
                charge: true, amount: money(one(charge, 'ram:AppliedAmount'), currency, false),
                basis: undefined, percent: undefined, tax: tax(one(charge, 'ram:AppliedTradeTax'), true)
            });
        }
    }
    return {
        currency, lines, adjustments: changes,
        taxes: groups.map(group => ({
            ...tax(cii ? group : one(group, 'cac:TaxCategory'), cii),
            basis: money(one(group, cii ? 'ram:BasisAmount' : 'cbc:TaxableAmount'), currency, !cii),
            amount: money(one(group, cii ? 'ram:CalculatedAmount' : 'cbc:TaxAmount'), currency, !cii)
        })),
        totals: {
            lines: amount(cii ? 'ram:LineTotalAmount' : 'cbc:LineExtensionAmount'),
            charges: amount(cii ? 'ram:ChargeTotalAmount' : 'cbc:ChargeTotalAmount'),
            allowances: amount(cii ? 'ram:AllowanceTotalAmount' : 'cbc:AllowanceTotalAmount'),
            net: amount(cii ? 'ram:TaxBasisTotalAmount' : 'cbc:TaxExclusiveAmount'),
            vat: totals === null && cii ? null : leaf(cii ? vat : one(vat, 'cbc:TaxAmount')),
            gross: amount(cii ? 'ram:GrandTotalAmount' : 'cbc:TaxInclusiveAmount'),
            prepaid: amount(cii ? 'ram:TotalPrepaidAmount' : 'cbc:PrepaidAmount'),
            rounding: amount(cii ? 'ram:RoundingAmount' : 'cbc:PayableRoundingAmount'),
            due: amount(cii ? 'ram:DuePayableAmount' : 'cbc:PayableAmount')
        }
    };
}

export function readAmountEvidence(doc) {
    if (doc.dtd) return { problem: 'DTD und Entitäten sind nicht erlaubt.' };
    const cii = one(doc, '/rsm:CrossIndustryInvoice');
    const credit = one(doc, '/cn:CreditNote');
    const root = cii ?? credit ?? one(doc, '/inv:Invoice');
    if (!root) return { problem: 'Unterstützt werden CII-Rechnungen sowie UBL Invoice und CreditNote.' };
    const scope = cii ? one(root, 'rsm:SupplyChainTradeTransaction') : root;
    const header = cii ? one(scope, 'ram:ApplicableHeaderTradeSettlement') : root;
    const currency = value(header, cii ? 'ram:InvoiceCurrencyCode' : 'cbc:DocumentCurrencyCode');
    if (!isCurrency(currency)) return { problem: 'Die Abrechnung und ihre Rechnungswährung müssen eindeutig sein.' };
    const rows = all(scope, cii ? 'ram:IncludedSupplyChainTradeLineItem' : credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine');
    const adjustmentPath = cii ?
        './/ram:SpecifiedTradeAllowanceCharge | .//ram:AppliedTradeAllowanceCharge | .//ram:SpecifiedLogisticsServiceCharge' :
        './/cac:AllowanceCharge';
    if (rows.length > 5000 || all(scope, adjustmentPath).length > 5000) {
        return { problem: 'Das Prüflimit von 5.000 Positionen oder 5.000 Zu- und Abschlägen ist überschritten.' };
    }
    const lines = [];
    for (const [i, node] of rows.entries()) {
        if (!cii) {
            lines.push(ublLine(node, i + 1, credit, currency));
            continue;
        }
        // FeRD EXTENDED counts BT-131 for unmarked and DETAIL lines only.
        const kind = value(one(node, 'ram:AssociatedDocumentLineDocument'), 'ram:LineStatusReasonCode');
        if (kind === 'GROUP' || kind === 'INFORMATION') continue;
        const settlement = one(node, 'ram:SpecifiedLineTradeSettlement');
        if ((kind !== undefined && kind !== 'DETAIL') || settlement === null) {
            return { problem: 'Die Abrechnung der Position ' + (i + 1) + ' ist nicht eindeutig.' };
        }
        lines.push(ciiLine(node, i + 1, settlement, currency));
    }
    const totals = one(header, cii ? 'ram:SpecifiedTradeSettlementHeaderMonetarySummation' : 'cac:LegalMonetaryTotal');
    const data = readAmounts(header, currency, lines, totals, !!cii);
    if (data.problem) return data;
    if (cii) {
        const context = one(root, 'rsm:ExchangedDocumentContext');
        const guideline = one(context, 'ram:GuidelineSpecifiedDocumentContextParameter');
        // MINIMUM since 2.1 cannot express BT-113 or BT-114. BT-24 alone
        // does not distinguish it from the shared 2.0.1 schema.
        if (historicalProfiles.MINIMUM.includes(value(guideline, 'ram:ID'))) data.minimum = true;
    }
    return { syntax: cii ? 'cii' : credit ? 'ubl-creditnote' : 'ubl-invoice', ...data };
}
