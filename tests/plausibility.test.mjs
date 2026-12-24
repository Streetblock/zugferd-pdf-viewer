import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { assessPlausibility, createValidator, MAX_XML_BYTES } from '../src/xml-validator/node.mjs';
import { cenAmountCases } from './cen-amount-cases.mjs';

const read = name => readFileSync(new URL('fixtures/' + name + '.xml', import.meta.url), 'utf8');
const cii = read('invoice');
const ubl = read('invoice-xrechnung-ubl');
const controls = cenAmountCases(cii);
const sample = name => controls.find(c => c.id === name).xml;
const observed = report => report.findings.map(f => [f.id, f.difference]);

// These expectations intentionally describe the arithmetic, independently
// of EU tolerance and decimal-count rules in the same 24 XML documents.
const differences = {
    'decimal-line-sum-off-cent': [['line-sum', '0.01']],
    'allowance-net-off-cent': [['net', '-0.01'], ['vat-basis', '-0.01']],
    'allowance-total-off-cent': [['allowances', '0.01'], ['net', '0.01']],
    'charge-total-off-cent': [['charges', '0.01'], ['net', '-0.01']],
    'vat-inside-tolerance': [['vat-amount', '0.99']],
    'vat-at-tolerance': [['vat-amount', '1.00']],
    'vat-outside-tolerance': [['vat-amount', '1.01']],
    'vat-total-off-cent': [['vat-total', '0.01']],
    'gross-off-cent': [['gross', '0.01']],
    'prepayment-ignored': [['due', '0.01']],
    'rounding-ignored': [['due', '0.01']]
};
assert.equal(controls.length, 24);
for (const { id, xml } of controls) test('Independent amount control / ' + id, async () => {
    const report = await assessPlausibility(xml);
    assert.deepEqual(observed(report), differences[id] ?? []);
    assert.equal(report.status, differences[id] ? 'review' : 'consistent');
    assert.equal(report.open, 0);
    assert.equal(report.currency, 'EUR');
    assert.ok(report.checked >= 8);
    assert.deepEqual(JSON.parse(JSON.stringify(report)), report);
});

test('Tolerated VAT keeps technical and tax evidence independent and uses the original XML snapshot', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const xml = sample('vat-inside-tolerance');
    const bytes = Buffer.from(xml);
    const pending = assessPlausibility(bytes);
    bytes.fill(0);
    const report = await pending;
    const invoice = await validator.validateInvoice(xml);
    assert.equal(report.sourceSha256, createHash('sha256').update(xml).digest('hex'));
    assert.deepEqual(invoice.plausibility, report);
    assert.equal(invoice.germanVat.sourceSha256, report.sourceSha256);
    assert.equal(invoice.summary.status, 'pass');
    assert.equal(invoice.assessment.status, 'pass');
    assert.equal(invoice.assessment.layers.find(l => l.id === 'plausibility').status, 'warning');
    for (const id of ['en16931', 'zugferd-2.5.2', 'zugferd-2.6.0']) {
        assert.equal(invoice.assessment.layers.find(l => l.id === id).status, 'pass');
    }
    assert.deepEqual(invoice.xmlValidation.issues, []);
    assert.deepEqual(invoice.issues, []);
    assert.equal(report.findings.length, 1);
    const [vat] = report.findings;
    assert.deepEqual([vat.actual, vat.expected, vat.difference, vat.unit], ['20.09', '19.10', '0.99', 'EUR']);
    assert.match(vat.location, /Steuergruppe 1 .*BT-117/);
    const rejected = await validator.validateInvoice(sample('line-extra-decimal'), { history: 'off' });
    assert.equal(rejected.summary.status, 'fail');
    assert.equal(rejected.plausibility.status, 'consistent');
});

