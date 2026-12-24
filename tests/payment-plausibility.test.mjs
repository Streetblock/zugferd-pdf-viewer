import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { XmlDocument } from 'libxml2-wasm';
import { parseDecimal } from '../src/xml-validator/decimal.mjs';
import { checkPaymentTerms } from '../src/xml-validator/payment-plausibility.mjs';
import { assessPlausibilityDocument } from '../src/xml-validator/plausibility.mjs';

const fixture = name => readFileSync(new URL('./fixtures/' + name + '.xml', import.meta.url), 'utf8');
const cii = fixture('invoice-extended');
const invoice = fixture('invoice-xrechnung-ubl');
const credit = fixture('creditnote-xrechnung-ubl');
const term = body => '<ram:SpecifiedTradePaymentTerms>' + body + '</ram:SpecifiedTradePaymentTerms>';
const due = date => '<ram:DueDateDateTime><udt:DateTimeString format="102">' + date + '</udt:DateTimeString></ram:DueDateDateTime>';
const ciiTerms = (...terms) => cii.replace(/<ram:SpecifiedTradePaymentTerms>.*?<\/ram:SpecifiedTradePaymentTerms>/s,
    terms.map(term).join(''));
const ublTerms = (xml, ...terms) => xml.replace(/<cac:PaymentTerms>.*?<\/cac:PaymentTerms>/s,
    terms.map(body => '<cac:PaymentTerms>' + body + '</cac:PaymentTerms>').join(''));
const ublDue = (xml, date) => xml.includes('<Invoice ') ?
    xml.replace('</cbc:IssueDate>', '</cbc:IssueDate><cbc:DueDate>' + date + '</cbc:DueDate>') :
    xml.replace('</cbc:PaymentMeansCode>', '</cbc:PaymentMeansCode><cbc:PaymentDueDate>' + date + '</cbc:PaymentDueDate>');
const partial = amount => '<ram:PartialPaymentAmount>' + amount + '</ram:PartialPaymentAmount>';
const rate = (date, amount) => '<cbc:Amount currencyID="EUR">' + amount + '</cbc:Amount><cbc:InstallmentDueDate>' +
    date + '</cbc:InstallmentDueDate>';
const discount = amount => '<ram:ApplicableTradePaymentDiscountTerms><ram:BasisAmount>100.50</ram:BasisAmount>' +
    '<ram:CalculationPercent>1</ram:CalculationPercent><ram:ActualDiscountAmount>' + amount +
    '</ram:ActualDiscountAmount></ram:ApplicableTradePaymentDiscountTerms>';

function check(xml, totals = { due: '119.00' }) {
    const doc = XmlDocument.fromString(xml);
    const syntax = xml.includes('<Invoice ') ? 'ubl-invoice' : xml.includes('<CreditNote ') ? 'ubl-creditnote' : 'cii';
    const result = { issues: [], ok: 0, skipped: 0 };
    try {
        checkPaymentTerms(doc, { syntax, currency: 'EUR', totals }, {
            ok() { result.ok++; },
            skip() { result.skipped++; },
            review({ id }) { result.issues.push(id); },
            compare(id, title, location, actual, expected, unit) {
                assert.equal(unit, 'EUR');
                assert.notEqual(parseDecimal(actual), null);
                assert.notEqual(parseDecimal(expected), null);
                if (parseDecimal(actual) === parseDecimal(expected)) result.ok++;
                else result.issues.push(id);
            }
        });
        return result;
    } finally {
        doc.dispose();
    }
}

test('BT-9 is compared to the issue date only for a positive outstanding balance', () => {
    for (const withDate of [date => ciiTerms(due(date.replaceAll('-', ''))), date => ublDue(invoice, date), date => ublDue(credit, date)]) {
        const early = withDate('2026-09-10');
        assert.deepEqual(check(early).issues, ['payment-date']);
        assert.equal(check(withDate('2026-09-11')).ok, 1);
        assert.equal(check(withDate('2028-02-29')).ok, 1);
        assert.deepEqual(check(withDate('2026-02-29')).issues, []);
        for (const amount of ['0', '-0.01', null, undefined]) assert.deepEqual(check(early, { due: amount }).issues, []);
    }
});

