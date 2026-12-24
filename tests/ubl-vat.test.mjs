import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { assessGermanVat as assess } from '../src/xml-validator/node.mjs';
import { assessGermanVat as browser } from '../src/xml-validator/browser.mjs';

const fixture = name => readFileSync(new URL('./fixtures/' + name + '.xml', import.meta.url), 'utf8');
const invoice = fixture('invoice-xrechnung-ubl');
const credit = fixture('creditnote-xrechnung-ubl');
const regular = invoice.replaceAll('>100.00<', '>1000.00<').replaceAll('>19.00<', '>190.00<').replaceAll('>119.00<', '>1190.00<');
const noDate = regular.replace(/<cac:Delivery>.*?<\/cac:Delivery>/s, '');
const country = '<cbc:IdentificationCode>DE</cbc:IdentificationCode>';
const component = (xml, tag) => xml.match(new RegExp('<cac:' + tag + '>.*?</cac:' + tag + '>', 's'))[0];
const check = (report, id) => report.checks.find(c => c.id === id);
const state = (report, id) => check(report, id)?.status;

test('equivalent CII and UBL documents produce the same VAT evidence bound to each original file', async () => {
    const cii = fixture('invoice-xrechnung');
    for (const [xml, type] of [[invoice, '380'], [credit, '381']]) {
        const report = await assess(xml);
        assert.equal(report.scope, 'domestic');
        assert.equal(report.status, 'review');
        assert.equal(report.sourceSha256, createHash('sha256').update(xml).digest('hex'));
        assert.deepEqual(report.checks, (await assess(cii.replace('>380<', '>' + type + '<'))).checks);
        assert.deepEqual(await browser(Buffer.from(xml)), report);
        assert.doesNotMatch(JSON.stringify(report), /TEST-2026-001|Testlieferant|123\/456|119\.00|Testweg/);
    }
    assert.equal(state(await assess(credit), 'correction'), 'review');
    assert.equal(state(await assess(credit), 'self-billing'), 'review');
    assert.equal(state(await assess(credit.replace('>381<', '>261<')), 'self-billing'), 'present');
});

test('UBL recognizes exact root names, direct accounting parties, and unambiguous addresses only', async () => {
    const alias = invoice.replaceAll('cbc:', 'b:').replace('xmlns:cbc=', 'xmlns:b=')
        .replaceAll('cac:', 'a:').replace('xmlns:cac=', 'xmlns:a=');
    assert.deepEqual((await assess(alias)).checks, (await assess(invoice)).checks);
    for (const xml of [invoice.replace('xsd:Invoice-2', 'xsd:CreditNote-2'),
        credit.replace('xsd:CreditNote-2', 'xsd:Invoice-2'),
        invoice.replace('<cac:AccountingSupplierParty>', '<cac:AccountingSupplierParty/>$&'),
        invoice.replace('<cac:Party>', '<cac:Party/>$&'),
        invoice.replace('<cac:LegalMonetaryTotal>', '<cac:LegalMonetaryTotal/>$&'),
        invoice.replace('<cac:TaxTotal>', '<cac:TaxTotal><cac:TaxSubtotal/></cac:TaxTotal>$&'),
        invoice.replace('<cac:InvoiceLine>', '<cac:InvoiceLine/>'.repeat(5000) + '$&'),
        invoice.replace('<cac:TaxSubtotal>', '<cac:TaxSubtotal/>'.repeat(256) + '$&')]) {
        const report = await assess(xml, { germanApplication: true });
        assert.equal(report.status, 'not-assessed');
        assert.deepEqual(report.checks, []);
    }
    for (const xml of [invoice.replace(country, country.repeat(2)), invoice.replace(country, country.replace('DE', 'AT')),
        invoice.replace(country, '<fake:IdentificationCode xmlns:fake="urn:fake">DE</fake:IdentificationCode>'),
        invoice.replace(country, '').replace('<cac:Delivery>', '$&<cac:DeliveryLocation><cac:Address><cac:Country>' +
            country + '</cac:Country></cac:Address></cac:DeliveryLocation>')]) {
        assert.equal((await assess(xml)).scope, 'undetermined');
        assert.equal((await assess(xml, { germanApplication: true })).scope, 'selected');
    }
});

test('UBL tax IDs stay with the named party and scheme, independent of company or bank identifiers', async () => {
    const registration = component(regular, 'PartyTaxScheme');
    const missing = regular.replace(registration, '').replace('<cac:PartyLegalEntity>', '$&<cbc:CompanyID>DE123456789</cbc:CompanyID>');
    const buyerOnly = missing.replace('<cac:AccountingCustomerParty>\n    <cac:Party>', '$&' + registration);
    assert.equal(state(await assess(buyerOnly), 'seller-tax-id'), 'missing');
    assert.equal(state(await assess(regular.replace('>FC<', '><')), 'seller-tax-id'), 'missing');
    assert.equal(state(await assess(regular.replace('>FC<', '>VAT<')), 'seller-tax-id'), 'present');
    assert.equal(state(await assess(regular.replace('Testlieferant GmbH', '')), 'seller'), 'missing');
    assert.equal(state(await assess(regular.replace('Testkunde GmbH', '')), 'buyer'), 'missing');
    assert.equal(state(await assess(regular.replace('Testweg 1', '')), 'seller'), 'review');
    assert.equal(state(await assess(regular.replace('TEST-2026-001', '')), 'invoice-number'), 'missing');
    const intra = regular.replaceAll('>S<', '>K<').replace('<cac:AccountingCustomerParty>\n    <cac:Party>',
        '$&' + registration.replace('>FC<', '>VAT<').replace('123/456/78901', 'DE123456789'));
    assert.equal(state(await assess(intra), 'eu-vat-ids'), 'missing');
    assert.equal(state(await assess(intra.replace('>FC<', '>VAT<')), 'eu-vat-ids'), 'present');
});

