import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { assessGermanVat as assess, MAX_XML_BYTES } from '../src/xml-validator/node.mjs';
import { assessGermanVat as browser } from '../src/xml-validator/browser.mjs';

const original = readFileSync(new URL('./fixtures/invoice.xml', import.meta.url), 'utf8');
const regular = original.replaceAll('>100.00<', '>1000.00<').replaceAll('>19.00<', '>190.00<').replaceAll('>119.00<', '>1190.00<');
const noDate = regular.replace(/<ram:ActualDeliverySupplyChainEvent>.*?<\/ram:ActualDeliverySupplyChainEvent>/s, '');
const country = '<ram:CountryID>DE</ram:CountryID>';
const noNumber = regular.replace('<ram:ID>TEST-2026-001</ram:ID>', '');
const line = /<ram:IncludedSupplyChainTradeLineItem>.*?<\/ram:IncludedSupplyChainTradeLineItem>/s;
const withType = (xml, code) => xml.replace('>380<', '>' + code + '<');
const withNote = (xml, note) => xml.replace('</rsm:ExchangedDocument>',
    '<ram:IncludedNote><ram:Content>' + note + '</ram:Content></ram:IncludedNote></rsm:ExchangedDocument>');
const withTax = (xml, category, extra = '') => xml.replaceAll('>S<', '>' + category + '<')
    .replaceAll('>19<', '>0<').replaceAll('>190.00<', '>0.00<')
    .replace('</ram:ApplicableTradeTax>\n      <ram:SpecifiedTradePaymentTerms>', extra + '</ram:ApplicableTradeTax>\n      <ram:SpecifiedTradePaymentTerms>');
const check = (report, id) => report.checks.find(c => c.id === id);
const state = (report, id) => check(report, id)?.status;
const hash = input => createHash('sha256').update(input).digest('hex');

test('German VAT evidence is independent, contains no invoice values and never confirms deductibility', async () => {
    const report = await assess(regular);
    assert.deepEqual(await browser(regular), report);
    assert.equal(report.status, 'review');
    assert.equal(report.scope, 'domestic');
    assert.equal(report.sourceSha256, hash(regular));
    assert.equal(report.checks.length, new Set(report.checks.map(c => c.id)).size);
    for (const id of ['seller', 'buyer', 'seller-tax-id', 'invoice-number', 'issue-date', 'supply', 'supply-date',
        'tax-base', 'gross', 'tax-rates', 'tax-amount']) assert.equal(state(report, id), 'present', id);
    for (const id of ['facts', 'special-cases', 'reductions']) assert.equal(state(report, id), 'review', id);
    for (const c of report.checks) assert.ok(c.title && c.detail && c.legalBasis && !['pass', 'valid'].includes(c.status));
    assert.doesNotMatch(JSON.stringify(report), /TEST-2026|Testlieferant|123\/456|1190\.00|Testweg/);
    const input = Buffer.from(regular);
    const pending = assess(input);
    input.fill(0);
    assert.deepEqual(await pending, report);
    assert.deepEqual(await assess(new TextEncoder().encode(regular).buffer), report);
});

test('reject unreadable, unsupported, ambiguous and over-budget sources without partial evidence', async () => {
    for (const xml of ['<broken', '<Invoice/>', regular.replace('<rsm:CrossIndustryInvoice ', '<!DOCTYPE x><rsm:CrossIndustryInvoice '),
        regular.replace('<ram:SellerTradeParty>', '<ram:SellerTradeParty/><ram:SellerTradeParty>'),
        regular.replace('<rsm:ExchangedDocument>', '<rsm:ExchangedDocument/><rsm:ExchangedDocument>'),
        regular.replace(line, '<ram:IncludedSupplyChainTradeLineItem/>'.repeat(5001)),
        regular.replace('<ram:ApplicableHeaderTradeSettlement>', '$&' + '<ram:ApplicableTradeTax/>'.repeat(256))]) {
        const report = await assess(xml, { germanApplication: true });
        assert.equal(report.status, 'not-assessed');
        assert.equal(report.sourceSha256, hash(xml));
        assert.deepEqual(report.checks, []);
    }
    for (const input of ['', {}, new Uint8Array(MAX_XML_BYTES + 1)]) await assert.rejects(assess(input), /5 MB/);
});

