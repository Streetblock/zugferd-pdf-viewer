import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { extractInvoice } from '../src/pdf-validation.mjs';
import { createHarness } from './ferd-test-harness.mjs';
import { appendPdfRevision, makeHybridPdf as makePdf, xmpFor } from './pdf-fixtures.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const country = '<ram:CountryID>DE</ram:CountryID>';
const filename = 'fx:DocumentFileName="factur-x.xml"';
const xmpName = name => xmpFor().replace(filename, `fx:DocumentFileName="${name}"`);

function changeCountry(party, replacement) {
    const tag = `<ram:${party}TradeParty>`;
    const start = xml.indexOf(tag);
    assert.ok(start !== -1);
    const changed = xml.slice(0, start) + xml.slice(start).replace(country, replacement);
    assert.notEqual(changed, xml);
    return changed;
}

function renamedAttachment(actual, unicode = actual, xmp = xmpFor()) {
    return appendPdfRevision(makePdf(xml, { xmp }), new Map([
        [4, `<< /Type /Filespec /F (${actual}) /UF (${unicode}) /AFRelationship /Alternative /EF << /F 5 0 R /UF 5 0 R >> >>`],
        [7, `<< /Names [(${actual}) 4 0 R] >>`]
    ]));
}

async function inspect(input, options = {}) {
    const { pdfReport } = await extractInvoice(input, { ...adapter, ...options });
    assert.deepEqual(Object.keys(pdfReport.hybrid.versions).sort(), ['2.5.2', '2.6.0']);
    return pdfReport;
}

function expectRule(report, id, old, current) {
    for (const [version, expected] of [['2.5.2', old], ['2.6.0', current]]) {
        const results = report.hybrid.versions[version].rules.filter(rule => rule.id === id);
        assert.equal(results.length, 1, `${version} ${id}`);
        assert.equal(results[0].status, expected, `${version} ${id}: ${JSON.stringify(results[0])}`);
        const relaxed = version === '2.6.0' && expected === 'warning';
        assert.equal(results[0].exception, relaxed ? 'BR-FX-DE-03' : undefined);
    }
}

test('DE/DE never relaxes the primary AFRelationship, including with another /Supplement attachment', async () => {
    for (const relationship of ['Alternative', 'Data', 'Source']) {
        const report = await inspect(makePdf(xml, { relationship, extraMime: 'text#2fplain' }));
        assert.equal(report.hybrid.sellerCountry, 'DE');
        assert.equal(report.hybrid.buyerCountry, 'DE');
        assert.equal(report.hybrid.application, 'DE');
        if (relationship === 'Alternative') expectRule(report, 'BR-HYBRID-11', 'pass', 'pass');
        else expectRule(report, 'BR-HYBRID-11', 'warning', 'fail');
        for (const id of ['BR-HYBRID-08', 'BR-HYBRID-13', 'BR-HYBRID-14']) expectRule(report, id, 'pass', 'pass');
    }
});

test('DE/DE relaxation applies to XMP name and match independently of the actual file name', async t => {
    for (const name of ['other.xml', 'Factur-X.xml', 'factur-x.xml ', ' factur-x.xml']) {
        await t.test(JSON.stringify(name), async () => {
            const report = await inspect(makePdf(xml, { xmp: xmpName(name) }));
            expectRule(report, 'BR-HYBRID-08', 'fail', 'warning');
            expectRule(report, 'BR-HYBRID-13', 'pass', 'pass');
            expectRule(report, 'BR-HYBRID-14', 'warning', 'warning');
            assert.equal(report.hybrid.versions['2.5.2'].status, 'fail');
            assert.equal(report.hybrid.versions['2.6.0'].status, 'unknown'); // Empty page, BR-HYBRID-21 open.
        });
    }
    const element = xmpFor().replace(filename, '').replace('/></rdf:RDF>',
        '><fx:DocumentFileName> factur-x.xml</fx:DocumentFileName></rdf:Description></rdf:RDF>');
    expectRule(await inspect(makePdf(xml, { xmp: element })), 'BR-HYBRID-14', 'warning', 'warning');
    const actual = await inspect(renamedAttachment('Factur-X.xml'));
    expectRule(actual, 'BR-HYBRID-08', 'pass', 'pass');
    expectRule(actual, 'BR-HYBRID-13', 'fail', 'fail');
    expectRule(actual, 'BR-HYBRID-14', 'warning', 'warning');
    const both = await inspect(renamedAttachment('other.xml', 'other.xml', xmpName('other.xml')));
    expectRule(both, 'BR-HYBRID-08', 'fail', 'warning');
    expectRule(both, 'BR-HYBRID-13', 'fail', 'fail');
    expectRule(both, 'BR-HYBRID-14', 'pass', 'pass');
});

test('BR-HYBRID-14 needs one XMP property and an unambiguous name in the current Filespec', async () => {
    const absent = xmpFor().replace(filename, '');
    const duplicate = xmpFor().replace('/></rdf:RDF>',
        '><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName></rdf:Description></rdf:RDF>');
    for (const options of [{ xmp: absent }, { xmp: duplicate }, { missingXMP: true }]) {
        expectRule(await inspect(makePdf(xml, options)), 'BR-HYBRID-14', 'unknown', 'unknown');
    }
    const conflict = await inspect(renamedAttachment('other.xml', 'factur-x.xml'));
    expectRule(conflict, 'BR-HYBRID-14', 'unknown', 'unknown');
    assert.ok(conflict.issues.some(i => i.rule === 'PDF-FILENAME' && i.severity === 'error'));
    assert.equal(conflict.status, 'invalid');
});