test('UBL uses invoiced and credited quantities only on the matching line, with name or description', async () => {
    for (const [xml, tag, quantity, other] of [[invoice, 'InvoiceLine', 'InvoicedQuantity', 'CreditedQuantity'],
        [credit, 'CreditNoteLine', 'CreditedQuantity', 'InvoicedQuantity']]) {
        const row = component(xml, tag);
        assert.equal(state(await assess(xml.replaceAll(quantity, other)), 'supply'), 'missing');
        assert.equal(state(await assess(xml.replace('unitCode="C62"', '')), 'supply'), 'missing');
        assert.equal(state(await assess(xml.replace('Testleistung', '')), 'supply'), 'missing');
        assert.equal(state(await assess(xml.replace('<cbc:Name>Testleistung</cbc:Name>',
            '<cbc:Description>Position</cbc:Description>')), 'supply'), 'present');
        const bad = await assess(xml.replace(row, row + row.replace('unitCode="C62"', '')));
        assert.match(check(bad, 'supply').detail, /Position 2\./);
    }
});

test('UBL calendar dates and periods are distinct from the tax point date for advances', async () => {
    const period = '<cac:InvoicePeriod><cbc:StartDate>2024-02-01</cbc:StartDate><cbc:EndDate>2024-02-29</cbc:EndDate></cac:InvoicePeriod>';
    const header = noDate.replace('<cac:AccountingSupplierParty>', period + '$&');
    const line = noDate.replace('<cac:InvoiceLine>', '$&' + period);
    for (const xml of [header, line]) assert.equal(state(await assess(xml), 'supply-date'), 'present');
    assert.equal(state(await assess(header.replace('<cbc:EndDate>2024-02-29</cbc:EndDate>', '')), 'supply-date'), 'review');
    assert.equal(state(await assess(header.replace('2024-02-29', '2024-01-31')), 'supply-date'), 'missing');
    assert.equal(state(await assess(line.replace('</cac:InvoiceLine>', '$&' + component(noDate, 'InvoiceLine'))), 'supply-date'), 'missing');
    assert.equal(state(await assess(regular.replace('2026-09-11', '2026-02-29')), 'issue-date'), 'missing');
    assert.equal(state(await assess(regular.replaceAll('2026-09-11', '20260911')), 'supply-date'), 'missing');
    const payment = noDate.replace('<cbc:DocumentCurrencyCode>', '<cbc:TaxPointDate>2026-09-12</cbc:TaxPointDate>$&');
    assert.equal(state(await assess(payment), 'supply-date'), 'missing');
    assert.match(check(await assess(payment.replace('>380<', '>386<')), 'supply-date').detail, /^Steuerdatum vorhanden/);
});

test('UBL never uses a second accounting currency or paid amount as evidence for invoice currency and gross', async () => {
    const accounting = '<cac:TaxTotal><cbc:TaxAmount currencyID="GBP">150.00</cbc:TaxAmount></cac:TaxTotal>';
    const withBoth = regular.replace('<cac:TaxTotal>', accounting + '$&');
    assert.equal(state(await assess(withBoth), 'tax-amount'), 'present');
    const noSum = withBoth.replace('<cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount>', '');
    assert.equal(state(await assess(noSum), 'tax-amount'), 'missing');
    assert.equal(state(await assess(noSum.replace('GBP', 'EUR')), 'tax-amount'), 'missing');
    assert.equal(state(await assess(withBoth.replace('GBP', 'EUR')), 'tax-amount'), 'missing');
    for (const [tag, id] of [['TaxableAmount', 'tax-base'], ['TaxExclusiveAmount', 'tax-base'], ['TaxInclusiveAmount', 'gross']]) {
        const xml = regular.replace('<cbc:' + tag + ' currencyID="EUR">', '<cbc:' + tag + ' currencyID="USD">');
        assert.equal(state(await assess(xml), id), 'missing');
    }
    const paid = regular.replace('<cbc:PayableAmount currencyID="EUR">1190.00',
        '<cbc:PrepaidAmount currencyID="EUR">1000.00</cbc:PrepaidAmount><cbc:PayableAmount currencyID="EUR">190.00');
    assert.equal(state(await assess(paid), 'prepayments'), 'review');
    assert.equal(state(await assess(paid), 'small-invoice'), undefined);
});

test('UBL exemption and reverse charge rely on the header tax breakdown and invoice notes only', async () => {
    const taxable = regular.replaceAll('>190.00<', '>0.00<').replaceAll('>19<', '>0<');
    const ae = taxable.replaceAll('>S<', '>AE<').replace('Zahlbar innerhalb von 30 Tagen', 'Reverse charge');
    assert.equal(state(await assess(ae), 'reverse-charge'), 'missing');
    const reason = '<cbc:TaxExemptionReason>Reverse charge</cbc:TaxExemptionReason>';
    assert.equal(state(await assess(ae.replace('<cac:ClassifiedTaxCategory>', '$&' + reason)), 'reverse-charge'), 'missing');
    assert.equal(state(await assess(ae.replace('<cac:TaxCategory>', '$&' + reason)), 'reverse-charge'), 'present');
    const exempt = taxable.replaceAll('>S<', '>E<').replace('<cac:TaxCategory>',
        '$&<cbc:TaxExemptionReason>Kleinunternehmer gemäß § 19 UStG</cbc:TaxExemptionReason>');
    assert.equal(state(await assess(exempt), 'small-business'), 'review');
    assert.equal(state(await assess(exempt), 'exemption'), 'present');
});