test('use only unambiguous BT-40 and BT-55, with an explicit boolean override for unclear scope', async () => {
    for (const xml of [regular.replace(country, ''), regular.replace(country, country.repeat(2)),
        regular.replace(country, country.replace('DE', 'FR')), regular.replaceAll(country, country.replace('DE', 'AT')),
        regular.replace(country, '<fake:CountryID xmlns:fake="urn:fake">DE</fake:CountryID>'),
        regular.replace('>DE<', '><ram:Name>DE</ram:Name><')]) {
        const report = await assess(xml, { germanApplication: 'true' });
        assert.equal(report.status, 'not-assessed');
        assert.equal(report.scope, 'undetermined');
        assert.deepEqual(report.checks, []);
        assert.equal((await assess(xml, { germanApplication: true })).scope, 'selected');
    }
    const aliases = regular.replaceAll('ram:', 'a:').replace('xmlns:ram=', 'xmlns:a=');
    assert.deepEqual((await assess(aliases)).checks, (await assess(regular)).checks);
});

test('a buyer VAT number, arbitrary party ID or unrelated name cannot stand in for seller data', async () => {
    const registration = '<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE111111111</ram:ID></ram:SpecifiedTaxRegistration>';
    const xml = regular.replace(/<ram:SpecifiedTaxRegistration>.*?<\/ram:SpecifiedTaxRegistration>/, '')
        .replace('</ram:BuyerTradeParty>', registration + '</ram:BuyerTradeParty>');
    assert.equal(state(await assess(xml), 'seller-tax-id'), 'missing');
    assert.equal(state(await assess(xml.replace('</ram:SellerTradeParty>', registration + '</ram:SellerTradeParty>')), 'seller-tax-id'), 'present');
    assert.equal(state(await assess(regular.replace('schemeID="FC"', 'schemeID="XX"')), 'seller-tax-id'), 'missing');
    assert.equal(state(await assess(regular.replace('Testlieferant GmbH', ' ')), 'seller'), 'missing');
    assert.equal(state(await assess(regular.replace('Testkunde GmbH', ' ')), 'buyer'), 'missing');
    assert.equal(state(await assess(regular.replace('Testweg 1', ' ')), 'seller'), 'review');
    assert.equal(state(await assess(noNumber), 'invoice-number'), 'missing');
    assert.equal(state(await assess(regular.replace('>TEST-2026-001<', '><ram:Name>Wrong field</ram:Name><')), 'invoice-number'), 'missing');
});

test('BT-2 and an equality note cannot replace a structured date or a complete, ordered period', async () => {
    const period = (start, end) => '<ram:BillingSpecifiedPeriod><ram:StartDateTime><udt:DateTimeString format="102">' +
        start + '</udt:DateTimeString></ram:StartDateTime><ram:EndDateTime><udt:DateTimeString format="102">' +
        end + '</udt:DateTimeString></ram:EndDateTime></ram:BillingSpecifiedPeriod>';
    const range = period('20240201', '20240229');
    const datedLine = noDate.replace('</ram:SpecifiedLineTradeSettlement>', range + '$&');
    const header = (range) => noDate.replace('</ram:ApplicableHeaderTradeSettlement>', range + '$&');
    for (const xml of [noDate, withNote(noDate, 'Leistungsdatum entspricht Rechnungsdatum'),
        regular.replaceAll('20260911', '20260229'), regular.replaceAll('format="102"', 'format="203"'),
        header(period('20260301', '20260228')), header(period('20260201', '')), datedLine.replace(line, '$&' + noDate.match(line)[0])]) {
        const report = await assess(xml);
        assert.equal(report.status, 'missing');
        assert.equal(state(report, 'supply-date'), 'missing');
    }
    for (const xml of [header(range), datedLine.replace(line, '$&$&')]) assert.equal(state(await assess(xml), 'supply-date'), 'present');
    assert.equal(state(await assess(regular.replace('20260911', '20260431')), 'issue-date'), 'missing');
});

