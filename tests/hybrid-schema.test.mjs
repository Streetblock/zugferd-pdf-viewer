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
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const domestic = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const foreign = domestic.replace('<ram:CountryID>DE', '<ram:CountryID>AT');
const original = xmpFor();
const uri = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';
const declaration = original.match(/<rdf:Bag>(.*?)<\/rdf:Bag>/s)[1];
const property = declaration.match(/<rdf:Seq>\s*(<rdf:li .*?<\/rdf:li>)/s)[1];
const other = declaration.replace(uri, 'urn:example:custom#')
    .replace('>fx<', '>custom<').replace('Factur-X', 'Other')
    .replace(/<rdf:Seq>.*?<\/rdf:Seq>/s, `<rdf:Seq>${property.replaceAll('DocumentType', 'Custom')}</rdf:Seq>`);

async function inspect(xmp, invoice = domestic) {
    // Keep an accidentally malformed mutation from masquerading as a rule failure.
    V.parse(xmp);
    return (await extractInvoice(makePdf(invoice, { xmp }), adapter)).pdfReport;
}

function expectRules(report, expected, isDomestic = true) {
    assert.equal(report.hybrid.domesticDE, isDomestic);
    for (const [number, status] of Object.entries(expected)) {
        const id = 'BR-HYBRID-' + number;
        for (const release of ['2.5.2', '2.6.0']) {
            const results = report.hybrid.versions[release].rules.filter(rule => rule.id === id);
            assert.equal(results.length, 1, release + ' ' + id);
            const relaxed = isDomestic && release === '2.6.0' && status === 'fail';
            assert.equal(results[0].status, relaxed ? 'warning' : status, release + ' ' + id);
            assert.equal(results[0].exception, relaxed ? 'BR-FX-DE-03' : undefined);
        }
    }
}

test('A complete Factur-X extension can use equivalent RDF forms and coexist with another schema', async t => {
    const nested = declaration.replaceAll('<rdf:li rdf:parseType="Resource">', '<rdf:li><rdf:Description>')
        .replaceAll('</rdf:li>', '</rdf:Description></rdf:li>');
    const compact = nested.replace(/<rdf:Description>\s*<pdfaProperty:name>(\w+)<\/pdfaProperty:name>/g,
        '<rdf:Description pdfaProperty:name="$1">');
    for (const [name, xmp] of [
        ['original', original],
        ['nested descriptions', original.replace(declaration, nested)],
        ['attributes in property declarations', original.replace(declaration, compact)],
        ['unrelated schema first', original.replace(declaration, other + declaration)],
        ['incidental title match', original.replace(declaration, other.replace('Other', 'Vendor Factur-X Support') + declaration)],
        ['different XML prefix on the instance', original.replace('xmlns:fx=', 'xmlns:alias=').replaceAll(' fx:', ' alias:')],
    ]) await t.test(name, async () => {
        if (name !== 'original') assert.notEqual(xmp, original);
        expectRules(await inspect(xmp), { '03': 'pass', '04': 'pass', '05': 'pass', '06': 'pass' });
    });
});

test('Only one document-level Factur-X declaration supplies URI and prefix evidence', async t => {
    for (const [name, xmp] of [
        ['missing', xmpFor('EN 16931', { extension: false })],
        ['duplicate', original.replace(declaration, declaration + declaration)],
        ['unrelated namespace', original.replace(declaration, other)],
        ['other RDF subject', original.replace('rdf:about=""', 'rdf:about="urn:example:other"')],
    ]) await t.test(name, async () => {
        const report = await inspect(xmp);
        expectRules(report, { '03': 'fail', '04': 'unknown', '05': 'unknown' });
        if (name === 'missing') {
            assert.equal(report.pdfA.rules.find(rule => rule.id === '6.6.2.3.1-1')?.status, 'fail');
            assert.equal(report.pdfA.status, 'invalid');
            assert.equal(report.status, 'invalid');
        }
    });
});

test('The Factur-X URI and declared prefix are independent of each other and of the schema shape', async t => {
    for (const wrong of [uri.slice(0, -1), uri.toLowerCase(), 'urn:factur-x.pdfa:CrossIndustryDocument:1p0#',
        'urn:factur-x:pdfa:CrossIndustryDocument:1p0#']) {
        await t.test(wrong, async () => {
            const changed = original.replace(uri, wrong); // Only the declaration, never the invoice properties.
            for (const source of [domestic, foreign]) {
                expectRules(await inspect(changed, source), { '03': 'pass', '04': 'fail', '05': 'pass' }, source === domestic);
            }
        });
    }
    for (const source of [domestic, foreign]) {
        expectRules(await inspect(original.replace('>fx<', '>FX<'), source),
            { '03': 'pass', '04': 'pass', '05': 'fail' }, source === domestic);
    }
});

test('BR-HYBRID-03 checks the property declarations inside the designated Bag and Seq', async t => {
    for (const [name, xmp] of [
        ['schema outside Bag', original.replaceAll('rdf:Bag', 'rdf:Seq')],
        ['properties outside Seq', original.replaceAll('rdf:Seq', 'rdf:Bag')],
        ['missing declaration', original.replace(property, '')],
        ['duplicate declaration', original.replace(property, property + property)],
        ['missing field', original.replace('<pdfaProperty:description>DocumentType</pdfaProperty:description>', '')],
        ['duplicate field', original.replace('<pdfaProperty:name>DocumentType</pdfaProperty:name>', '$&$&')],
        ['wrong field namespace', original.replaceAll('pdfaProperty:name', 'pdfaSchema:name')],
        ['wrong name', original.replace('>DocumentType<', '>Documenttype<')],
        ['wrong type', original.replace('>Text<', '>Integer<')],
        ['wrong category', original.replace('>external<', '>internal<')],
        ['missing property supplied by another schema', original.replace(declaration,
            declaration.replace(property, '') + other.replaceAll('Custom', 'DocumentType'))],
    ]) await t.test(name, async () => {
        assert.notEqual(xmp, original);
        expectRules(await inspect(xmp), { '03': 'fail' });
        expectRules(await inspect(xmp, foreign), { '03': 'fail' }, false);
    });
});