test('German application and the domestic exemption are distinct decisions', async t => {
    for (const party of ['Seller', 'Buyer']) {
        for (const [scenario, replacement] of [
            ['foreign', '<ram:CountryID>AT</ram:CountryID>'],
            ['missing', ''],
            ['lowercase', '<ram:CountryID>de</ram:CountryID>'],
            ['wrong namespace', '<other:CountryID xmlns:other="urn:other">DE</other:CountryID>'],
            ['wrong path', `<ram:Other>${country}</ram:Other>`],
            ['duplicate', country + country],
            ['conflicting', country + '<ram:CountryID>AT</ram:CountryID>'],
        ]) {
            await t.test(`${party} ${scenario}`, async () => {
                const source = changeCountry(party, replacement);
                const relationship = party === 'Seller' ? 'Data' : 'Source';
                const pdf = makePdf(source, { relationship, xmp: xmpName('other.xml') });
                const inferred = await inspect(pdf);
                assert.equal(inferred.hybrid.application, null);
                expectRule(inferred, 'BR-HYBRID-11', 'unknown', 'unknown');
                const explicit = await inspect(pdf, { germanApplication: true });
                assert.equal(explicit.hybrid.application, 'DE');
                expectRule(explicit, 'BR-HYBRID-11', 'warning', 'fail');
                for (const report of [inferred, explicit]) {
                    if (scenario === 'foreign') {
                        assert.equal(report.hybrid.sellerCountry, party === 'Seller' ? 'AT' : 'DE');
                        assert.equal(report.hybrid.buyerCountry, party === 'Buyer' ? 'AT' : 'DE');
                    }
                    expectRule(report, 'BR-HYBRID-08', 'fail', 'fail');
                    expectRule(report, 'BR-HYBRID-14', 'warning', 'fail');
                }
            });
        }
    }
});

test('A DE/DE mismatch warning cannot conceal independent document association or MIME violations', async () => {
    const report = await inspect(makePdf(xml, { xmp: xmpName('other.xml'), missingAF: true, mime: 'text#2fplain' }));
    expectRule(report, 'BR-HYBRID-14', 'warning', 'warning');
    for (const rule of ['PDF-AF', 'PDF-MIME']) {
        assert.ok(report.issues.some(issue => issue.rule === rule && issue.severity === 'error'), rule);
    }
    assert.equal(report.checks.find(c => c.id === 'embedding').status, 'fail');
    assert.equal(report.status, 'invalid');
});

test('A missing or mistyped relationship is also a structural error in both releases', async () => {
    for (const relationship of [null, 'alternative']) {
        const report = await inspect(makePdf(xml, { relationship }));
        expectRule(report, 'BR-HYBRID-11', 'warning', 'fail');
        assert.ok(report.issues.some(i => i.rule === 'PDF-RELATIONSHIP' && i.severity === 'error'));
        assert.equal(report.status, 'invalid');
    }
});

test('French application needs generation evidence for Data or Source and never gets the German exemption', async () => {
    const french = xml.replaceAll(country, '<ram:CountryID>FR</ram:CountryID>');
    for (const relationship of ['Data', 'Source', 'Alternative', 'Supplement']) {
        const report = await inspect(makePdf(french, { relationship, xmp: xmpName('other.xml') }));
        assert.equal(report.hybrid.application, 'FR');
        if (relationship === 'Alternative') expectRule(report, 'BR-HYBRID-11', 'pass', 'pass');
        else if (relationship === 'Supplement') expectRule(report, 'BR-HYBRID-11', 'warning', 'fail');
        else expectRule(report, 'BR-HYBRID-11', 'unknown', 'unknown');
        expectRule(report, 'BR-HYBRID-14', 'warning', 'fail');
    }
});

test('XML and embedding cannot be combined across different successful releases', async t => {
    const harness = await createHarness(t);
    for (const [source, options, validXml, validHybrid] of [
        [xml.replace(/<ram:ApplicableHeaderTradeDelivery>.*?<\/ram:ApplicableHeaderTradeDelivery>/s, ''),
            { relationship: 'Data' }, '2.6.0', '2.5.2'],
        [xml.replace('unitCode="C62"', 'unitCode=""'), { xmp: xmpName('other.xml') }, '2.5.2', '2.6.0']
    ]) {
        const { pdfReport, xmlReport, summary } = await harness.inspectPdf(makePdf(source, options), { release: 'both' });
        assert.equal(xmlReport.versions[validXml].status, 'valid');
        assert.equal(xmlReport.versions[validHybrid].status, 'invalid');
        assert.equal(pdfReport.hybrid.versions[validXml].status, 'fail');
        const edition = pdfReport.hybrid.versions[validHybrid];
        assert.equal(edition.status, validHybrid === '2.6.0' ? 'unknown' : 'warning');
        assert.ok(edition.rules.some(r => r.status === 'warning'));
        assert.equal(summary.status, 'fail');
        assert.match(summary.label, /Kein Regelstand/);
    }
});
