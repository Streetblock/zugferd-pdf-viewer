import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { extractInvoice } from '../src/pdf-validation.mjs';
import { appendPdfRevision, makeHybridPdf, xmpFor } from './pdf-fixtures.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const plain = 'text/plain';
const ubl = tag => '<' + tag + ' xmlns="urn:oasis:names:specification:ubl:schema:xsd:' + tag +
    '-2" xmlns:c="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><c:ID>TEST-2026-001</c:ID></' + tag + '>';
const edi = "UNB+UNOC:3+S+B+261223:1115+1'UNH+1+INVOIC:D:96A:UN'BGM+380+TEST-2026-001'UNT+3+1'UNZ+1+1'";

function make(extraName, mime, extraContent, options = {}) {
    return makeHybridPdf(xml, { extraName, extraMime: mime.replace('/', '#2f'), extraContent, ...options });
}

async function check(input, expected, options = {}) {
    const { content, pdfReport } = await extractInvoice(input, { ...adapter, ...options });
    assert.equal(content, xml);
    const { attachments, versions } = pdfReport.hybrid;
    const old = versions['2.5.2'].rules;
    const current = versions['2.6.0'].rules;
    for (const [i, id] of ['BR-HYBRID-19', 'BR-HYBRID-20', 'BR-HYBRID-22'].entries()) {
        assert.ok(!old.some(rule => rule.id === id));
        const rules = current.filter(rule => rule.id === id);
        assert.equal(rules.length, 1, id);
        assert.equal(rules[0].status, expected[i], rules[0].message);
        assert.equal(rules[0].exception, undefined);
        const issues = pdfReport.issues.filter(issue => issue.rule === id);
        assert.deepEqual(issues.map(issue => [issue.release, issue.severity]),
            expected[i] === 'warning' ? [['2.6.0', 'warning']] : expected[i] === 'fail' ? [['2.6.0', 'error']] : []);
    }
    const file = attachments.files.find(item => item.kind !== 'primary');
    return { file, current, legacy: old.find(rule => rule.id === '§ 6.4'), pdfReport };
}
const passed = ['pass', 'pass', 'pass'];

test('Compatibility is opt-in and keeps the strict case and national exceptions separate', async () => {
    const input = make('Aufmass.png', 'image/png', png, { relationship: 'Data' });
    for (const compatibilityMode of [undefined, 'true', false, true]) {
        const active = compatibilityMode === true;
        const { pdfReport } = await check(input, [active ? 'warning' : 'fail', 'pass', 'pass'], { compatibilityMode });
        const { hybrid } = pdfReport;
        const edition = hybrid.versions['2.6.0'];
        assert.equal(hybrid.compatibilityMode, active);
        assert.equal(edition.strictStatus, 'fail');
        assert.equal(edition.status, active ? 'unknown' : 'fail');
        // The same PDF remains undecided under 2.5.2 in both modes.
        assert.equal(pdfReport.status, 'partial');
        for (const [number, kind] of [['11', 'Data'], ['19', 'PNG']]) {
            const rule = edition.rules.find(r => r.id === 'BR-HYBRID-' + number);
            assert.equal(rule.strictStatus, 'fail');
            assert.equal(rule.status, active ? 'warning' : 'fail');
            assert.equal(rule.compatibility, active ? kind : undefined);
            assert.equal(rule.exception, undefined);
            assert.equal(rule.severity, 'fatal');
            assert.equal(rule.effectiveSeverity, active ? 'warning' : 'fatal');
        }
        assert.equal(hybrid.versions['2.5.2'].rules.find(r => r.id === '§ 6.4').status, 'unknown');
    }
});

