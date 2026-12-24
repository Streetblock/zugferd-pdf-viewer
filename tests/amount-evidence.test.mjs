import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ParseOption, XmlDocument } from 'libxml2-wasm';
import { readAmountEvidence } from '../src/xml-validator/amount-evidence.mjs';

const fixture = name => readFileSync(new URL('./fixtures/' + name + '.xml', import.meta.url), 'utf8');
const cii = fixture('invoice');
const invoice = fixture('invoice-xrechnung-ubl');
const credit = fixture('creditnote-xrechnung-ubl');
function read(xml) {
    const doc = XmlDocument.fromString(xml, { option: ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_NO_XXE });
    try {
        return readAmountEvidence(doc);
    } finally {
        doc.dispose();
    }
}

test('CII, UBL Invoice and CreditNote return equivalent document, tax and position evidence', () => {
    const data = read(cii);
    assert.equal(data.syntax, 'cii');
    assert.equal(data.currency, 'EUR');
    assert.deepEqual(data.totals, {
        lines: '100.00', charges: undefined, allowances: undefined, net: '100.00', vat: '19.00',
        gross: '119.00', prepaid: undefined, rounding: undefined, due: '119.00'
    });
    assert.deepEqual(data.taxes, [{ category: 'S', rate: '19', basis: '100.00', amount: '19.00' }]);
    assert.deepEqual(data.lines, [{
        index: 1, quantity: '1', unit: 'C62', price: '100.00', baseQuantity: undefined, baseUnit: undefined,
        grossPrice: undefined, discount: undefined, amount: '100.00', tax: { category: 'S', rate: '19' }, adjustments: []
    }]);
    assert.deepEqual(read(invoice), { ...data, syntax: 'ubl-invoice' });
    assert.deepEqual(read(credit), { ...data, syntax: 'ubl-creditnote' });
});

test('missing, empty, duplicated, nested, oversized and misdenominated values stay distinguishable', () => {
    const insert = field => read(cii.replace('<ram:DuePayableAmount>', field + '<ram:DuePayableAmount>')).totals.prepaid;
    const prepaid = text => '<ram:TotalPrepaidAmount>' + text + '</ram:TotalPrepaidAmount>';
    assert.equal(insert(''), undefined);
    assert.equal(insert(prepaid(' +9007199254740993.00001000 ')), '+9007199254740993.00001000');
    for (const field of [prepaid(' '), prepaid('2') + prepaid('2'), prepaid('1<ram:ID>0</ram:ID>'),
        prepaid('2'.repeat(500)), '<ram:TotalPrepaidAmount currencyID="GBP">1</ram:TotalPrepaidAmount>']) {
        assert.equal(insert(field), null);
    }
    assert.equal(read(invoice.replace('cbc:PriceAmount currencyID="EUR"', 'cbc:PriceAmount')).lines[0].price, null);
    assert.equal(read(credit.replace('cbc:PayableAmount currencyID="EUR"', 'cbc:PayableAmount currencyID="USD"')).totals.due, null);
    assert.equal(read(invoice.replace('unitCode="C62"', 'unitCode=""')).lines[0].unit, null);
    assert.equal(read(invoice.replace('<cac:Price>', '<cac:Price/><cac:Price>')).lines[0].baseQuantity, null);
});

test('BT-111 in the accounting currency is never substituted for BT-110 or double-counted', () => {
    const vat = '<ram:TaxTotalAmount currencyID="EUR">19.00</ram:TaxTotalAmount>';
    const other = vat.replace('EUR', 'GBP').replace('19.00', '16.30');
    for (const pair of [other + vat, vat + other]) assert.equal(read(cii.replace(vat, pair)).totals.vat, '19.00');
    for (const wrong of [other, vat + vat, vat.replace(' currencyID="EUR"', '')]) {
        assert.equal(read(cii.replace(vat, wrong)).totals.vat, null);
    }
    const second = '<cac:TaxTotal><cbc:TaxAmount currencyID="GBP">16.30</cbc:TaxAmount></cac:TaxTotal>';
    const withSecond = invoice.replace('<cac:TaxTotal>', second + '<cac:TaxTotal>');
    assert.deepEqual(read(withSecond), read(invoice));
    const ambiguous = read(withSecond.replace('GBP', 'EUR'));
    assert.equal(ambiguous.totals.vat, null);
    assert.deepEqual(ambiguous.taxes, []);
    assert.equal(read(withSecond.replace('16.30</cbc:TaxAmount>', '16.30</cbc:TaxAmount><cac:TaxSubtotal/>')).totals.vat, null);
});

