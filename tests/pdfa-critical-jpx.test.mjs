import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaJpxAlphaFixture } from './pdfa-jpx-alpha-cases.mjs';
import { makePdfaJpxReferenceCases } from './pdfa-jpx-reference-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const fixtures = new Map(makePdfaJpxReferenceCases(xml).map(({ name, bytes }) => [name, bytes]));

// Only these generated, unencrypted, direct-length image objects. Keep the
// evidence independent of PDF.js, the JP2 inspector and the expected verdicts.
function image(name, object, prefix) {
    const pdf = Buffer.from(fixtures.get(name));
    const start = pdf.lastIndexOf(`\n${object} 0 obj\n`);
    const stream = pdf.indexOf('\nstream\n', start);
    assert.ok(start >= 0 && stream > start);
    const dict = pdf.toString('latin1', start, stream);
    assert.match(dict, /\/Subtype \/Image\b/);
    const filter = prefix ? `[/${prefix} /JPXDecode]` : '/JPXDecode';
    assert.ok(dict.includes(`/Filter ${filter} `));
    const length = Number(dict.match(/\/Length (\d+)\b/)[1]);
    const end = stream + 8 + length;
    assert.equal(pdf.toString('latin1', end, end + 10), '\nendstream');
    let data = pdf.subarray(stream + 8, end);
    if (prefix === 'FlateDecode') data = inflateSync(data);
    if (prefix === 'ASCIIHexDecode') {
        const hex = data.toString('latin1');
        assert.match(hex, /^(?:[0-9a-f]{2})+>$/);
        data = Buffer.from(hex.slice(0, -1), 'hex');
    }
    return { pdf, dict, data };
}

function checkEightBits(data, count) {
    const header = data.indexOf('ihdr') + 4;
    const codestream = data.indexOf('jp2c') + 4;
    assert.ok(header > 4 && codestream > header);
    assert.equal(data.readUInt16BE(header + 8), count);
    assert.equal(data[header + 10], 7); // unsigned, precision minus one
    assert.equal(data.readUInt32BE(codestream), 0xff4fff51); // SOC, SIZ
    assert.equal(data.readUInt16BE(codestream + 40), count);
    for (let i = 0; i < count; i++) assert.equal(data[codestream + 42 + 3 * i], 7);
    assert.equal(data.indexOf('bpcc'), -1);
}

async function checkRules(pdf, channels, depth, alpha) {
    const report = await validatePdfA(pdf, { profile: '3b' });
    const status = id => report.rules.find(rule => rule.id === id)?.status;
    assert.deepEqual(['6.2.8.3-1', '6.2.8.3-5', 'PDF-JPX-ALPHA'].map(status), [channels, depth, alpha]);
    if (channels === 'fail' || depth === 'fail') assert.equal(report.status, 'invalid');
}

const rgba = 'straight RGBA JP2 alpha is supported with a calibrated page group';
const open = 'a genuine final tile part may declare Psot zero';
const rgb = 'jpx-applicability-direct.pdf';
for (const [name, prefix, direct, object] of [
    ['Flate-wrapped JP2 retains its original alpha mapping', 'FlateDecode', rgba, 17],
    ['a strict ASCIIHexDecode chain exposes the original JP2 data', 'ASCIIHexDecode', rgba, 17],
    ['Flate-wrapped JP2 retains evidence for an open final tile part', 'FlateDecode', open, 17],
    ['jpx-applicability-array.pdf', 'ASCIIHexDecode', rgb, 9],
]) {
    test(`JP2 byte identity after ${prefix} — ${name}`, async () => {
        const wrapped = image(name, object, prefix);
        const control = image(direct, object);
        assert.deepEqual(wrapped.data, control.data);
        checkEightBits(wrapped.data, direct === rgb ? 3 : 4);
        if (direct === open) {
            const sot = wrapped.data.indexOf(Buffer.of(0xff, 0x90));
            assert.ok(sot > 0);
            assert.equal(wrapped.data.readUInt32BE(sot + 6), 0); // Psot
        }
        for (const { pdf } of [control, wrapped]) {
            await checkRules(pdf, 'pass', 'pass', direct === rgb ? 'not-applicable' : 'pass');
        }
    });
}

const gray = 'gray plus alpha JP2 has one color and one opacity channel';
for (const [name, object, embedded] of [
    [gray, 17, true],
    ['jpx-applicability-soft-mask.pdf', 10, false],
]) {
    test(`JP2 colour count follows cdef, independent of mask usage — ${name}`, async () => {
        const { pdf, dict, data } = image(name, object);
        if (embedded) assert.match(dict, /\/SMaskInData 1\b/);
        else {
            assert.ok(pdf.includes('/SMask 10 0 R'));
            assert.match(dict, /\/ColorSpace \/DeviceGray\b/);
            assert.doesNotMatch(dict, /\/SMaskInData\b/);
            assert.deepEqual(data, image(gray, 17).data);
        }
        checkEightBits(data, 2);
        const cdef = data.indexOf('cdef') + 4;
        assert.ok(cdef > 4);
        // Entry count, then (channel, type, association) per T.800 I.5.3.6.
        assert.deepEqual(Array.from({ length: 7 }, (_, i) => data.readUInt16BE(cdef + i * 2)),
            [2, 0, 0, 1, 1, 1, 0]);
        await checkRules(pdf, 'pass', 'pass', embedded ? 'pass' : 'not-applicable');
        // Change just the opacity definition to a second colour, in place.
        data.writeUInt16BE(0, cdef + 10);
        data.writeUInt16BE(2, cdef + 12);
        await checkRules(pdf, 'fail', 'pass', embedded ? 'fail' : 'not-applicable');
    });
}

test('A 39-bit RGB image fails the depth rule through either outer filter', async () => {
    const { data } = image(rgb, 9);
    checkEightBits(data, 3);
    data[data.indexOf('ihdr') + 4 + 10] = 38;
    for (let i = 0; i < 3; i++) data[data.indexOf('jp2c') + 4 + 42 + 3 * i] = 38;
    for (const options of [{ data }, { data, compressed: true },
        { data: Buffer.from(data.toString('hex') + '>'), filter: '[/ASCIIHexDecode /JPXDecode]' }]) {
        const pdf = makePdfaJpxAlphaFixture(xml, { sample: 'rgb', mode: null, ...options });
        await checkRules(pdf, 'pass', 'fail', 'not-applicable');
    }
});