test('Compatibility never waives a second invalid format, a false PNG declaration or unrelated failures', async () => {
    const damaged = Buffer.from(png);
    damaged[45] ^= 1;
    for (const [mime, bytes] of [['image/jpeg', png], ['image/png', png.subarray(0, 20)], ['image/png', damaged],
        ['image/png', Buffer.concat([png, Buffer.from('extra')])], ['image/png', makeHybridPdf(xml)]]) {
        await check(make('Aufmass.png', mime, bytes), ['fail', 'pass', 'pass'], { compatibilityMode: true });
    }
    const mixed = appendPdfRevision(make('Aufmass.png', 'image/png', png), new Map([
        [8, '<< /Type /Filespec /F (Aufmass.png) /UF (Aufmass.png) /AFRelationship /Supplement /EF << /F 9 0 R /UF 10 0 R >> >>'],
        [10, '<< /Type /EmbeddedFile /Subtype /image#2fpng /Length 4 >>\nstream\ntext\nendstream'],
    ]));
    await check(mixed, ['fail', 'pass', 'pass'], { compatibilityMode: true });
    for (const options of [{ relationship: 'Source' }, { missingAF: true }, { mime: 'text#2fplain' }]) {
        const data = await extractInvoice(make('Aufmass.png', 'image/png', png, options), { ...adapter, compatibilityMode: true });
        assert.equal(data.pdfReport.hybrid.versions['2.6.0'].status, 'fail');
    }
});

test('BR-HYBRID-19 identifies actual files even under misleading extensions', async t => {
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
    const jpg = Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0001ffd9', 'hex');
    const tiff = Buffer.from('49492a0008000000030000010300010000000100000001010300010000000100000011010400010000003200000000000000ff', 'hex');
    for (const [format, mime, data] of [
        ['pdf', 'application/pdf', makeHybridPdf(xml)], ['gif', 'image/gif', gif],
        ['jpg', 'image/jpeg', jpg], ['tiff', 'image/tiff', tiff], ['txt', plain, 'Lieferschein'],
        ['xml', 'text/xml', '<order/>'], ['xml', 'application/xml', '<delivery/>'],
        ['json', 'application/json', '{"menge":3}'], ['csv', 'text/csv', 'Artikel,Menge\r\n"A,\r\nB",1\r\n'],
        ['csv', 'text/csv', 'Artikel;Menge\nLeistung;2'],
    ]) await t.test(mime + ' · ' + format, async () => {
        const { file, legacy } = await check(make('Lieferschein.dat', mime, data), passed);
        assert.equal(legacy.status, 'pass');
        assert.deepEqual(file.formats, [{ key: 'F', format, mime, status: 'pass' }]);
    });
});

test('BR-HYBRID-19 keeps genuine PNG, MIME mismatches and undecidable bytes separate', async () => {
    const { file, legacy, pdfReport } = await check(make('Aufmass.jpg', 'image/png', png), ['fail', 'pass', 'pass']);
    assert.equal(file.formats[0].format, 'png');
    assert.equal(legacy.status, 'unknown');
    assert.equal(pdfReport.status, 'partial');
    for (const [mime, bytes] of [
        ['image/jpeg', png], ['application/pdf', 'Only text'], [plain, '<order/>'],
        ['application/xml', makeHybridPdf(xml)], ['text/xml', png],
        [plain, '{"menge":2}'], ['application/json', '{bad}'], ['image/png', makeHybridPdf(xml)],
    ]) {
        const result = await check(make('Angebot.pdf', mime, bytes), ['fail', 'pass', 'pass']);
        assert.equal(result.legacy.status, 'fail');
    }
    for (const broken of ['%PDF-1.7\n%%EOF', 'GIF89a', Buffer.of(0xff, 0x00, 0xf0)]) {
        await check(make('Aufmass.pdf', 'application/pdf', broken), ['unknown', 'unknown', 'unknown']);
    }
});

