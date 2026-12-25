import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaFontCmapCases } from './pdfa-font-cmap-cases.mjs';
import { makePdfaSignatureRulesCases, signatureRuleIds } from './pdfa-signature-rules-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const signatures = makePdfaSignatureRulesCases(xml);
const fonts = makePdfaFontCmapCases(xml);
const inspect = bytes => validatePdfA(bytes, { profile: '3u' });

// Independent oracle for the two single-revision fixtures. Count each byte
// without relying on the worker's range arithmetic or the fixture's verdict.
function coverage(bytes) {
    const text = bytes.toString('latin1');
    const match = /\/ByteRange (\[[0-9 ]+\] +)\/Contents (<[a-f0-9]+>)/.exec(text);
    assert.ok(match);
    const start = match.index + match[0].indexOf('<');
    const end = start + match[2].length;
    const pairs = match[1].trim().slice(1, -1).split(' ').map(Number);
    assert.equal(pairs.length % 2, 0);
    const counts = new Uint8Array(bytes.length);
    let previousEnd = 0;
    for (let i = 0; i < pairs.length; i += 2) {
        const [offset, length] = pairs.slice(i, i + 2);
        assert.ok(offset >= previousEnd && length > 0 && offset + length <= bytes.length);
        previousEnd = offset + length;
        for (let j = offset; j < previousEnd; j++) counts[j]++;
    }
    const expected = new Uint8Array(bytes.length).fill(1);
    expected.fill(0, start, end);
    assert.deepEqual(counts, expected);

    // Keep every object offset and /Contents unchanged for the controls.
    function withRanges(ranges) {
        const copy = Buffer.from(bytes);
        const replacement = '[' + ranges.join(' ') + ']';
        assert.ok(replacement.length < match[1].length);
        copy.write(replacement.padEnd(match[1].length), match.index + '/ByteRange '.length, 'ascii');
        return copy;
    }
    return { start, end, pairs, withRanges };
}

for (const variant of ['direct-dictionary', 'split']) {
    test('6.4.3-1 covers exactly the bytes outside /Contents, ' + variant, async () => {
        const { bytes } = signatures.find(c => c.name === 'signature-rules-' + variant + '.pdf');
        const { start, end, pairs, withRanges } = coverage(bytes);
        const direct = variant === 'direct-dictionary';
        assert.ok(bytes.includes(direct ? '/V << /Type /Sig' : '/V 12 0 R'));
        assert.equal(pairs.length, direct ? 4 : 6);
        const tail = bytes.length - end;
        const checks = [
            [bytes, 'pass'],
            [withRanges([0, start, end, 1, end + 1, tail - 1]), 'pass'],
            [withRanges([0, start, end, 1, end + 2, tail - 2]), 'fail'], // One byte missing.
            [withRanges([0, start, end, 2, end + 1, tail - 1]), 'fail'], // One byte counted twice.
            [withRanges([0, start - 1, end - 1, tail + 1]), 'fail'], // Same size, wrong gap.
        ];
        for (const [input, expected] of checks) {
            const report = await inspect(input);
            assert.deepEqual(signatureRuleIds.map(id => report.rules.find(r => r.id === id).status),
                [expected, 'pass', 'pass'], input.toString('latin1').match(/\/ByteRange \[[^\]]+\]/)[0]);
            if (expected === 'fail') assert.equal(report.status, 'invalid');
        }
    });
}

test('6.2.11.6-1 distinguishes invisible text from paint and clipping with the same TrueType program', async () => {
    const { bytes } = fonts.find(c => c.name === 'font-cmap-symbol-only-invisible.pdf');
    const offset = bytes.indexOf('3 Tr 20 100 Td (A) Tj');
    assert.ok(offset > 0 && bytes.includes('/Flags 32'));
    const status = async input => (await inspect(input)).rules.find(r => r.id === '6.2.11.6-1').status;
    assert.equal(await status(bytes), 'not-applicable');
    for (const mode of [0, 1, 2, 4, 5, 6, 7]) {
        const rendered = Buffer.from(bytes);
        rendered.write(String(mode), offset, 'ascii');
        assert.equal(await status(rendered), 'fail', mode + ' Tr');
    }
    assert.equal(await status(fonts.find(c => c.name === 'font-cmap-windows.pdf').bytes), 'pass');
});
