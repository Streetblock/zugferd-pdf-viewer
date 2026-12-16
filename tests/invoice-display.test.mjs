import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.eval(await read('../src/validation.js'));
dom.window.eval(await read('../src/lib.js'));
const xml = await read('fixtures/invoice.xml');
const parse = source => new dom.window.InvoiceXMLParser(source).parse();
const payable = '<ram:DuePayableAmount>119.00</ram:DuePayableAmount>';
const gross = '<ram:GrandTotalAmount>119.00</ram:GrandTotalAmount>';

test('Read BT-112 to BT-115 independently, including zero and negative amounts', () => {
    const data = parse(xml.replace(gross, '<ram:RoundingAmount>-0.01</ram:RoundingAmount>' + gross)
        .replace(payable, '<ram:TotalPrepaidAmount>118.99</ram:TotalPrepaidAmount><ram:DuePayableAmount>0</ram:DuePayableAmount>'));
    assert.equal(data.grandTotalAmount, '119.00');
    assert.equal(data.totalPrepaidAmount, '118.99');
    assert.equal(data.roundingAmount, '-0.01');
    assert.equal(data.duePayableAmount, '0');
    const overpaid = parse(xml.replace(payable,
        '<ram:TotalPrepaidAmount>238.00</ram:TotalPrepaidAmount><ram:DuePayableAmount>-119.00</ram:DuePayableAmount>'));
    assert.equal(overpaid.duePayableAmount, '-119.00');
});

test('Never infer missing totals, prepayments, rounding or currency from other fields', () => {
    const missing = parse(xml.replace(payable, '').replace('<ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>', ''));
    assert.equal(missing.grandTotalAmount, '119.00');
    assert.equal(missing.totalPrepaidAmount, null);
    assert.equal(missing.roundingAmount, null);
    assert.equal(missing.duePayableAmount, null);
    assert.equal(missing.currency, null);
    const onlyDue = parse(xml.replace(gross, ''));
    assert.equal(onlyDue.grandTotalAmount, null);
    assert.equal(onlyDue.duePayableAmount, '119.00');
    const noSettlement = parse(xml.replace(/<ram:ApplicableHeaderTradeSettlement>.*?<\/ram:ApplicableHeaderTradeSettlement>/s, ''));
    assert.equal(noSettlement.duePayableAmount, null);
    assert.equal(noSettlement.currency, null);
    assert.equal(noSettlement.paymentTerms.length, 0);
});

test('Only header amounts in the correct namespace count, with BT-110 in invoice currency', () => {
    const data = parse(xml.replace('<ram:TaxTotalAmount', '<ram:TaxTotalAmount currencyID="GBP">17.19</ram:TaxTotalAmount><ram:TaxTotalAmount')
        .replace('<ram:CalculatedAmount>19.00', '<ram:CalculatedAmount>88.00')
        .replace('<ram:SpecifiedLineTradeSettlement>', '<ram:SpecifiedLineTradeSettlement><ram:DuePayableAmount>45</ram:DuePayableAmount>')
        .replace(payable, '<other:DuePayableAmount xmlns:other="urn:other">76</other:DuePayableAmount>' + payable));
    assert.equal(data.duePayableAmount, '119.00');
    assert.equal(data.taxAmount, '19.00');
    assert.equal(data.currency, 'EUR');
});

test('Ambiguous amounts and currency conflicts cannot become usable payment values', () => {
    const data = parse(xml.replace(payable, '<ram:DuePayableAmount currencyID="JPY">119.00</ram:DuePayableAmount>')
        .replace(gross, gross + gross)
        .replace('<ram:TaxTotalAmount', '<ram:TaxTotalAmount currencyID="EUR">17</ram:TaxTotalAmount><ram:TaxTotalAmount')
        .replace('</ram:SpecifiedTradePaymentTerms>', '<ram:PartialPaymentAmount currencyID="GBP">119</ram:PartialPaymentAmount></ram:SpecifiedTradePaymentTerms>'));
    assert.equal(data.taxAmount, '');
    assert.equal(data.grandTotalAmount, '');
    assert.equal(data.duePayableAmount, '');
    assert.equal(data.paymentTerms[0].amount, '');
});

