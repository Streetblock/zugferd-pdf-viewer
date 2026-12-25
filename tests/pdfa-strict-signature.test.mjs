import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaPermissionsGraphicsCases } from './pdfa-permissions-graphics-cases.mjs';
import { makePdfaSignatureRulesCases } from './pdfa-signature-rules-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const signatures = new Map(makePdfaSignatureRulesCases(xml).map(({ name, bytes }) => [name, bytes]));
const pdf = label => signatures.get('signature-rules-' + label + '.pdf');
const exact = pdf('exact-length');
const payload = bytes => Buffer.from(/\/Contents <([a-f0-9]+)>/.exec(bytes.toString('latin1'))[1], 'hex');

async function check(bytes, ...failures) {
    const report = await validatePdfA(bytes, { profile: '3u' });
    assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id).sort(), failures);
    assert.equal(report.status, failures.length ? 'invalid' : 'partial');
    return report.rules;
}

test('ByteRange needs pairs of integer objects, irrespective of numeric conversion', async () => {
    // Reconstruct the four values from the actual byte span, independently of the range parser.
    const start = exact.indexOf('/Contents <') + '/Contents '.length;
    const end = exact.indexOf('>', start) + 1;
    const range = `[0 ${start} ${end} ${exact.length - end}]`;
    assert.ok(exact.includes('/ByteRange ' + range));
    for (const label of ['odd-length', 'real-integer', 'fraction']) {
        const bytes = pdf(label);
        await check(bytes, '6.4.3-1');
        const original = bytes.toString('latin1').match(/\/ByteRange (\[[^\]]+\])/)[1];
        const repaired = Buffer.from(bytes);
        repaired.write(range.padEnd(original.length), bytes.indexOf(original), 'ascii');
        assert.deepEqual(repaired, exact);
    }
    await check(exact);
});

test('A literal string can encode identical signature bytes and still violate Table 252', async () => {
    const bytes = pdf('literal');
    const literal = /\/Contents \(((?:\\[0-7]{3})+)\)/.exec(bytes.toString('latin1'))[1];
    assert.deepEqual(Buffer.from(literal.slice(1).split('\\').map(x => parseInt(x, 8))), payload(exact));
    await check(bytes, 'PDF-SIGNATURE-HEX');
});

test('Nonzero padding, a second object, indefinite length and an empty signer invalidate the common DER prerequisite', async () => {
    const control = payload(exact);
    assert.equal(control.readUInt16BE(2) + 4, control.length);
    for (const label of ['nonzero-tail', 'extra-object']) {
        const bytes = pdf(label);
        const data = payload(bytes);
        assert.deepEqual(data.subarray(0, control.length), control);
        assert.deepEqual(data.subarray(control.length), label === 'extra-object' ? control : Buffer.of(0, 1));
        // Fill only the reserved tail with zeros, preserving all offsets.
        const repaired = Buffer.from(bytes);
        const offset = bytes.indexOf('/Contents <') + '/Contents <'.length;
        repaired.fill(0x30, offset + 2 * control.length, offset + 2 * data.length);
        await check(repaired);
    }
    const indefinite = payload(pdf('indefinite'));
    assert.deepEqual(indefinite, Buffer.concat([Buffer.of(0x30, 0x80), control.subarray(4), Buffer.alloc(2)]));
    assert.deepEqual(payload(pdf('malformed-signer')).subarray(-4), Buffer.of(0x31, 2, 0x30, 0));
    for (const label of ['nonzero-tail', 'extra-object', 'indefinite', 'malformed-signer']) {
        const rules = await check(pdf(label), '6.4.3-2', '6.4.3-3');
        for (const r of rules.filter(row => row.status === 'fail')) assert.match(r.evidence, /DER SignedData/);
    }
});

test('A one-byte signer identifier mismatch preserves both certificate bytes and signer count', async () => {
    for (const label of ['wrong-serial', 'wrong-issuer', 'wrong-key-id']) {
        const control = pdf(label === 'wrong-key-id' ? 'subject-key-id' : 'exact-length');
        const bytes = pdf(label);
        const data = payload(bytes), expected = payload(control);
        assert.equal(data.length, expected.length);
        // In these two controls the one X.509 object spans 399 bytes at offset 58.
        assert.equal(data.readUInt16BE(60) + 4, 399);
        assert.deepEqual(data.subarray(58, 457), expected.subarray(58, 457));
        assert.equal(data.filter((value, i) => value !== expected[i]).length, 1);
        const rules = await check(bytes, '6.4.3-2');
        assert.equal(rules.find(r => r.id === '6.4.3-3').status, 'pass');
        await check(control);
    }
});

test('An unreadable first reference cannot hide a prohibited DigestValue in the second', async () => {
    const { bytes } = makePdfaPermissionsGraphicsCases(xml).find(c => c.name === 'perms-bad-after-unreadable');
    const inspect = async input => (await validatePdfA(input, { profile: '3b' })).rules.find(r => r.id === '6.1.12-2');
    const result = await inspect(bytes);
    assert.equal(result.status, 'fail');
    assert.match(result.location, /Reference\[1\].*DigestValue/);
    const repaired = Buffer.from(bytes);
    repaired.write('/OtherValueX', bytes.indexOf('/DigestValue'), 'ascii');
    assert.equal((await inspect(repaired)).status, 'unknown');
});