test('CII unit prices use equivalent bases, separate all price discounts and preserve missing units', () => {
    const allowance = '<ram:AppliedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>0</udt:Indicator>' +
        '</ram:ChargeIndicator><ram:ActualAmount>5</ram:ActualAmount></ram:AppliedTradeAllowanceCharge>';
    const gross = '<ram:GrossPriceProductTradePrice><ram:ChargeAmount>110</ram:ChargeAmount>' +
        '<ram:BasisQuantity unitCode="C62">100.0</ram:BasisQuantity>' + allowance.repeat(2) + '</ram:GrossPriceProductTradePrice>';
    const xml = cii.replace('<ram:NetPriceProductTradePrice>', gross + '<ram:NetPriceProductTradePrice>')
        .replace('</ram:NetPriceProductTradePrice>', '<ram:BasisQuantity>100</ram:BasisQuantity></ram:NetPriceProductTradePrice>');
    const line = read(xml).lines[0];
    assert.equal(line.grossPrice, '110');
    assert.equal(line.baseQuantity, '100');
    assert.equal(line.baseUnit, undefined);
    assert.equal(line.discount, null);
    assert.deepEqual(line.discounts, ['5', '5']);
    assert.deepEqual(line.adjustments, []);
    assert.equal(read(xml.replace(allowance, '')).lines[0].discount, '5');
    assert.equal(read(xml.replace('>100.0<', '>1<')).lines[0].grossPrice, null);
    assert.equal(read(xml.replace('unitCode="C62"', 'unitCode="HUR"')).lines[0].grossPrice, null);
    assert.equal(read(xml.replace('<ram:BasisQuantity>', '<ram:BasisQuantity unitCode="">')).lines[0].baseUnit, null);
});

test('separate price discounts, line adjustments and document adjustments in UBL and CII', () => {
    const adjustment = '<cac:AllowanceCharge><cbc:ChargeIndicator>1</cbc:ChargeIndicator>' +
        '<cbc:MultiplierFactorNumeric>2.50</cbc:MultiplierFactorNumeric><cbc:Amount currencyID="EUR">2.50</cbc:Amount>' +
        '<cbc:BaseAmount currencyID="EUR">100</cbc:BaseAmount></cac:AllowanceCharge>';
    const ubl = read(invoice.replace('<cac:TaxTotal>', adjustment + '<cac:TaxTotal>')
        .replace('<cac:Item>', adjustment.replace('>1<', '>false<') + '<cac:Item>')
        .replace('</cac:Price>', '<cbc:BaseQuantity unitCode="C62">2</cbc:BaseQuantity>' +
            adjustment.replace('>1<', '>0<') + '</cac:Price>'));
    assert.equal(ubl.lines[0].discount, '2.50');
    assert.equal(ubl.lines[0].grossPrice, '100');
    assert.equal(ubl.lines[0].baseQuantity, '2');
    assert.equal(ubl.lines[0].baseUnit, 'C62');
    const expected = { charge: true, amount: '2.50', basis: '100', percent: '2.50', tax: { category: undefined, rate: undefined } };
    assert.deepEqual(ubl.adjustments, [expected]);
    assert.deepEqual(ubl.lines[0].adjustments, [{ ...expected, charge: false }]);
    const entry = '<ram:SpecifiedTradeAllowanceCharge><ram:ChargeIndicator><udt:Indicator>true</udt:Indicator></ram:ChargeIndicator>' +
        '<ram:CalculationPercent>2.50</ram:CalculationPercent><ram:BasisAmount>100</ram:BasisAmount>' +
        '<ram:ActualAmount>2.50</ram:ActualAmount></ram:SpecifiedTradeAllowanceCharge>';
    const header = entry.replace('</ram:SpecifiedTradeAllowanceCharge>', '<ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode>' +
        '<ram:CategoryCode>AE</ram:CategoryCode><ram:RateApplicablePercent>0</ram:RateApplicablePercent>' +
        '</ram:CategoryTradeTax></ram:SpecifiedTradeAllowanceCharge>');
    const data = read(cii.replace('<ram:SpecifiedTradePaymentTerms>', header + '<ram:SpecifiedTradePaymentTerms>')
        .replace('<ram:SpecifiedLineTradeSettlement>', '<ram:SpecifiedLineTradeSettlement>' + entry.replace('>true<', '>yes<')));
    assert.deepEqual(data.adjustments, [{ ...expected, tax: { category: 'AE', rate: '0' } }]);
    assert.deepEqual(data.lines[0].adjustments, [{ ...expected, charge: null }]);
});

