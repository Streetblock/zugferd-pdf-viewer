import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { collectInvoiceAttachments } from '../src/invoice-attachments.mjs';
import { sha256 } from '../src/pdfa-validation.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const { window } = new JSDOM('', { runScripts: 'outside-only' });
window.eval(await read('../src/validation.js'));
window.eval(await read('../src/lib.js'));
const display = xml => new window.InvoiceXMLParser(xml).parse();
const attachments = xml => collectInvoiceAttachments(window.InvoiceValidation.parse(xml));
const invoice = await read('fixtures/invoice-xrechnung-ubl.xml');
const credit = await read('fixtures/creditnote-xrechnung-ubl.xml');
const payable = '<cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount>';
const tax = '<cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount>';

test('UBL Invoice and CreditNote use their own type and line fields without changing the amount sign', () => {
    for (const [xml, label, other] of [[invoice, 'Rechnung (380)', 'CreditNote'], [credit, 'Kaufmännische Gutschrift (381)', 'Invoice']]) {
        const data = display(xml.replace('<cbc:ProfileID>', '<cbc:' + other + 'TypeCode>999</cbc:' + other + 'TypeCode><cbc:ProfileID>')
            .replace('<cac:Item>', '<cac:Item><cac:InvoiceLine/><cac:CreditNoteLine/>')
            .replace('<cac:Delivery>', '<cac:' + other + 'Line/><cac:Delivery>'));
        assert.equal(data.invoiceNumber, 'TEST-2026-001');
        assert.equal(data.invoiceTypeDisplay, label);
        assert.equal(data.issueDate, '11.09.2026');
        assert.equal(data.netAmount, '100.00');
        assert.equal(data.taxAmount, '19.00');
        assert.equal(data.grandTotalAmount, '119.00');
        assert.equal(data.duePayableAmount, '119.00');
        assert.equal(data.currency, 'EUR');
        assert.equal(data.lineItemCount, '1');
        assert.equal(data.paymentTerms[0].description, 'Zahlbar innerhalb von 30 Tagen');
        assert.equal(data.buyerReference, 'TEST-REFERENZ-001');
    }
    assert.equal(display(credit.replaceAll('CreditNoteTypeCode', 'InvoiceTypeCode')).invoiceTypeCode, 'Unbekannt');
    assert.equal(display(invoice.replace('>380<', '>99999<')).invoiceTypeDisplay, 'Code 99999');
});

test('UBL header values are namespace-bound, independent of prefixes, and unambiguous', () => {
    const renamed = invoice.replaceAll('cbc:', 'b:').replace('xmlns:cbc=', 'xmlns:b=')
        .replaceAll('cac:', 'a:').replace('xmlns:cac=', 'xmlns:a=');
    assert.deepEqual(display(renamed), display(invoice));
    const other = '<x:ID xmlns:x="urn:other">wrong</x:ID>';
    assert.equal(display(invoice.replace('<cbc:ID>', other + '<cbc:ID>')).invoiceNumber, 'TEST-2026-001');
    assert.equal(display(invoice.replace('<cbc:ID>', '<cbc:ID>999</cbc:ID><cbc:ID>')).invoiceNumber, 'Unbekannt');
    assert.equal(display(invoice.replace('TEST-2026-001', '<cbc:ID>nested</cbc:ID>')).invoiceNumber, 'Unbekannt');
    assert.equal(display(invoice.replace('<cac:AccountingSupplierParty>', '<cac:AccountingSupplierParty/>$&')).sellerName, 'Unbekannt');
    assert.throws(() => display(invoice.replace('xsd:Invoice-2', 'xsd:CreditNote-2')), /Namensraum/);
});