test('require description, quantity and unit on every line and report bounded position indices', async () => {
    for (const invalid of ['Testleistung', 'unitCode="C62"', '>1</ram:BilledQuantity>']) {
        const bad = regular.match(line)[0].replace(invalid, invalid.startsWith('>') ? '>abc</ram:BilledQuantity>' : '');
        const result = await assess(regular.replace(line, '$&' + bad.repeat(10)));
        assert.equal(state(result, 'supply'), 'missing');
        assert.match(check(result, 'supply').detail, /Position 2, 3, 4, 5, 6, 7, 8, 9 …/);
    }
    assert.equal(state(await assess(regular.replace(line, '')), 'supply'), 'missing');
    assert.equal(state(await assess(regular.replace('<ram:Name>Testleistung</ram:Name>', '<ram:Description>Arbeit</ram:Description>')), 'supply'), 'present');
});

test('§ 33 uses exact EUR gross, never outstanding balance, and preserves unconditional checks', async () => {
    const invoice = amount => noNumber.replace('>1190.00</ram:GrandTotalAmount>', '>' + amount + '</ram:GrandTotalAmount>')
        .replace('>1190.00</ram:DuePayableAmount>', '>1</ram:DuePayableAmount>');
    for (const amount of ['250.00', '000250', '+250.0000', '249.999', '0.00']) {
        const report = await assess(invoice(amount));
        assert.equal(state(report, 'small-invoice'), 'review');
        assert.equal(state(report, 'invoice-number'), 'review');
        assert.equal(state(await assess(invoice(amount).replace('Testlieferant GmbH', '')), 'seller'), 'missing');
    }
    for (const xml of [invoice('250.00000000000000001'), invoice('250.01'), invoice('1e2'), invoice('-1'),
        invoice('1').replace('>EUR<', '>USD<'), withTax(invoice('1'), 'AE'), withTax(invoice('1'), 'K')]) {
        const report = await assess(xml);
        assert.equal(state(report, 'small-invoice'), undefined);
        assert.equal(state(report, 'invoice-number'), 'missing');
    }
});

test('§ 34a is a review hint, never inferred solely from E, 0% or a missing tax ID', async () => {
    const exempt = withTax(noNumber, 'E');
    assert.equal(state(await assess(exempt), 'small-business'), undefined);
    const result = await assess(withNote(exempt.replace('Testkunde GmbH', ''), 'Steuerfrei nach § 19 UStG'));
    assert.equal(state(result, 'small-business'), 'review');
    assert.equal(state(result, 'invoice-number'), 'review');
    assert.equal(state(result, 'buyer'), 'missing');
    assert.equal(state(result, 'exemption'), 'review');
});

test('do not confuse zero rate, VAT exemption, out of scope and reverse charge', async () => {
    const reason = text => '<ram:ExemptionReason>' + text + '</ram:ExemptionReason>';
    const code = '<ram:ExemptionReasonCode>VATEX-EU-AE</ram:ExemptionReasonCode>';
    const zero = await assess(withTax(regular, 'Z'));
    assert.equal(state(zero, 'tax-rates'), 'present');
    assert.equal(state(zero, 'exemption'), undefined);
    assert.equal(state(await assess(withTax(regular, 'O')), 'tax-treatment'), 'review');
    assert.equal(state(await assess(withTax(regular, 'E')), 'exemption'), 'missing');
    assert.equal(state(await assess(withTax(regular, 'G', reason('Ausfuhrlieferung'))), 'exemption'), 'present');
    const reverse = await assess(withTax(regular, 'AE'));
    assert.equal(state(reverse, 'reverse-charge'), 'missing');
    assert.equal(state(reverse, 'tax-amount'), undefined);
    assert.equal(state(await assess(withTax(regular, 'AE', code)), 'reverse-charge'), 'review');
    for (const s of ['Reverse charge', 'Steuerschuldnerschaft des Leistungsempfängers']) {
        assert.equal(state(await assess(withTax(regular, 'AE', reason(s))), 'reverse-charge'), 'present');
    }
    assert.equal(state(await assess(regular.replaceAll('>S<', '>AE<')), 'tax-conflict'), 'review');
    assert.equal(state(await assess(withTax(regular, 'K')), 'eu-vat-ids'), 'missing');
});