test('High-precision prices and fractional price bases round only the completed line', async () => {
    const input = cii.replace('>100.00</ram:ChargeAmount>', '>33.3333333333333333333</ram:ChargeAmount><ram:BasisQuantity>0.5</ram:BasisQuantity>')
        .replace('>1</ram:BilledQuantity>', '>1.5</ram:BilledQuantity>');
    assert.equal((await assessPlausibility(input)).status, 'consistent');
    const below = input.replace('33.3333333333333333333', '33.3316666666666666666666');
    assert.deepEqual(observed(await assessPlausibility(below)), [['line-amount', '0.01']]);
    // Above 2^53 no conversion to Number may swallow a cent.
    const large = ubl.replace('>119.00</cbc:TaxInclusiveAmount>', '>9007199254740993.99</cbc:TaxInclusiveAmount>')
        .replace('>119.00</cbc:PayableAmount>', '>9007199254740993.98</cbc:PayableAmount>');
    const due = (await assessPlausibility(large)).findings.find(f => f.id === 'due');
    assert.equal(due.expected, '9007199254740993.99');
    assert.equal(due.difference, '-0.01');
});

test('Line discounts, charges and unrounded price discounts stay at their respective levels', async () => {
    const rebate = '<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator>' +
        '<cbc:MultiplierFactorNumeric>2.50</cbc:MultiplierFactorNumeric><cbc:Amount currencyID="EUR">2.50</cbc:Amount>' +
        '<cbc:BaseAmount currencyID="EUR">100</cbc:BaseAmount></cac:AllowanceCharge>';
    const withPrice = ubl.replace('</cac:Price>', '<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator>' +
        '<cbc:Amount currencyID="EUR">4.1234</cbc:Amount><cbc:BaseAmount currencyID="EUR">104.1234</cbc:BaseAmount>' +
        '</cac:AllowanceCharge></cac:Price>');
    const adjusted = withPrice.replace('<cac:Item>', rebate + rebate.replace('false', 'true') + '<cac:Item>');
    assert.equal((await assessPlausibility(adjusted)).status, 'consistent');
    assert.deepEqual(observed(await assessPlausibility(adjusted.replace('104.1234', '104.1235'))), [['unit-price', '-0.0001']]);
    assert.deepEqual(observed(await assessPlausibility(adjusted.replace('>2.50</cbc:Multiplier', '>2.51</cbc:Multiplier'))),
        [['adjustment-amount', '-0.01']]);
    assert.deepEqual(observed(await assessPlausibility(adjusted.replace(rebate, ''))), [['line-amount', '-2.50']]);
    const header = sample('allowance-and-charge').replace('<ram:ActualAmount>10.00',
        '<ram:CalculationPercent>10</ram:CalculationPercent><ram:BasisAmount>99.95</ram:BasisAmount><ram:ActualAmount>10.00');
    assert.equal((await assessPlausibility(header)).status, 'consistent');
    assert.deepEqual(observed(await assessPlausibility(header.replace('99.95', '99.94'))), [['adjustment-amount', '0.01']]);
});

test('Two standard VAT rates are grouped by numeric rate, with a header allowance only in the reduced group', async () => {
    const tax = ubl.match(/<cac:TaxSubtotal>[\s\S]*?<\/cac:TaxSubtotal>/)[0];
    const line = ubl.match(/<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/)[0];
    const header = '<cac:AllowanceCharge><cbc:ChargeIndicator>false</cbc:ChargeIndicator><cbc:Amount currencyID="EUR">10</cbc:Amount>' +
        '<cac:TaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>7.0</cbc:Percent><cac:TaxScheme><cbc:ID>VAT</cbc:ID>' +
        '</cac:TaxScheme></cac:TaxCategory></cac:AllowanceCharge>';
    const two = ubl.replace('>19.00</cbc:TaxAmount>', '>25.30</cbc:TaxAmount>')
        .replace(tax, tax + tax.replace('>19<', '>7.00<').replace('>100.00<', '>90<').replace('>19.00<', '>6.30<'))
        .replace(line, line + line.replace('>19<', '>7<').replace('>1</cbc:ID>', '>2</cbc:ID>'))
        .replace('<cac:TaxTotal>', header + '<cac:TaxTotal>')
        .replace('>100.00</cbc:LineExtensionAmount>', '>200</cbc:LineExtensionAmount>')
        .replace('>100.00</cbc:TaxExclusiveAmount>', '>190</cbc:TaxExclusiveAmount>')
        .replaceAll('>119.00<', '>215.30<').replace('<cbc:PayableAmount', '<cbc:AllowanceTotalAmount currencyID="EUR">10</cbc:AllowanceTotalAmount><cbc:PayableAmount');
    assert.equal((await assessPlausibility(two)).status, 'consistent');
    const different = await assessPlausibility(two.replace('>7.0<', '>19<'));
    assert.deepEqual(observed(different), [['vat-basis', '10.00'], ['vat-basis', '-10.00']]);
    const duplicate = two.replace('>7.00<', '>19<');
    const ambiguous = await assessPlausibility(duplicate);
    assert.ok(ambiguous.open >= 2);
    assert.ok(ambiguous.findings.every(f => f.id !== 'vat-basis'));
});

