import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { extractInvoice, sha256 } from '../src/pdf-validation.mjs';
import { appendPdfRevision, makeHybridPdf, xmpFor } from './pdf-fixtures.mjs';
import { makePdfaAssociatedFilesCases } from './pdfa-associated-files-cases.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const foreign = xml.replace('<ram:CountryID>DE', '<ram:CountryID>AT');
const base = makeHybridPdf(xml);
const revision = (...entries) => appendPdfRevision(base, new Map(entries));
const catalog = af => `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 7 0 R >> /AF [${af}] /Metadata 6 0 R >>`;
const spec = (name, ef, relationship = 'Supplement') =>
    `<< /Type /Filespec /F (${name}) /UF (${name}) /EF << ${ef} >> /AFRelationship /${relationship} >>`;
function supplement(name, payload, { relationship, mime = 'text#2fxml', xmp = xmpFor(), key = name, ascii = name } = {}) {
    const bytes = Buffer.from(payload);
    return appendPdfRevision(makeHybridPdf(xml, { xmp }), new Map([
        [1, catalog('8 0 R 4 0 R 8 0 R 4 0 R')],
        [7, `<< /Names [(${key}) 8 0 R (factur-x.xml) 4 0 R] >>`],
        [8, spec(name, '/F 9 0 R', relationship).replace('/F (' + name + ')', '/F (' + ascii + ')')],
        [9, `<< /Type /EmbeddedFile /Subtype /${mime} /Length ${bytes.length} >>\nstream\n${bytes.toString('latin1')}\nendstream`]
    ]));
}
const ubl = (id, tag = 'Invoice') => `<${tag} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${tag}-2"
    xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:ID>${id}</cbc:ID></${tag}>`;

async function inspect(input, statuses = ['pass', 'pass', 'pass'], source = xml) {
    const { bytes, content, pdfReport: report } = await extractInvoice(input, adapter);
    assert.equal(content, source);
    assert.equal(report.xmlSha256, await sha256(Buffer.from(source)));
    assert.equal(report.xmlSha256, await sha256(bytes));
    const { versions, attachments } = report.hybrid;
    function rule(release, number) {
        const matches = versions[release].rules.filter(r => r.id === 'BR-HYBRID-' + number);
        assert.equal(matches.length, 1);
        assert.equal(matches[0].exception, undefined);
        return matches[0].status;
    }
    assert.ok(!versions['2.5.2'].rules.some(r => r.id === 'BR-HYBRID-16'));
    assert.deepEqual([rule('2.5.2', '12'), rule('2.6.0', '12'), rule('2.6.0', '16')], statuses, JSON.stringify(attachments));
    assert.equal(attachments.files.find(f => f.id === attachments.primaryId).kind, 'primary');
    assert.equal(attachments.files.filter(f => f.kind === 'primary').length, 1);
    assert.ok(!JSON.stringify(report).includes('<rsm:CrossIndustryInvoice'));
    return report;
}

test('BR-HYBRID-12 follows the MIME change in §6.2 in both country contexts', async t => {
    for (const [mime, expected] of [['text#2fxml', ['pass', 'pass']], ['application#2Fxml', ['fail', 'pass']],
        ['Text#2fXML', ['pass', 'pass']], ['APPLICATION#2fXml', ['fail', 'pass']],
        ['text#2fplain', ['fail', 'fail']], [null, ['fail', 'fail']]]) {
        await t.test(String(mime), async () => {
            for (const invoice of [xml, foreign]) {
                const report = await inspect(makeHybridPdf(invoice, { mime }), [...expected, 'pass'], invoice);
                if (mime === 'application#2Fxml') {
                    assert.deepEqual(report.issues.filter(i => i.rule === 'BR-HYBRID-12').map(i => i.release), ['2.5.2']);
                    assert.equal(report.status, 'partial');
                }
            }
        });
    }
});