test('BR-FX-DE-03 follows both party countries and never relaxes the PNG restriction', async t => {
    const xmp = xmpFor().replace('fx:DocumentFileName="factur-x.xml"', 'fx:DocumentFileName="other.xml"');
    for (const [seller, buyer, application] of [
        ['DE', 'DE', 'DE'], ['FR', 'FR', 'FR'], ['DE', 'FR', null], ['FR', 'DE', null],
    ]) await t.test(seller + '/' + buyer, async () => {
        const countries = [seller, buyer];
        const source = xml.replaceAll('<ram:CountryID>DE</ram:CountryID>',
            () => '<ram:CountryID>' + countries.shift() + '</ram:CountryID>');
        const pdf = makeHybridPdf(source, {
            xmp, extraName: 'Aufmass.png', extraMime: 'image#2fpng', extraContent: png,
        });
        for (const germanApplication of [false, true]) {
            const { pdfReport: { hybrid } } = await extractInvoice(pdf, { ...adapter, germanApplication });
            assert.deepEqual([hybrid.sellerCountry, hybrid.buyerCountry], [seller, buyer]);
            assert.equal(hybrid.application, germanApplication ? 'DE' : application);
            const current = hybrid.versions['2.6.0'];
            const rule = id => current.rules.find(r => r.id === 'BR-HYBRID-' + id);
            for (const id of ['08', '14']) {
                assert.equal(rule(id).status, application === 'DE' ? 'warning' : 'fail');
                assert.equal(rule(id).exception, application === 'DE' ? 'BR-FX-DE-03' : undefined);
            }
            assert.equal(rule('19').status, 'fail');
            assert.equal(rule('19').exception, undefined);
            assert.equal(current.status, 'fail');
            assert.ok(hybrid.versions['2.5.2'].rules.every(r => !r.exception));
            const { pdfReport } = await extractInvoice(pdf, { ...adapter, germanApplication, compatibilityMode: true });
            const adjusted = pdfReport.hybrid.versions['2.6.0'].rules;
            const pngRule = adjusted.find(r => r.id === 'BR-HYBRID-19');
            assert.equal(pngRule.status, hybrid.application === 'DE' ? 'warning' : 'fail');
            assert.equal(pngRule.strictStatus, 'fail');
            assert.equal(pngRule.exception, undefined);
            for (const id of ['08', '14']) assert.deepEqual(adjusted.find(r => r.id === rule(id).id), rule(id));
        }
    });
});

test('Text, CSV and MIME parameters are not interchangeable evidence', async () => {
    await check(make('Gruss.txt', plain, 'Hallo, Frau Müller!\nDanke, bis bald!'), ['unknown', 'pass', 'pass']);
    await check(make('Liste.csv', 'text/csv', 'einzelne Spalte'), ['unknown', 'pass', 'pass']);
    await check(make('Gruss.txt', 'text/plain#3B#20charset=UTF-8', 'Guten Tag!'), passed);
    await check(make('Gruss.txt', 'text/plain#3B#20charset=other', 'Guten Tag!'), ['unknown', 'pass', 'pass']);
});

test('BR-HYBRID-19 checks each EF mapping, even if the bytes match', async () => {
    const input = make('Details.txt', plain, 'Details');
    const spec = '<< /Type /Filespec /F (Details.txt) /UF (Details.txt) /AFRelationship /Supplement /EF << /F 9 0 R /UF 10 0 R >> >>';
    for (const type of ['', '/Subtype /image#2fgif']) {
        const pdf = appendPdfRevision(input, new Map([[8, spec],
            [10, '<< /Type /EmbeddedFile ' + type + ' /Length 7 >>\nstream\nDetails\nendstream']]));
        const { file } = await check(pdf, ['fail', 'pass', 'pass']);
        assert.deepEqual(file.formats.map(row => [row.key, row.status]), [['F', 'pass'], ['UF', 'fail']]);
    }
});

test('Uninspected file references, recovery and missing national context stay open', async () => {
    await check(makeHybridPdf(xml), passed);
    await check(makeHybridPdf(xml, { recovery: true }), ['unknown', 'unknown', 'unknown']);
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /AF [8 0 R] >>';
    await check(appendPdfRevision(makeHybridPdf(xml), new Map([[3, page],
        [8, '<< /Type /Filespec /F (note.xml) /UF (note.xml) /EF << /F 5 0 R >> /AFRelationship /Data >>']])),
        ['unknown', 'unknown', 'unknown']);
    const foreign = makeHybridPdf(xml.replace('<ram:CountryID>DE', '<ram:CountryID>AT'), { extraMime: 'text#2fplain' });
    const adapterFor = germanApplication => extractInvoice(foreign, { ...adapter, germanApplication });
    for (const germanApplication of [false, true]) {
        const { pdfReport } = await adapterFor(germanApplication);
        const rule = pdfReport.hybrid.versions['2.6.0'].rules.find(r => r.id === 'BR-HYBRID-19');
        assert.equal(rule.status, germanApplication ? 'pass' : 'unknown');
    }
});

