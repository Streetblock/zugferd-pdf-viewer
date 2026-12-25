import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assessPdfAFile, sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdf } from './pdf-fixtures.mjs';
import { jpxAlphaSampleBytes, makePdfaJpxAlphaFixture } from './pdfa-jpx-alpha-cases.mjs';
import { jpxIds, makePdfaJpxReferenceCases } from './pdfa-jpx-reference-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const cases = makePdfaJpxReferenceCases(xml);

test('Each JPEG 2000 rule has positive, negative, inconclusive and unused examples', () => {
    assert.equal(new Set(cases.map(item => item.name)).size, cases.length);
    for (const id of jpxIds) {
        assert.deepEqual(new Set(cases.map(item => item.expect[id])), new Set(['pass', 'fail', 'unknown', 'not-applicable']));
        assert.deepEqual(new Set(cases.map(item => item.reference[id])), new Set(['pass', 'fail', 'not-applicable']));
    }
});

test('JPEG 2000 findings use the original bytes and independent evidence for each rule', async t => {
    for (const { name, bytes, expect } of cases) {
        await t.test(name, async () => {
            const hash = await sha256(bytes);
            const report = await validatePdfA(bytes, { profile: '3b' });
            assert.equal(report.sourceSha256, hash);
            assert.equal(await sha256(bytes), hash);
            const rules = report.rules.filter(rule => jpxIds.includes(rule.id));
            assert.deepEqual(rules.map(rule => rule.id).sort(), jpxIds);
            for (const rule of rules) {
                assert.equal(rule.status, expect[rule.id], JSON.stringify(rule));
                if (['pass', 'fail'].includes(rule.status)) {
                    assert.equal(rule.applicability, 'applicable');
                    assert.ok(rule.location && rule.evidence);
                }
                if (rule.status === 'fail') assert.equal(report.status, 'invalid');
            }
            if (['jpx-rules-bad-first.pdf', 'jpx-rules-bad-last.pdf'].includes(name)) {
                const failures = rules.filter(rule => rule.status === 'fail');
                assert.equal(new Set(failures.map(rule => rule.location)).size, 2);
            }
        });
    }
});

test('JPEG 2000 findings require trusted, unique checks with a consistent scope', () => {
    const bytes = makePdf(xml);
    const parser = { recoveryMode: false, xrefSectionsComplete: true };
    const trailer = { hasEncrypt: false };
    for (const id of jpxIds) {
        const pass = { id, applicability: 'applicable', status: 'pass', location: '/Im', detail: 'JP2 header' };
        const read = (checks, overrides = {}) => assessPdfAFile(bytes, { inspection: {
            version: 1, parser, trailer, content: { checks }, ...overrides,
        } }).rules.find(rule => rule.id === id);
        assert.equal(read([pass]).status, 'pass');
        assert.equal(read([{ ...pass, status: 'fail' }]).status, 'fail');
        assert.equal(read([pass, { ...pass, status: 'fail' }]).status, 'fail');
        for (const checks of [[], [pass, pass], [pass, { ...pass, status: 'fail', detail: '' }], [{ ...pass, detail: '' }],
            [{ ...pass, location: '' }], [{ ...pass, applicability: 'unknown' }], [{ ...pass, applicability: 'not-applicable' }]]) {
            assert.equal(read(checks).status, 'unknown');
        }
        assert.equal(read([pass], { parser: { ...parser, recoveryMode: true } }).status, 'unknown');
        assert.equal(read([pass], { version: 2 }).status, 'unknown');
        assert.equal(read([pass], { trailer: { hasEncrypt: true } }).status, 'unknown');
    }
});

test('ASCIIHex decoding preserves distinct channel and precision violations', async () => {
    const mixed = jpxAlphaSampleBytes();
    mixed[mixed.indexOf('jp2c') + 4 + 42] = 8; // 9 bits in the first component only
    const redOnly = jpxAlphaSampleBytes();
    redOnly.writeUInt16BE(1, redOnly.indexOf('cdef') + 4 + 2 + 3 * 6 + 4);
    for (const [image, expected] of [[mixed, ['fail', 'fail', 'fail']], [redOnly, ['fail', 'pass', 'pass']]]) {
        for (const options of [{ data: image }, { data: image, compressed: true },
            { data: Buffer.from(image.toString('hex') + '>'), filter: '[/ASCIIHexDecode /JPXDecode]' }]) {
            const result = await validatePdfA(makePdfaJpxAlphaFixture(xml, options));
            const ids = ['PDF-JPX-ALPHA', 'PDF-JPX-CODESTREAM', '6.2.8.3-5'];
            assert.deepEqual(ids.map(id => result.rules.find(rule => rule.id === id).status), expected);
        }
    }
});

test('Only strict, bounded ASCIIHex data is shared across alpha, codestream and PDF/A checks', async t => {
    const hex = jpxAlphaSampleBytes().toString('hex');
    // A final half-byte is padded on the right, completing a one-byte free box.
    const odd = hex + '00000009667265650>';
    for (const [label, data, status, imageEntries = ''] of [
        ['plain', hex + '>', 'pass'],
        ['whitespace', hex.toUpperCase().split('').join('\0\t\n\f\r ') + '>\n ', 'pass', '/DecodeParms [null null]'],
        ['odd number of digits', odd, 'pass'],
        ['missing EOD', hex, 'unknown'],
        ['invalid digit', '!' + hex + '>', 'unknown'],
        ['trailing data', hex + '>0', 'unknown'],
        ['duplicate EOD', hex + '>>', 'unknown'],
        ['unresolved parameters', hex + '>', 'unknown', '/DecodeParms [99 0 R null]'],
        ['abbreviated parameters', hex + '>', 'unknown', '/DP [null null]'],
        ['unsupported parameters', hex + '>', 'unknown', '/DecodeParms [null << /Predictor 12 >>]'],
        ['raw byte limit', hex + '>' + ' '.repeat(4 * 1024 * 1024), 'unknown'],
    ]) {
        await t.test(label, async () => {
            const bytes = makePdfaJpxAlphaFixture(xml, { filter: '[/ASCIIHexDecode /JPXDecode]',
                data: Buffer.from(data, 'ascii'), imageEntries });
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const id of [...jpxIds, 'PDF-JPX-ALPHA', 'PDF-JPX-CODESTREAM']) {
                const rule = report.rules.find(r => r.id === id);
                assert.equal(rule?.status, status, JSON.stringify(rule));
            }
        });
    }
});