test('Distinguish impossible or unsupported payment dates from absent dates and real leap days', () => {
    for (const [format, date, expected] of [['102', '20260230', ''], ['102', '20240229', '29.02.2024'],
        ['102', '20260010', ''], ['102', '20261232', ''], ['610', '202609', '']]) {
        const due = '<ram:DueDateDateTime><udt:DateTimeString format="' + format + '">' + date + '</udt:DateTimeString></ram:DueDateDateTime>';
        const data = parse(xml.replace('</ram:SpecifiedTradePaymentTerms>', due + '</ram:SpecifiedTradePaymentTerms>'));
        assert.equal(data.paymentTerms[0].dueDate, expected, date);
    }
});

test('Keep all terms together, including undated descriptions, repeated dates and partial payments', () => {
    const date = '<ram:DueDateDateTime><udt:DateTimeString format="102">20261231</udt:DateTimeString></ram:DueDateDateTime>';
    const terms = '<ram:SpecifiedTradePaymentTerms><ram:Description>Skonto</ram:Description>' +
        '<ram:ApplicableTradePaymentDiscountTerms><ram:BasisDateTime><udt:DateTimeString format="102">20260101</udt:DateTimeString>' +
        '</ram:BasisDateTime></ram:ApplicableTradePaymentDiscountTerms></ram:SpecifiedTradePaymentTerms>' +
        '<ram:SpecifiedTradePaymentTerms>' + date + '<ram:PartialPaymentAmount>50</ram:PartialPaymentAmount></ram:SpecifiedTradePaymentTerms>' +
        '<ram:SpecifiedTradePaymentTerms><ram:Description>Rest</ram:Description>' + date +
        '<ram:PartialPaymentAmount>69.00</ram:PartialPaymentAmount></ram:SpecifiedTradePaymentTerms>';
    const data = parse(xml.replace(/<ram:SpecifiedTradePaymentTerms>.*?<\/ram:SpecifiedTradePaymentTerms>/, terms));
    assert.deepEqual(Array.from(data.paymentTerms, t => [t.dueDate, t.description, t.amount]), [
        [null, 'Skonto', null], ['31.12.2026', null, '50'], ['31.12.2026', 'Rest', '69.00'],
    ]);
});

test('Every BT-3 code in the bundled Factur-X code list has a display label and retains its code', async () => {
    const source = await read('../rules/en16931/source/FACTUR-X_EN16931_codedb.xml');
    const db = new dom.window.DOMParser().parseFromString(source, 'application/xml');
    const codes = db.querySelectorAll('cl[id="2"] > enumeration');
    assert.equal(codes.length, 62);
    for (const entry of codes) {
        const code = entry.getAttribute('value');
        const data = parse(xml.replace('>380<', '>' + code + '<'));
        assert.notEqual(data.invoiceTypeLabel, 'Unbekannt', code);
        assert.ok(data.invoiceTypeDisplay.endsWith(' (' + code + ')'), code);
    }
});

test('Distinguish credit notes, commission notes and self-billing without changing the amount sign', () => {
    for (const [code, label] of [
        ['380', 'Rechnung'], ['381', 'Kaufmännische Gutschrift'], ['382', 'Provisionsabrechnung'],
        ['383', 'Belastungsanzeige'], ['384', 'Korrekturrechnung'], ['386', 'Vorauszahlungsrechnung'],
        ['387', 'Miet- oder Überlassungsrechnung'], ['389', 'Gutschrift durch den Leistungsempfänger'], ['575', 'Versicherungsrechnung'],
        ['751', 'Buchungshilfe'], ['875', 'Abschlagsrechnung (Bau)'], ['876', 'Teilschlussrechnung (Bau)'],
        ['877', 'Schlussrechnung (Bau)'],
    ]) {
        const data = parse(xml.replace('>380<', '>' + code + '<'));
        assert.equal(data.invoiceTypeLabel, label, code);
        assert.equal(data.invoiceTypeDisplay, label + ' (' + code + ')');
        assert.equal(data.duePayableAmount, '119.00');
    }
    for (const code of ['99999', 'constructor', '__proto__']) {
        const data = parse(xml.replace('>380<', '>' + code + '<'));
        assert.equal(data.invoiceTypeDisplay, 'Code ' + code);
    }
});