test('only billable top-level amounts count, preserving the original CII position number', () => {
    const line = cii.match(/<ram:IncludedSupplyChainTradeLineItem>.*?<\/ram:IncludedSupplyChainTradeLineItem>/s)[0];
    const row = (id, kind, parent = '') => line.replace('<ram:LineID>1</ram:LineID>',
        '<ram:LineID>' + id + '</ram:LineID>' + (parent ? '<ram:ParentLineID>' + parent + '</ram:ParentLineID>' : '') +
        '<ram:LineStatusReasonCode>' + kind + '</ram:LineStatusReasonCode>');
    const grouped = cii.replace(line, row(1, 'GROUP') + row(2, 'INFORMATION') + row(3, 'DETAIL', 1));
    assert.deepEqual(read(grouped).lines, [{ ...read(cii).lines[0], index: 3 }]);
    assert.ok(read(grouped.replace('>GROUP<', '>UNKNOWN<')).problem);
    const subline = '<cac:SubInvoiceLine><cbc:LineExtensionAmount currencyID="EUR">100</cbc:LineExtensionAmount></cac:SubInvoiceLine>';
    assert.deepEqual(read(invoice.replace('</cac:InvoiceLine>', subline + '</cac:InvoiceLine>')), read(invoice));
});

test('ambiguous currency, wrong namespace, DTD and excessive row counts do not yield usable evidence', () => {
    const code = '<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>';
    for (const xml of [cii.replace(code, code + code), cii.replace(code, ''), cii.replace(code, code.replace('EUR', 'eur')),
        '<Invoice/>', '<!DOCTYPE Invoice><Invoice/>',
        invoice.replace('<cac:InvoiceLine>', '<cac:InvoiceLine/>'.repeat(5000) + '<cac:InvoiceLine>'),
        invoice.replace('<cac:TaxSubtotal>', '<cac:TaxSubtotal/>'.repeat(256) + '<cac:TaxSubtotal>'),
        invoice.replace('<cac:Price>', '<cac:AllowanceCharge/>'.repeat(5001) + '<cac:Price>')]) {
        assert.ok(read(xml).problem);
    }
});

test('CII EXTENDED freight contributes once to header charges and its VAT group', () => {
    const freight = '<ram:SpecifiedLogisticsServiceCharge><ram:AppliedAmount>15.00</ram:AppliedAmount>' +
        '<ram:AppliedTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode>' +
        '<ram:RateApplicablePercent>19.00</ram:RateApplicablePercent></ram:AppliedTradeTax></ram:SpecifiedLogisticsServiceCharge>';
    const withFreight = cii.replace('<ram:SpecifiedTradePaymentTerms>', freight + '<ram:SpecifiedTradePaymentTerms>');
    const data = read(withFreight);
    assert.deepEqual(data.adjustments, [{
        charge: true, amount: '15.00', basis: undefined, percent: undefined, tax: { category: 'S', rate: '19.00' }
    }]);
    assert.deepEqual(data.lines[0].adjustments, []);
    assert.equal(read(withFreight.replace('<ram:AppliedAmount>', '<ram:AppliedAmount currencyID="JPY">')).adjustments[0].amount, null);
    assert.ok(read(withFreight.replace(freight, freight + '<ram:SpecifiedLogisticsServiceCharge/>'.repeat(5000))).problem);
});

test('only an unambiguous CII MINIMUM guideline identifies the reduced monetary fields', () => {
    const profile = 'urn:cen.eu:en16931:2017';
    const minimum = 'urn:factur-x.eu:1p0:minimum';
    for (const id of [minimum, 'urn:zugferd.de:2p0:minimum']) assert.equal(read(cii.replace(profile, id)).minimum, true);
    for (const id of ['urn:factur-x.eu:1p0:basicwl', minimum + '-extra', minimum + '</ram:ID><ram:ID>' + minimum]) {
        assert.equal(read(cii.replace(profile, id)).minimum, undefined);
    }
    assert.equal(read(invoice.replace(/<cbc:CustomizationID>.*?<\/cbc:CustomizationID>/,
        '<cbc:CustomizationID>' + minimum + '</cbc:CustomizationID>')).minimum, undefined);
});
