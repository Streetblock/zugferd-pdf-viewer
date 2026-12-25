import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { extractInvoice } from '../src/pdf-validation.mjs';
import { makeHybridPdf as makePdf, xmpFor } from './pdf-fixtures.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const xmp = xmpFor();
const country = '<ram:CountryID>DE</ram:CountryID>';
const foreign = xml.replace(country, '<ram:CountryID>AT</ram:CountryID>');
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };

async function inspect(metadata, source = xml, germanApplication = false) {
    V.parse(metadata);
    const { pdfReport } = await extractInvoice(makePdf(source, { xmp: metadata }), { ...adapter, germanApplication });
    return pdfReport;
}

function statuses(report, number) {
    return ['2.5.2', '2.6.0'].map(release => {
        const { rules } = report.hybrid.versions[release];
        const matches = rules.filter(rule => rule.id === 'BR-HYBRID-' + number);
        assert.equal(matches.length, 1, release + ' BR-HYBRID-' + number);
        return matches[0].status;
    });
}

const cases = [
    ['06', 'DocumentType', 'INVOICE', ['ORDER', 'CREDIT_NOTE', 'invoice', ' INVOICE']],
    ['07', 'ConformanceLevel', 'EN 16931', ['EN16931', 'EN 16931 ', 'BASIC-WL', 'COMFORT']],
    ['09', 'Version', '1.0', ['3.0', '2.5.2', '2.6.0', '1.0 ', '2.0']],
];

for (const [number, field, value, invalid] of cases) {
    test(`BR-HYBRID-${number} validates the exact, unique scalar ${field} on the document`, async t => {
        const attribute = `fx:${field}="${value}"`;
        const element = content => `<fx:${field}>${content}</fx:${field}>`;
        const append = (input, content) => input.replace('/></rdf:RDF>', '>' + content + '</rdf:Description></rdf:RDF>');
        const absent = xmp.replace(attribute, '');
        for (const [label, input] of [
            ...invalid.map(code => [JSON.stringify(code), xmp.replace(attribute, `fx:${field}="${code}"`)]),
            ['missing', absent],
            ['empty', xmp.replace(attribute, `fx:${field}=""`)],
            ['duplicate attribute and element', append(xmp, element(value))],
            ['nested element', append(absent, element(`<rdf:Description>${value}</rdf:Description>`))],
            ['wrong namespace', append(absent, `<bad:${field} xmlns:bad="urn:test">${value}</bad:${field}>`)],
            ['different subject', absent.replace('</rdf:RDF>', `<rdf:Description rdf:about="urn:other"
                xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#" ${attribute}/></rdf:RDF>`)],
        ]) await t.test(label, async () => {
            const report = await inspect(input);
            assert.deepEqual(statuses(report, number), ['fail', 'warning']);
            assert.deepEqual(report.issues.filter(i => i.rule === 'BR-HYBRID-' + number)
                .map(i => [i.release, i.severity, i.exception]),
            [['2.5.2', 'error', undefined], ['2.6.0', 'warning', 'BR-FX-DE-03']]);
            assert.ok(!report.issues.some(i => i.stage === 'metadata' && i.severity === 'error' && !i.release));
            assert.deepEqual(statuses(report, '03'), ['pass', 'pass']);
        });
        const invalidCode = xmp.replace(attribute, `fx:${field}="INVALID"`);
        for (const source of [foreign, xml.replace(country, ''), xml.replace(country, country + country)]) {
            const report = await inspect(invalidCode, source, true);
            assert.deepEqual(statuses(report, number), ['fail', 'fail']);
            assert.equal(report.checks.find(c => c.id === 'metadata').status, 'fail');
            assert.ok(!report.issues.some(i => i.exception));
        }
    });
}

test('A listed XMP profile and agreement with the XML are different checks', async () => {
    for (const code of ['MINIMUM', 'BASIC WL', 'BASIC', 'EN 16931', 'EXTENDED', 'XRECHNUNG']) {
        const report = await inspect(xmpFor(code), foreign);
        assert.deepEqual(statuses(report, '07'), ['pass', 'pass']);
        const expected = code === 'EN 16931' ? 'pass' : 'warning';
        assert.deepEqual(statuses(report, '15'), [expected, expected]);
        assert.ok(!report.issues.some(i => i.exception));
    }
});

test('Listed legacy versions get a recommendation, not an unknown-code failure', async () => {
    for (const version of ['1p0', '2p0', '2p1', '2p2']) {
        const report = await inspect(xmp.replace('fx:Version="1.0"', `fx:Version="${version}"`), foreign);
        assert.deepEqual(statuses(report, '09'), ['pass', 'pass']);
        assert.deepEqual(statuses(report, '10'), ['warning', 'warning']);
        assert.ok(!report.issues.some(i => i.exception));
    }
});

test('An XMP label alone cannot activate the XRechnung version convention', async () => {
    const input = xmpFor('XRECHNUNG').replace('fx:Version="1.0"', 'fx:Version="3.0"');
    assert.deepEqual(statuses(await inspect(input), '09'), ['fail', 'warning']);
    const xr = await readFile(new URL('fixtures/invoice-xrechnung.xml', import.meta.url), 'utf8');
    assert.deepEqual(statuses(await inspect(input, xr), '09'), ['pass', 'pass']);
    assert.deepEqual(statuses(await inspect(input.replace('3.0"', '2.1"'), xr), '09'), ['fail', 'warning']);
});

test('Anonymous descriptions cannot be merged to prove the invoice metadata', async () => {
    const report = await inspect(xmp.replaceAll('rdf:about=""', ''));
    assert.ok(report.issues.some(i => i.rule === 'XMP-FORMAT'));
    for (const id of ['03', '04', '05', '06', '07', '09']) assert.deepEqual(statuses(report, id), ['unknown', 'unknown']);
});

test('Separate PDF/A and invoice RDF graphs keep the structural warning and independent field results', async () => {
    const id = 'xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="3" pdfaid:conformance="B"';
    const metadata = xmp.replace(id, '').replace(/<rdf:RDF [^>]+>/,
        '$&<rdf:Description rdf:about="" ' + id + '/></rdf:RDF>$&');
    const report = await inspect(metadata);
    assert.ok(report.issues.some(i => i.rule === 'XMP-RDF-MULTIPLE' && i.severity === 'warning'));
    for (const id of ['03', '04', '05', '06', '07', '09']) assert.deepEqual(statuses(report, id), ['pass', 'pass']);
    const status = id => report.pdfA.rules.find(rule => rule.id === id).status;
    assert.equal(status('6.6.2.1-4'), 'unknown');
    for (const id of ['6.6.2.1-5', '6.6.4-2', '6.6.4-3', '6.6.2.3.1-1', '6.6.2.3.1-2']) assert.equal(status(id), 'pass', id);
});

test('A foreign RDF graph or unreadable XMP cannot yield positive FX findings', async () => {
    for (const input of ['<other/>', xmp.replace(/<rdf:RDF.*<\/rdf:RDF>/s, '$&$&')]) {
        const report = await inspect(input);
        assert.ok(report.issues.some(issue => issue.rule === 'XMP-PARSE'));
        for (const id of ['03', '04', '05', '06', '07', '09']) assert.deepEqual(statuses(report, id), ['unknown', 'unknown']);
    }
});