test('UBL party names, contacts, addresses, identifiers and tax registrations remain distinct', () => {
    const registration = id => '<cac:PartyTaxScheme><cbc:CompanyID>' + id + '</cbc:CompanyID>' +
        '<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme></cac:PartyTaxScheme>';
    const xml = invoice.replace('<cac:PostalAddress>', '<cac:PartyName><cbc:Name>Handelsname</cbc:Name></cac:PartyName>$&')
        .replace('</cac:PartyTaxScheme>', '$&' + registration('DE111111111'))
        .replace('<cbc:CityName>Berlin', '<cbc:AdditionalStreetName>Hinterhaus</cbc:AdditionalStreetName>$&')
        .replace('<cac:Country>', '<cac:AddressLine><cbc:Line>Etage 3</cbc:Line></cac:AddressLine>$&')
        .replace('<cac:PartyLegalEntity><cbc:RegistrationName>Testkunde', registration('DE222222222') + '$&');
    const data = display(xml);
    assert.equal(data.sellerName, 'Testlieferant GmbH');
    assert.equal(data.buyerName, 'Testkunde GmbH');
    assert.equal(data.sellerVatId, 'DE111111111');
    assert.equal(data.sellerTaxReference, '123/456/78901');
    assert.equal(data.buyerVatId, 'DE222222222');
    assert.equal(data.sellerAddress, 'Testweg 1\nHinterhaus\nEtage 3\n10115 Berlin\nDE');
    assert.equal(data.buyerAddress, 'Testweg 2\n20095 Hamburg\nDE');
    assert.equal(data.sellerContactPerson, 'Testkontakt');
    assert.equal(data.sellerCommunicationId, 'rechnung@example.com');
    assert.equal(data.sellerEmail, 'kontakt@example.com');
    assert.equal(data.sellerPhone, '+49 30 123456');
    assert.equal(display(xml.replace('</cac:PartyTaxScheme>', '$&' + registration('DE333333333'))).sellerVatId, 'Unbekannt');
});

test('UBL totals retain exact decimals and distinguish missing, invalid, prepaid, rounded and outstanding amounts', () => {
    const added = '<cbc:PrepaidAmount currencyID="EUR">118.99</cbc:PrepaidAmount>' +
        '<cbc:PayableRoundingAmount currencyID="EUR">-0.01</cbc:PayableRoundingAmount>';
    const data = display(invoice.replace(payable, added + payable.replace('119.00', '0.00')));
    assert.equal(data.grandTotalAmount, '119.00');
    assert.equal(data.totalPrepaidAmount, '118.99');
    assert.equal(data.roundingAmount, '-0.01');
    assert.equal(data.duePayableAmount, '0.00');
    assert.equal(display(credit.replace(payable, payable.replace('119.00', '-123456789012345678.01'))).duePayableAmount,
        '-123456789012345678.01');
    assert.equal(display(invoice.replace(payable, '').replace('<cac:InvoiceLine>', '$&' + payable)).duePayableAmount, null);
    for (const invalid of [payable + payable, payable.replace('EUR', 'GBP'), payable.replace(' currencyID="EUR"', ''),
        payable.replace('119.00', '<cbc:ID>1</cbc:ID>')]) {
        assert.equal(display(invoice.replace(payable, invalid)).duePayableAmount, '');
    }
    assert.equal(display(invoice.replace('<cac:LegalMonetaryTotal>', '<cac:LegalMonetaryTotal/>$&')).duePayableAmount, '');
    const accountingTax = '<cac:TaxTotal>' + tax.replace('EUR', 'GBP').replace('19.00', '15.00') + '</cac:TaxTotal>';
    assert.equal(display(invoice.replace('<cac:TaxTotal>', accountingTax + '$&')).taxAmount, '19.00');
    assert.equal(display(invoice.replace(tax, tax.replace('EUR', 'GBP'))).taxAmount, '');
    assert.equal(display(invoice.replace(tax, tax + tax)).taxAmount, '');
});

test('UBL invoices use DueDate, credit notes use PaymentMeans/PaymentDueDate, without inferring dates from notes', () => {
    const due = '<cbc:DueDate>2028-02-29</cbc:DueDate>';
    const other = '<cbc:PaymentDueDate>2027-01-21</cbc:PaymentDueDate>';
    for (const [xml, date] of [[invoice, '29.02.2028'], [credit, '21.01.2027']]) {
        const source = xml.replace('</cbc:IssueDate>', '$&' + due).replace('</cbc:PaymentMeansCode>', '$&' + other);
        assert.equal(display(source).paymentTerms[0].dueDate, date);
        assert.equal(display(xml).paymentTerms[0].dueDate, null);
        assert.equal(display(xml.replace('2026-09-11', '2026-02-29')).issueDate, 'Unbekannt');
    }
    assert.equal(display(invoice.replace('</cbc:IssueDate>', '$&' + due.repeat(2))).paymentTerms[0].dueDate, '');
    assert.equal(display(invoice.replace('</cbc:IssueDate>', '$&' + due.replace('2028', '2027'))).paymentTerms[0].dueDate, '');
});

test('UBL payment accounts stay aligned with the corresponding bank identifiers', () => {
    const second = '<cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>' +
        '<cac:PayeeFinancialAccount><cbc:ID>Zweites Konto</cbc:ID><cac:FinancialInstitutionBranch><cbc:ID>BANK2</cbc:ID>' +
        '</cac:FinancialInstitutionBranch></cac:PayeeFinancialAccount></cac:PaymentMeans>';
    const data = display(invoice.replace('</cac:PaymentMeans>', '$&' + second));
    assert.equal(data.iban, 'DE02100100100006820101 · Zweites Konto');
    assert.equal(data.bic, '– · BANK2');
    assert.equal(data.paymentMeans, '58');
});