test('BR-HYBRID-12 requires document AF, the EmbeddedFiles tree and the standard stream mapping', async t => {
    const associations = new Map(makePdfaAssociatedFilesCases(xml).map(({ name, bytes }) => [name, bytes]));
    for (const [name, input, issue] of [
        ['name tree only', makeHybridPdf(xml, { missingAF: true }), 'PDF-AF'],
        ['page AF', makeHybridPdf(xml, { missingAF: true, pageAF: true }), 'PDF-AF'],
        ['marked page content only', associations.get('af-named.pdf'), 'PDF-AF'],
        ['thumbnail only', associations.get('af-thumbnail.pdf'), 'PDF-AF'],
        ['mask Form only', associations.get('af-mask-calibrated.pdf'), 'PDF-AF'],
        ['marked mask content only', associations.get('af-mask-calibrated-marked.pdf'), 'PDF-AF'],
        ['catalog only', makeHybridPdf(xml, { afOnly: true }), 'PDF-NAME-TREE'],
        ['different Filespec in AF', revision([1, catalog('8 0 R')], [8, spec('other.txt', '/F 9 0 R')],
            [9, '<< /Type /EmbeddedFile /Subtype /text#2fplain /Length 1 >>\nstream\na\nendstream']), 'PDF-AF'],
        ['platform-specific EF only', revision([4, spec('factur-x.xml', '/DOS 5 0 R', 'Alternative')]), 'PDF-EF-F'],
        ['file name missing', makeHybridPdf(xml, { missingUF: true }), 'PDF-FILENAME'],
    ]) await t.test(name, async () => {
        const report = await inspect(input, ['fail', 'fail', 'pass']);
        assert.ok(report.issues.some(i => i.rule === issue && i.severity === 'error'));
        assert.equal(report.status, 'invalid');
    });
});

test('Nested name trees, aliases, and repeated AF references still identify one Filespec', async () => {
    const report = await inspect(revision([1, catalog('4 0 R 4 0 R')], [7, '<< /Kids [8 0 R] >>'],
        [8, '<< /Kids [9 0 R] >>'], [9, '<< /Names [(A) 4 0 R (B) 4 0 R] >>']));
    const { files } = report.hybrid.attachments;
    assert.equal(files.length, 1);
    assert.equal(files[0].catalogReferences, 2);
    assert.deepEqual(files[0].nameTreeKeys, ['A', 'B']);
});

test('A colliding name tree key cannot bind the same name to two different Filespecs', async () => {
    const input = appendPdfRevision(makeHybridPdf(xml, { extraMime: 'text#2fplain' }),
        new Map([[7, '<< /Names [(A) 8 0 R (A) 4 0 R] >>']]));
    const report = await inspect(input, ['fail', 'fail', 'unknown']);
    assert.ok(report.issues.some(i => i.rule === 'PDF-NAME-TREE-CONFLICT'));
});

test('A disguised CII rejected by the safe XML parser must not disappear as binary data', async () => {
    for (const payload of [
        xml.replace(/<\?xml[^>]+>/, '<!DOCTYPE rsm:CrossIndustryInvoice>'),
        '<!-- note --><rsm:CrossIndustryInvoice',
        Buffer.from(xml.replace('UTF-8', 'unsupported'), 'utf16le')
    ]) {
        await assert.rejects(extractInvoice(supplement('details.bin', payload, { mime: 'application#2foctet-stream' }), adapter),
            { rule: 'BR-HYBRID-16', status: 'unknown' });
    }
});

test('An attachment outside the catalogue inventory or a repaired xref prevents an unqualified -16 result', async () => {
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /AF [8 0 R] >>';
    const report = await inspect(revision([3, page], [8, spec('second.xml', '/F 5 0 R')]), ['pass', 'pass', 'unknown']);
    assert.equal(report.pdfA.embeddedFileCounts.fileSpecifications, 2);
    assert.equal(report.hybrid.attachments.files.length, 1);
    await inspect(makeHybridPdf(xml, { recovery: true }), ['unknown', 'unknown', 'unknown']);
});

test('The primary must be a CII, regardless of filenames, order, relationships or matching hashes', async t => {
    for (const [name, input] of [
        ['only delivery note', makeHybridPdf('<delivery/>')],
        ['wrong namespace', makeHybridPdf('<CrossIndustryInvoice xmlns="urn:other"/>')],
        ['UBL instead of CII', makeHybridPdf(ubl('TEST-2026-001'))],
        ['different Filespec with same stream', makeHybridPdf(xml, { duplicate: true })],
        ['second CII with same content', supplement('other.xml', xml)],
        ['CII hidden in an apparent image', supplement('scan.png', xml.replace('TEST-2026-001', 'SECOND'), { mime: 'image#2fpng' })],
        ['CII using a supplementary name', supplement('factur-xubl.xml', xml)],
        ['supporting XML claiming the primary name', supplement('other.xml', '<delivery/>', { key: 'xrechnung.xml' })]
    ]) await t.test(name, async () => {
        await assert.rejects(extractInvoice(input, adapter), { rule: 'BR-HYBRID-16', release: '2.6.0', status: 'fail' });
    });
    const broken = revision([7, '<< /Names [(factur-x.xml) 4 0 R (unknown.xml) null] >>']);
    await assert.rejects(extractInvoice(broken, adapter), { rule: 'BR-HYBRID-16', status: 'unknown' });
});

