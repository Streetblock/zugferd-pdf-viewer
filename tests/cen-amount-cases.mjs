// Fixed decimal strings keep the EU expectations independent of JavaScript
// floating point and of any calculations performed by the viewer.
const amount = (name, value) => value === undefined ? '' : `<ram:${name}>${value}</ram:${name}>`;

function adjustment(charge, value) {
    if (value === undefined) return '';
    return '<ram:SpecifiedTradeAllowanceCharge>'
        + `<ram:ChargeIndicator><udt:Indicator>${charge}</udt:Indicator></ram:ChargeIndicator>`
        + amount('ActualAmount', value) + `<ram:Reason>${charge ? 'Versand' : 'Rabatt'}</ram:Reason>`
        + '<ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode>'
        + '<ram:RateApplicablePercent>19</ram:RateApplicablePercent></ram:CategoryTradeTax>'
        + '</ram:SpecifiedTradeAllowanceCharge>';
}

export function cenAmountCases(xml) {
    const cases = [];
    function add(id, { lines = ['100.00'], sum = lines[0], allowance, charge, allowanceTotal = allowance,
        chargeTotal = charge, net = sum, basis = net, vat = '19.00', vatTotal = vat, gross = '119.00',
        rounding, prepaid, due = gross }, fatal = []) {
        const input = xml.replace(/<ram:IncludedSupplyChainTradeLineItem>[\s\S]*?<\/ram:IncludedSupplyChainTradeLineItem>/,
            line => lines.map((value, i) => line.replace('<ram:LineID>1<', `<ram:LineID>${i + 1}<`)
                .replaceAll('>100.00<', '>' + value + '<')).join(''))
            .replace('<ram:BasisAmount>100.00<', '<ram:BasisAmount>' + basis + '<')
            .replace('<ram:CalculatedAmount>19.00<', '<ram:CalculatedAmount>' + vat + '<')
            .replace('<ram:SpecifiedTradePaymentTerms>', adjustment(false, allowance) + adjustment(true, charge) + '$&')
            .replace(/<ram:SpecifiedTradeSettlementHeaderMonetarySummation>[\s\S]*?<\/ram:SpecifiedTradeSettlementHeaderMonetarySummation>/,
                '<ram:SpecifiedTradeSettlementHeaderMonetarySummation>'
                + amount('LineTotalAmount', sum) + amount('ChargeTotalAmount', chargeTotal)
                + amount('AllowanceTotalAmount', allowanceTotal) + amount('TaxBasisTotalAmount', net)
                + `<ram:TaxTotalAmount currencyID="EUR">${vatTotal}</ram:TaxTotalAmount>`
                + amount('RoundingAmount', rounding) + amount('GrandTotalAmount', gross)
                + amount('TotalPrepaidAmount', prepaid) + amount('DuePayableAmount', due)
                + '</ram:SpecifiedTradeSettlementHeaderMonetarySummation>');
        cases.push({ id, xml: input, fatal });
    }

    // BT-106 and BT-131. Change the reported sum and the dependent totals
    // together, leaving the correct category basis to isolate BR-CO-10.
    const cents = { lines: ['0.10', '0.20'], sum: '0.30', vat: '0.06', gross: '0.36' };
    add('decimal-line-sum', cents);
    add('decimal-line-sum-off-cent', { ...cents, sum: '0.31', basis: '0.30', gross: '0.37' }, ['BR-CO-10']);
    add('line-extra-decimal', { lines: ['100.000'], sum: '100.00' }, ['BR-DEC-23']);

    // The exact difference 201.48 - 7.05 = 194.43 is also a regression
    // for the original 2.0.1 XPath 1.0 equality check in FeRD-P36-7.
    const discount = { lines: ['201.48'], allowance: '7.05', net: '194.43', vat: '36.94', gross: '231.37' };
    add('allowance-decimal-exact', discount);
    add('allowance-net-off-cent', { ...discount, net: '194.42', gross: '231.36' }, ['BR-CO-13', 'BR-S-08']);
    const both = { allowance: '10.00', charge: '5.00', net: '95.00', vat: '18.05', gross: '113.05' };
    add('allowance-and-charge', both);
    add('allowance-total-off-cent', { ...both, allowanceTotal: '10.01' }, ['BR-CO-11', 'BR-CO-13']);
    add('charge-total-off-cent', { ...both, chargeTotal: '5.01' }, ['BR-CO-12', 'BR-CO-13']);
    add('allowance-extra-decimal', { ...both, allowance: '10.000', allowanceTotal: '10.00' }, ['BR-DEC-01']);
    add('charge-extra-decimal', { ...both, charge: '5.000', chargeTotal: '5.00' }, ['BR-DEC-05']);

    // At 19 % the half-cent 19.095 rounds to 19.10. In CII 1.3.17
    // BR-S-09 uses a strict one-unit tolerance while BR-CO-17 includes
    // the boundary. An empty fatal list describes the artefact's verdict.
    const half = { lines: ['100.50'], vat: '19.10', gross: '119.60' };
    add('vat-half-cent', half);
    add('vat-inside-tolerance', { ...half, vat: '20.09', gross: '120.59' });
    add('vat-at-tolerance', { ...half, vat: '20.10', gross: '120.60' }, ['BR-S-09']);
    add('vat-outside-tolerance', { ...half, vat: '20.11', gross: '120.61' }, ['BR-CO-17', 'BR-S-09']);
    add('vat-total-off-cent', { vatTotal: '19.01', gross: '119.01' }, ['BR-CO-14']);
    add('gross-off-cent', { gross: '119.01' }, ['BR-CO-15']);

    // BT-115 = BT-112 - BT-113 + BT-114. Cover optional operands,
    // a fully paid invoice, overpayment and decimal precision separately.
    add('prepayment-full', { prepaid: '119.00', due: '0.00' });
    add('prepayment-excess', { prepaid: '120.00', due: '-1.00' });
    add('prepayment-ignored', { prepaid: '0.01' }, ['BR-CO-16']);
    add('rounding-only', { rounding: '0.01', due: '119.01' });
    add('prepayment-with-rounding', { prepaid: '20.00', rounding: '-0.01', due: '98.99' });
    add('rounding-ignored', { prepaid: '20.00', rounding: '-0.01', due: '99.00' }, ['BR-CO-16']);
    add('prepayment-extra-decimal', { prepaid: '20.000', due: '99.00' }, ['BR-DEC-16']);
    add('rounding-extra-decimal', { rounding: '0.010', due: '119.01' }, ['BR-DEC-17']);
    return cases;
}