test('UBL Invoice and CreditNote expose only local BG-24 binaries, preserving bytes and all aliases', async () => {
    const ref = '<cac:AdditionalDocumentReference><cbc:ID>Beleg 1</cbc:ID><cbc:DocumentDescription>Aufmaß</cbc:DocumentDescription>' +
        '<cac:Attachment><cbc:EmbeddedDocumentBinaryObject filename="Hof &amp; Co." mimeCode="text/plain">\nAP8 B/w==\t' +
        '</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
    const external = '<cac:AdditionalDocumentReference><cac:Attachment><cac:ExternalReference>' +
        '<cbc:URI>https://example.invalid/beleg</cbc:URI></cac:ExternalReference></cac:Attachment></cac:AdditionalDocumentReference>';
    const fake = ref.replace('<cbc:EmbeddedDocumentBinaryObject ', '<cbc:EmbeddedDocumentBinaryObject xmlns:cbc="urn:other" ');
    const typed = ref.replace('<cac:Attachment>', '<cbc:DocumentTypeCode>130</cbc:DocumentTypeCode>$&');
    for (const xml of [invoice, credit]) {
        const source = xml.replace('<cac:Delivery>', external + fake + typed + ref +
            ref.replace('Hof &amp; Co.', 'zweiter.txt') + ref.replace('AP8 B/w==', 'QR==') + '$&')
            .replace('<cac:Item>', '$&' + ref);
        const { files, issues } = await attachments(source);
        const bytes = new Uint8Array([0, 255, 1, 255]);
        assert.equal(issues.length, 1);
        assert.match(issues[0], /Base64/);
        assert.equal(files.length, 1);
        assert.equal(files[0].sha256, await sha256(bytes));
        assert.deepEqual(files[0].bytes, bytes);
        assert.deepEqual(files[0].sources, ['Hof & Co.', 'zweiter.txt'].map(filename => ({
            kind: 'xml', filename, mime: 'text/plain', description: 'Aufmaß', reference: 'Beleg 1',
        })));
    }
});

test('UBL preflight binds the profile to the root, never to an embedded ZUGFeRD alternative', () => {
    const v = window.InvoiceValidation;
    for (const [xml, syntax] of [[invoice, 'ubl-invoice'], [credit, 'ubl-creditnote']]) {
        const pre = v.preflight(xml);
        assert.equal(pre.syntax, syntax);
        assert.equal(pre.profile, 'XRechnung 3.0 (UBL)');
        assert.equal(pre.buyerCountry, 'DE');
        assert.equal(v.summary(pre).status, 'unknown');
        assert.throws(() => v.preflight(xml, { isPdf: true }), /CII/);
        const missing = xml.replaceAll('cbc:BuyerReference', 'cac:BuyerReference');
        assert.equal(v.preflight(missing, { b2g: true }).checks.find(c => c.id === 'reference').status, 'fail');
        const fake = xml.replace(pre.profileId, 'urn:factur-x.eu:1p0:minimum');
        assert.equal(v.preflight(fake).profile, 'Unbekannt');
        assert.equal(v.supportsHistoricalXml({ syntax, profileId: 'urn:factur-x.eu:1p0:minimum' }), false);
    }
});

test('a shared XRechnung ID cannot substitute CII, the other UBL scenario or incomplete stages', () => {
    const v = window.InvoiceValidation;
    const pre = () => ({ ...v.preflight(credit), xmlSha256: 'hash' });
    const { profile, profileId, syntax } = pre();
    const stages = [{ key: 'cen', status: 'valid', fired: 35 }, { key: 'xrechnung', status: 'valid', fired: 28 }];
    const schematron = { status: 'valid', fired: 63, stages };
    const report = { syntax, profile, profileId, sourceSha256: 'hash', status: 'valid', xsd: { status: 'valid' }, schematron, issues: [] };
    const status = change => v.summary(v.applyXmlReport(pre(), { ...report, ...change })).status;
    assert.equal(status({}), 'pass');
    for (const change of [{ syntax: undefined }, { syntax: 'ubl-invoice' }, { profile: 'XRechnung 3.0 (CII)' },
        { issues: [{ severity: 'error' }] }, { schematron: { ...schematron, fired: 64 } },
        { schematron: { ...schematron, stages: [...stages].reverse() } },
        { schematron: { ...schematron, stages: [stages[0]] } }]) assert.equal(status(change), 'unknown');
    assert.throws(() => status({ sourceSha256: 'other' }), /Prüfsumme/);
});