test('BR-HYBRID-20 identifies invoice representations by content and requires exact names', async () => {
    for (const [expected, mime, data] of [
        ['factur-xubl.xml', 'application/xml', ubl('Invoice')],
        ['factur-xubl.xml', 'text/xml', ubl('CreditNote')],
        ['factur-xedifact.edi', plain, edi],
        ['factur-xedifact.edi', plain, "UNH+12?+34+INVOIC:D:96A:UN'"],
        ['factur-xedifact.edi', 'application/EDIFACT', 'UNA*;,? ~UNB;UNOC*3;A;B~UNH;2;INVOIC*D*96A*UN~UNT;2;2~'],
    ]) {
        const { file } = await check(make(expected, mime, data), passed);
        assert.deepEqual(file.representations, [expected.endsWith('.edi') ? 'edifact' : 'ubl']);
        for (const wrong of [expected.toUpperCase(), 'Details.dat']) {
            const { legacy } = await check(make(wrong, mime, data), ['pass', 'fail', 'pass']);
            assert.equal(legacy.status, 'fail');
        }
        const xmp = xmpFor().replace('factur-x.xml', expected);
        const { current, legacy } = await check(make(expected, mime, data, { xmp }), ['pass', 'fail', 'pass']);
        assert.equal(legacy.status, 'pass', '2.5.2 §6.4 specifies names. Its XMP findings belong to the separate XMP rules.');
        assert.equal(current.find(rule => rule.id === 'BR-HYBRID-14').status, 'warning');
    }
});

test('No primary invoice selection or download for an alternate representation marked as primary', async () => {
    for (const payload of [ubl('Invoice'), edi]) {
        await assert.rejects(extractInvoice(makeHybridPdf(payload), adapter), {
            rule: 'BR-HYBRID-16', status: 'fail', message: /BR-HYBRID-20/,
        });
    }
});

test('BR-HYBRID-20 does not treat unrelated XML, orders or quoted EDI text as invoices', async () => {
    for (const [mime, data] of [
        ['text/xml', '<Invoice xmlns="urn:other"/>'], ['application/xml', ubl('DespatchAdvice')],
        [plain, "UNH+2+ORDERS:D:96A:UN'FTX+AAI+++Example ?'UNH+2+INVOIC:D:96A:UN'"],
        [plain, "Beispiel UNH+2+INVOIC:D:96A:UN'"],
    ]) {
        const { file } = await check(make('Bestellung.dat', mime, data), passed);
        assert.deepEqual(file.representations, []);
    }
});

test('BR-HYBRID-22 warns on ambiguous roles and accepts useful names or descriptions', async () => {
    for (const name of ['file-1.txt', 'Anlage_01.txt', '123.txt']) {
        const { pdfReport } = await check(make(name, plain, 'Note'), ['pass', 'pass', 'warning']);
        assert.equal(pdfReport.hybrid.versions['2.6.0'].status, 'unknown'); // Empty page, BR-HYBRID-21 open.
        const old = pdfReport.hybrid.versions['2.5.2'];
        assert.equal(old.status, 'unknown');
        assert.equal(old.rules.find(r => r.id === 'BR-HYBRID-02').status, 'unknown');
        assert.equal(old.rules.find(r => r.id === '§ 6.4').status, 'pass');
        const { file } = await check(make(name, plain, 'Note', { extraDescription: 'Lieferschein Nr. 42' }), passed);
        assert.equal(file.description, 'Lieferschein Nr. 42');
    }
    await check(make('Lieferung.txt', plain, 'Notiz'), passed);
    await check(make('factur-xubl.xml', 'text/xml', '<order/>'), ['pass', 'pass', 'warning']);
});