test('Do not infer deadlines from notes, other namespaces, ambiguous dates, discounts or the wrong UBL field', () => {
    for (const xml of [
        ciiTerms('<ram:Description>Fällig am 12.12.2018</ram:Description>'),
        ciiTerms(due('20260701').replace('format="102"', 'format="203"')),
        ciiTerms(due('20260701') + due('20260702')),
        ciiTerms(due('20260701') + discount('1.01')),
        ciiTerms(due('20260701') + discount('1.01'), due('20261001')),
        invoice.replace('</cac:PaymentMeans>', '<cbc:PaymentDueDate>2020-01-01</cbc:PaymentDueDate></cac:PaymentMeans>'),
        credit.replace('</cbc:IssueDate>', '</cbc:IssueDate><cbc:DueDate>2020-01-01</cbc:DueDate>'),
        ublDue(invoice, '2020-01-01').replace('<cbc:DueDate>', '<cbc:DueDate xmlns:cbc="urn:other">'),
        ublDue(ublDue(invoice, '2020-01-01'), '2020-02-02')
    ]) assert.deepEqual(check(xml).issues, []);
});

test('CII discounts use the explicit basis and round a half cent only once, without reducing BT-115', () => {
    assert.equal(check(ciiTerms(discount('1.01'))).ok, 1);
    assert.deepEqual(check(ciiTerms(discount('1.00'), due('20260910'))).issues.sort(), ['payment-date', 'payment-discount']);
    for (const xml of [
        discount('1.00').replace('100.50', '&#160;100.50'),
        discount('1.00').replace('100.50', ' '.repeat(280) + '100.50'),
        discount('1.00').replace('<ram:BasisAmount>', '<ram:BasisAmount currencyID="USD">'),
        discount('1.00').replace('<ram:BasisAmount>100.50</ram:BasisAmount>', ''),
        discount('1.00').replace('<ram:CalculationPercent>', '<ram:CalculationPercent>5</ram:CalculationPercent><ram:CalculationPercent>')
    ]) assert.deepEqual(check(ciiTerms(xml)), { issues: [], ok: 0, skipped: 1 });
});

test('Compare an explicit installment schedule to BT-115 with exact decimal amounts in the same currency', () => {
    for (const schedule of [
        (a, b) => ciiTerms(partial(a), partial(b)),
        ...[invoice, credit].map(xml => (a, b) => ublTerms(xml, rate('2026-10-11', a), rate('2026-11-11', b)))
    ]) {
        assert.equal(check(schedule('118.99', '.01')).ok, 1);
        assert.deepEqual(check(schedule('9007199254740993', '.02'), { due: '9007199254740993.01' }).issues, ['payment-installments']);
        assert.deepEqual(check(schedule('1e2', '19.99')).issues, []);
        assert.deepEqual(check(schedule('1', '119.00'), { due: '119.00', prepaid: '1' }).issues, []);
    }
});

test('Never sum ambiguous installments, foreign amounts or UBL payment alternatives', () => {
    for (const xml of [
        ciiTerms(partial('60')),
        ciiTerms(partial('60'), due('20261011')),
        ciiTerms(partial('60'), partial('65') + partial('70')),
        ciiTerms(partial('60'), partial('65') + discount('1.01')),
        ublTerms(invoice, rate('2026-10-11', '60'), rate('2026-11-11', '65').replace('EUR', 'GBP')),
        ublTerms(credit, rate('2026-10-11', '60'), rate('2026-11-11', '65').replace(' currencyID="EUR"', '')),
        ublTerms(invoice, '<cbc:Amount currencyID="EUR">119</cbc:Amount>', '<cbc:Amount currencyID="EUR">116</cbc:Amount>')
    ]) assert.deepEqual(check(xml).issues, []);
});

test('Payment comparison reports BT-115 as stated and the installment sum as calculated', () => {
    const doc = XmlDocument.fromString(ciiTerms(partial('60'), partial('59.01')));
    try {
        const { findings } = assessPlausibilityDocument(doc);
        const finding = findings.find(f => f.id === 'payment-installments');
        assert.equal(finding.actual, '119.00');
        assert.equal(finding.expected, '119.01');
        assert.equal(finding.difference, '-0.01');
    } finally {
        doc.dispose();
    }
});
