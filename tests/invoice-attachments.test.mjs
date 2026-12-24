import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { collectInvoiceAttachments } from '../src/invoice-attachments.mjs';
import { extractInvoice, sha256 } from '../src/pdf-validation.mjs';
import { appendPdfRevision, makeHybridPdf } from './pdf-fixtures.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const invoice = refs => xml.replace('</ram:ApplicableHeaderTradeAgreement>', refs + '</ram:ApplicableHeaderTradeAgreement>');
const attachment = (data, name = 'Notiz.txt') => '<ram:AdditionalReferencedDocument>' +
    '<ram:IssuerAssignedID>Rapport</ram:IssuerAssignedID><ram:TypeCode>916</ram:TypeCode>' +
    '<ram:Name>Arbeitsnachweis</ram:Name><ram:AttachmentBinaryObject filename="' + name + '" mimeCode="text/plain">' +
    data + '</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument>';
const options = { extraName: 'Notiz.txt', extraMime: 'text#2fplain', extraDescription: 'Lieferschein', extraContent: 'ABC' };

test('Standalone CII attachments preserve exact binary bytes and names, independent of XML prefixes', async () => {
    const source = invoice(attachment(' \nAP8\r\nB\t/w== ', 'Hof &amp; Co.')).replaceAll('ram:', 'other:').replace('xmlns:ram=', 'xmlns:other=');
    const { files, issues } = await collectInvoiceAttachments(V.parse(source));
    const bytes = new Uint8Array([0, 255, 1, 255]);
    assert.deepEqual(issues, []);
    assert.deepEqual(files, [{ bytes, sha256: await sha256(bytes), sources: [{
        kind: 'xml', filename: 'Hof & Co.', mime: 'text/plain', description: 'Arbeitsnachweis', reference: 'Rapport',
    }] }]);
});

test('Read only BG-24 binaries in the header, never external references or unrelated fields', async () => {
    const ref = attachment('QUJD');
    const fake = ref.replace('<ram:AttachmentBinaryObject ', '<ram:AttachmentBinaryObject xmlns:ram="urn:other" ');
    const source = invoice(fake + ref.replace('916', '130') + ref.replace('916', '916</ram:TypeCode><ram:TypeCode>916')
        + '<ram:AdditionalReferencedDocument><ram:TypeCode>916</ram:TypeCode>' +
        '<ram:URIID>https://invalid.example/receipt.pdf</ram:URIID></ram:AdditionalReferencedDocument>')
        .replace('</ram:SpecifiedLineTradeAgreement>', ref + '</ram:SpecifiedLineTradeAgreement>');
    for (const input of [source, invoice(ref).replace('CrossIndustryInvoice:100', 'WrongDocument:100')]) {
        assert.deepEqual(await collectInvoiceAttachments(V.parse(input)), { files: [], issues: [] });
    }
});

test('Malformed Base64 and nested markup cannot masquerade as attachments or hide later files', async () => {
    const invalid = ['', 'Q', 'Q#JD', 'QQ', 'QQ===', 'QR==', 'QUL=', 'QUJD\u00a0', '<ram:Name>QUJD</ram:Name>'];
    const refs = invalid.map(value => attachment(value)).join('') + attachment('QUJD');
    const { files, issues } = await collectInvoiceAttachments(V.parse(invoice(refs)));
    assert.equal(issues.length, invalid.length);
    assert.ok(issues.every(message => message.includes('Base64')));
    assert.equal(files.length, 1);
    assert.equal(files[0].sources.length, 1);
    assert.deepEqual(files[0].bytes, new Uint8Array([65, 66, 67]));
});

test('CII attachment count is bounded even when every digest is identical', async () => {
    const { files, issues } = await collectInvoiceAttachments(V.parse(invoice(attachment('QQ==').repeat(513))));
    assert.equal(files.length, 1);
    assert.equal(files[0].sources.length, 512);
    assert.ok(issues.some(issue => issue.includes('Leselimit')));
});

test('PDF and XML copies share one download, distinct file references survive, and reports omit bytes', async () => {
    const content = invoice(attachment('QUJD', 'Anderer Name.txt') + attachment('YWJj'));
    const pdf = appendPdfRevision(makeHybridPdf(content, { ...options, compressed: true }), new Map([
        [1, '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 7 0 R >> /Metadata 6 0 R /AF [4 0 R 8 0 R 8 0 R 10 0 R] >>'],
        [10, '<< /Type /Filespec /F (Notiz.txt) /UF (Notiz.txt) /EF << /F 9 0 R /UF 9 0 R >> /AFRelationship /Supplement >>'],
    ]));
    const extracted = await extractInvoice(pdf, adapter);
    assert.equal(extracted.content, content);
    const { files, issues } = await collectInvoiceAttachments(V.parse(extracted.content), extracted.pdfAttachments);
    assert.deepEqual(issues, []);
    assert.deepEqual(files.map(f => new TextDecoder().decode(f.bytes)), ['ABC', 'abc']);
    assert.deepEqual(files[0].sources.map(s => [s.kind, s.filename, s.reference]), [
        ['pdf', 'Notiz.txt', '8R'], ['pdf', 'Notiz.txt', '10R'], ['xml', 'Anderer Name.txt', 'Rapport'],
    ]);
    assert.equal(files[0].sources[0].description, 'Lieferschein');
    assert.equal(files[1].sources[0].filename, 'Notiz.txt');
    assert.equal(files[0].sha256, await sha256(Buffer.from('ABC')));
    assert.notEqual(files[0].sha256, files[1].sha256);
    assert.doesNotMatch(JSON.stringify(extracted.pdfReport), /"pdfAttachments"|"bytes":|Anderer Name/);
});

test('Different supplementary EF streams stay distinct and a missing stream is reported without a fake download', async () => {
    const pdf = appendPdfRevision(makeHybridPdf(xml, options), new Map([
        [8, '<< /Type /Filespec /F (Notiz.txt) /UF (Notiz.txt) /EF << /F 9 0 R /UF 10 0 R /Unix null >> /AFRelationship /Supplement >>'],
        [10, '<< /Type /EmbeddedFile /Subtype /text#2fplain /Length 3 >>\nstream\nDEF\nendstream'],
    ]));
    const { pdfAttachments } = await extractInvoice(pdf, adapter);
    const { files, issues } = await collectInvoiceAttachments(V.parse(xml), pdfAttachments);
    assert.deepEqual(files.map(f => new TextDecoder().decode(f.bytes)), ['ABC', 'DEF']);
    assert.deepEqual(files.map(f => f.sources[0].reference), ['8R /EF/F', '8R /EF/UF']);
    assert.equal(issues.length, 1);
    assert.match(issues[0], /PDF-Anhang/);
});
