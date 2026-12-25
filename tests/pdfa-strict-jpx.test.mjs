import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaJpxReferenceCases } from './pdfa-jpx-reference-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const fixtures = new Map(makePdfaJpxReferenceCases(xml).map(({ name, bytes }) => [name, bytes]));

async function check(pdf, expected) {
    const report = await validatePdfA(pdf, { profile: '3b' });
    const failed = Object.keys(expected).filter(id => expected[id] === 'fail').sort();
    assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id).sort(), failed);
    assert.equal(report.status, failed.length ? 'invalid' : 'partial');
    for (const [id, status] of Object.entries(expected)) {
        assert.equal(report.rules.find(r => r.id === id)?.status, status, id);
    }
}

// These fixtures have one unfiltered JP2 container inside a direct JPX stream.
// Undo only the changed Ssiz fields and compare the entire PDF to its control.
for (const [label, bits, depth] of [
    ['mixed', [9, 8, 8], 'fail'],
    ['inconsistent', [9, 9, 9], 'unknown'],
    ['opacity', [8, 8, 8, 9], 'unknown'],
]) {
    test('JP2 header versus SIZ precision, ' + label, async () => {
        const pdf = Buffer.from(fixtures.get('jpx-rules-' + label + '-siz.pdf'));
        const header = pdf.indexOf('ihdr') + 4;
        const start = pdf.indexOf('jp2c') + 4;
        assert.ok(header > 4 && start > header);
        assert.equal(pdf[header + 10], 7);
        assert.equal(pdf.readUInt32BE(start), 0xff4fff51);
        assert.equal(pdf.readUInt16BE(start + 40), bits.length);
        await check(pdf, { 'PDF-JPX-CODESTREAM': 'fail', '6.2.8.3-5': depth });
        for (const [i, precision] of bits.entries()) {
            const offset = start + 42 + 3 * i;
            assert.equal(pdf[offset], precision - 1);
            pdf[offset] = 7;
        }
        assert.deepEqual(pdf, fixtures.get(bits.length === 4 ? 'jpx-rules-rgba.pdf' : 'jpx-rules-rgb.pdf'));
        await check(pdf, { 'PDF-JPX-CODESTREAM': 'pass', '6.2.8.3-5': 'pass' });
    });
}

test('Restoring blue in cdef leaves exactly one opacity channel', async () => {
    const pdf = Buffer.from(fixtures.get('multiple distinct opacity channels cannot establish one image mask'));
    const cdef = pdf.indexOf('cdef') + 4;
    assert.ok(cdef > 4);
    assert.deepEqual(Array.from({ length: 13 }, (_, i) => pdf.readUInt16BE(cdef + 2 * i)),
        [4, 0, 0, 1, 1, 0, 2, 2, 1, 0, 3, 1, 0]);
    await check(pdf, { '6.2.8.3-1': 'fail', 'PDF-JPX-ALPHA': 'fail' });
    pdf.writeUInt16BE(0, cdef + 16); // channel 2 is a colour
    pdf.writeUInt16BE(3, cdef + 18); // blue
    assert.deepEqual(pdf, fixtures.get('straight RGBA JP2 alpha is supported with a calibrated page group'));
    await check(pdf, { '6.2.8.3-1': 'pass', 'PDF-JPX-ALPHA': 'pass' });
});

test('A missing XObject fails the resource rule independently of JPX', async () => {
    const pdf = Buffer.from(fixtures.get('jpx-applicability-missing-resource.pdf'));
    const offset = pdf.lastIndexOf('/X Do');
    assert.ok(offset > 0 && !pdf.includes('/JPXDecode'));
    await check(pdf, { '6.2.2-2': 'fail', '6.2.8.3-1': 'unknown' });
    pdf.write('q Q  ', offset, 'ascii');
    await check(pdf, { '6.2.2-2': 'not-applicable', '6.2.8.3-1': 'not-applicable' });
});