test('Signed line values and half cents preserve credit signs without reversing UBL CreditNote twice', async () => {
    const negative = sample('vat-half-cent').replace('>1</ram:BilledQuantity>', '>-1</ram:BilledQuantity>')
        .replaceAll(/>(100\.50|19\.10|119\.60)</g, '>-\$1<').replace('>-100.50</ram:ChargeAmount>', '>100.50</ram:ChargeAmount>');
    assert.equal((await assessPlausibility(negative)).status, 'consistent');
    const credit = read('creditnote-xrechnung-ubl');
    assert.equal((await assessPlausibility(credit)).status, 'consistent');
    assert.deepEqual(observed(await assessPlausibility(credit.replace('>1</cbc:CreditedQuantity>', '>2</cbc:CreditedQuantity>'))),
        [['line-amount', '-100.00']]);
});

test('Missing evidence leaves only the affected comparisons open, with no silent zero or invented currency', async () => {
    for (const edited of [
        cii.replace('</ram:NetPriceProductTradePrice>', '<ram:BasisQuantity>0</ram:BasisQuantity>$&'),
        cii.replace('</ram:NetPriceProductTradePrice>', '<ram:BasisQuantity unitCode="LTR">1</ram:BasisQuantity>$&'),
        cii.replace('<ram:ChargeAmount>', '<ram:ChargeAmount currencyID="USD">'),
        cii.replace('<ram:DuePayableAmount>', '<ram:TotalPrepaidAmount/><ram:DuePayableAmount>'),
        cii.replace('<ram:DuePayableAmount>', '<ram:RoundingAmount>1</ram:RoundingAmount><ram:RoundingAmount>1</ram:RoundingAmount>$&'),
        cii.replace('>100.00</ram:ChargeAmount>', '>1e2</ram:ChargeAmount>'),
        cii.replace('urn:cen.eu:en16931:2017', 'urn:factur-x.eu:1p0:minimum').replace('>119.00</ram:DuePayableAmount>', '>19.00</ram:DuePayableAmount>'),
        ubl.replace('<cbc:PriceAmount currencyID="EUR">', '<cbc:PriceAmount>')
    ]) {
        const report = await assessPlausibility(edited);
        assert.equal(report.status, 'partial', JSON.stringify(report));
        assert.ok(report.checked && report.open);
        assert.deepEqual(report.findings, []);
    }
});

test('Malformed XML, DTD, unsupported syntax and excessive amounts fail safely', async () => {
    for (const input of ['<a>', '<!DOCTYPE Invoice><Invoice/>', '<Invoice/>', cii.replace('>EUR<', '>??<')]) {
        const report = await assessPlausibility(input);
        assert.equal(report.status, 'not-assessed');
        assert.equal(report.checked, 0);
        assert.deepEqual(report.findings, []);
    }
    await assert.rejects(assessPlausibility(new Uint8Array(MAX_XML_BYTES + 1)), /5 MB/);
    const repetitive = ubl.replace(/<cac:InvoiceLine>[\s\S]*?<\/cac:InvoiceLine>/, line =>
        line.replace('>1</cbc:InvoicedQuantity>', '>2</cbc:InvoicedQuantity>').repeat(105));
    const many = await assessPlausibility(repetitive);
    assert.equal(many.status, 'review');
    assert.equal(many.findings.length, 100);
    assert.ok(many.checked > 105);
    assert.equal(many.truncated, true);
});