test('tax breakdown, totals and currency must come from the right header fields', async () => {
    for (const [needle, id] of [['>1000.00</ram:BasisAmount>', 'tax-base'], ['>190.00</ram:CalculatedAmount>', 'tax-amount'],
        ['>1190.00</ram:GrandTotalAmount>', 'gross']]) {
        assert.equal(state(await assess(regular.replace(needle, '></' + needle.split('</')[1])), id), 'missing');
    }
    assert.equal(state(await assess(regular.replace('currencyID="EUR"', 'currencyID="USD"')), 'tax-amount'), 'missing');
    assert.equal(state(await assess(regular.replaceAll('>19<', '>0<')), 'tax-rates'), 'review');
    const category = regular.match(/<ram:ApplicableTradeTax><ram:CalculatedAmount>.*?<\/ram:ApplicableTradeTax>/)[0];
    assert.equal(state(await assess(regular.replace(category, category + category.replace('>19<', '><'))), 'tax-rates'), 'missing');
});

test('distinguish advance, end, correction and self-billing from commercial credit', async () => {
    for (const code of ['386', '500', '875']) assert.equal(state(await assess(withType(noDate, code)), 'supply-date'), 'review');
    for (const code of ['876', '877']) assert.equal(state(await assess(withType(regular, code)), 'prepayments'), 'review');
    const paid = regular.replace('<ram:DuePayableAmount>', '<ram:TotalPrepaidAmount>1000</ram:TotalPrepaidAmount>$&');
    assert.equal(state(await assess(paid), 'prepayments'), 'review');
    assert.equal(state(await assess(paid), 'small-invoice'), undefined);
    assert.equal(state(await assess(withType(regular, '384')), 'correction'), 'review');
    assert.equal(state(await assess(withType(regular, '381')), 'self-billing'), 'review');
    assert.equal(state(await assess(withType(regular, '389')), 'self-billing'), 'present');
});

test('flag restricted profile identifiers across release families, independent of technical results', async () => {
    for (const uri of ['urn:factur-x.eu:1p0:minimum', 'urn:zugferd.de:2p0:basicwl']) {
        const report = await assess(regular.replace('urn:cen.eu:en16931:2017', uri));
        assert.equal(state(report, 'restricted-profile'), 'review');
        assert.equal(state(report, 'invoice-number'), 'present');
    }
});

test('skip only GROUP headings with linked detail lines and retain original line indices', async () => {
    const { groupedInvoice } = await import('./historical-vectors.mjs');
    const grouped = groupedInvoice(regular).replace('unitCode="C62"', '');
    assert.equal(state(await assess(grouped), 'supply'), 'present');
    const detached = grouped.replace('>1</ram:ParentLineID>', '>2</ram:ParentLineID>');
    const cycle = grouped.replace('>1</ram:LineID>', '>1</ram:LineID><ram:ParentLineID>1</ram:ParentLineID>');
    for (const xml of [detached, cycle, grouped.replace(line, '$&$&'), grouped.replace('>DETAIL<', '>GROUP<')]) {
        assert.equal(state(await assess(xml), 'supply'), 'missing');
    }
    assert.match(check(await assess(grouped.replace('unitCode="C62"', '')), 'supply').detail, /Position 2\./);
});

test('one valid period boundary leaves the performance date open', async () => {
    for (const bound of ['Start', 'End']) {
        const period = '<ram:BillingSpecifiedPeriod><ram:' + bound + 'DateTime><udt:DateTimeString format="102">20261001' +
            '</udt:DateTimeString></ram:' + bound + 'DateTime></ram:BillingSpecifiedPeriod>';
        for (const close of ['</ram:SpecifiedLineTradeSettlement>', '</ram:ApplicableHeaderTradeSettlement>']) {
            assert.equal(state(await assess(noDate.replace(close, period + close)), 'supply-date'), 'review');
        }
    }
});

test('contradictions and negations never suffice for relief or proof of reverse charge', async () => {
    const note = 'Kein Kleinunternehmer. Verzicht auf die Anwendung von § 19 UStG.';
    for (const xml of [withNote(noDate, note), withNote(noDate, 'Kleinunternehmer'), withNote(withTax(noDate, 'E'), note)]) {
        assert.equal(state(await assess(xml), 'supply-date'), 'missing');
    }
    const ae = withTax(regular, 'AE', '<ram:ExemptionReason>Kein Reverse Charge.</ram:ExemptionReason>');
    assert.equal(state(await assess(ae), 'reverse-charge'), 'review');
    const inconsistent = ae.replace('currencyID="EUR">0.00', 'currencyID="EUR">1.00');
    assert.equal(state(await assess(inconsistent), 'tax-conflict'), 'review');
    assert.equal(state(await assess(withType(regular, '261')), 'self-billing'), 'present');
});