test('A supporting XML may precede the invoice and have its own relationship', async () => {
    for (const relationship of ['Data', 'Supplement', 'Unspecified']) {
        const report = await inspect(supplement('details.xml', '<delivery/>', { relationship }));
        const { files, primaryId } = report.hybrid.attachments;
        assert.deepEqual(files.map(f => f.kind), ['supporting-xml', 'primary']);
        assert.equal(primaryId, files[1].id);
        assert.equal(files[0].xmpTarget, false);
        assert.equal(files[1].xmpTarget, true);
    }
});

test('DE/DE warnings for XMP mismatches do not relax an actual conflicting attachment assignment', async () => {
    const xmp = xmpFor().replace('factur-x.xml', 'details.xml');
    const report = await inspect(supplement('details.xml', '<delivery/>', { xmp }), ['pass', 'pass', 'fail']);
    assert.equal(report.hybrid.versions['2.6.0'].rules.find(r => r.id === 'BR-HYBRID-14').status, 'warning');
    assert.equal(report.status, 'invalid');
});

test('Supplementary UBL representations need an unambiguous role and consistent invoice ID', async () => {
    for (const kind of ['Invoice', 'CreditNote']) {
        const report = await inspect(supplement('factur-xubl.xml', ubl('TEST-2026-001', kind)), ['pass', 'pass', 'unknown']);
        assert.equal(report.hybrid.attachments.files[0].kind, 'ubl');
    }
    await inspect(supplement('factur-xubl.xml', ubl('OTHER')), ['pass', 'pass', 'fail']);
    await inspect(supplement('factur-xubl.xml', ubl('')), ['pass', 'pass', 'unknown']);
    await inspect(supplement('factur-xubl.xml', ubl('TEST-2026-001'), { ascii: 'abc.xml' }), ['pass', 'pass', 'unknown']);
    await inspect(supplement('other.xml', ubl('OTHER')), ['pass', 'pass', 'unknown']);
    await inspect(supplement('factur-xubl.xml', '<note/>'), ['pass', 'pass', 'unknown']);
    const edi = await inspect(supplement('factur-xedifact.edi', "UNH+1+INVOIC:D:96A:UN'", { mime: 'text#2fplain' }),
        ['pass', 'pass', 'unknown']);
    assert.equal(edi.hybrid.attachments.files[0].kind, 'edifact');
});

test('BR-HYBRID-12 rejects a broken catalogue path even if a tolerant reader finds the invoice', async t => {
    for (const [name, input, issue] of [
        ['same key and Filespec twice', revision([7, '<< /Names [(A) 4 0 R (A) 4 0 R] >>']), 'PDF-DUPLICATE-NAME'],
        ['odd leaf', revision([7, '<< /Names [(A) 4 0 R (B)] >>']), 'PDF-odd-name-tree-entries'],
        ['non-string key', revision([7, '<< /Names [(A) 4 0 R /B 4 0 R] >>']), 'PDF-invalid-name-tree-key'],
        ['mixed node', revision([7, '<< /Names [(A) 4 0 R] /Kids [8 0 R] >>'],
            [8, '<< /Names [(B) 4 0 R] >>']), 'PDF-mixed-name-tree-node'],
        ['cyclic tree', revision([7, '<< /Kids [8 0 R 7 0 R] >>'],
            [8, '<< /Names [(A) 4 0 R] >>']), 'PDF-repeated-name-tree-node'],
        ['null AF entry', revision([1, catalog('4 0 R null')]), 'PDF-invalid-file-specification'],
    ]) await t.test(name, async () => {
        const report = await inspect(input, ['fail', 'fail', 'unknown']);
        assert.ok(report.issues.some(i => i.rule === issue));
        assert.equal(report.status, 'invalid');
    });
});

test('BR-HYBRID-12 compares original generation numbers even when PDF.js returns the same cached Filespec', async () => {
    for (const input of [
        revision([1, catalog('4 1 R')]),
        revision([1, catalog('4 0 R 4 1 R')]),
        revision([7, '<< /Names [(A) 4 0 R (B) 4 1 R] >>']),
    ]) {
        const report = await inspect(input, ['fail', 'fail', 'unknown']);
        const refs = [...report.associatedFiles, ...report.nameTreeEntries];
        assert.ok(refs.every(entry => entry.fileId === report.hybrid.attachments.primaryId));
        assert.deepEqual(new Set(refs.map(entry => entry.ref)), new Set(['4R', '4R1']));
        assert.ok(report.hybrid.attachments.problems.some(message => message.includes('Generation')));
    }
});

test('Repeated AF references up to the inspection budget do not prove a malformed binding', async () => {
    const report = await inspect(revision([1, catalog('4 0 R '.repeat(512))]), ['unknown', 'unknown', 'unknown']);
    assert.ok(report.issues.some(i => i.rule === 'PDF-entry-limit' && i.severity === 'warning'));
    assert.deepEqual(report.hybrid.attachments.problems, []);
});
