import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import {
    makePdfaCjkReferenceCases, makePdfaEncodingBoundaryCases,
    makePdfaEncodingReferenceCases, makePdfaFontFixture,
} from './pdfa-font-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const system = '6.2.11.3.1-1';
const embedded = '6.2.11.3.3-1';
const reference = '6.2.11.3.3-3';
const na = 'not-applicable';
const fixture = options => makePdfaFontFixture(xml, { font: 'cid', conformance: 'U', ...options });
const collection = (ordering, supplement, registry = 'Adobe') =>
    `/CIDSystemInfo << /Registry (${registry}) /Ordering (${ordering}) /Supplement ${supplement} >>`;

async function check(bytes, expected, profile = '3u') {
    const report = await validatePdfA(bytes, { profile });
    const states = [system, embedded, reference].map(id => report.rules.find(rule => rule.id === id)?.status);
    assert.deepEqual(states, expected);
    return report;
}

test('Type 0 Encoding failures are separate from valid multibyte Unicode mappings', async t => {
    const cases = [...makePdfaEncodingReferenceCases(xml), ...makePdfaCjkReferenceCases(xml)];
    for (const [file, expected] of [
        ['encoding-cid-three-byte-inherited.pdf', ['pass', 'pass', 'fail']],
        ['cjk-japan1-named-four-byte.pdf', ['fail', 'fail', na]],
        ['cjk-inherited-named-encoding-vertical-override.pdf', ['pass', 'pass', 'pass']],
        ['cjk-local-encoding-without-named-parent.pdf', ['pass', 'pass', na]],
        ['cjk-japan1-named-mixed-width.pdf', ['pass', 'pass', na]],
        ['cjk-gb1-named.pdf', ['pass', 'pass', na]],
        ['cjk-cns1-named.pdf', ['pass', 'pass', na]],
        ['cjk-korea1-named.pdf', ['pass', 'pass', na]],
    ]) {
        await t.test(file, async () => {
            const report = await check(cases.find(c => c.file === file).bytes, expected);
            const failures = report.rules.filter(r => r.status === 'fail').map(r => r.id);
            assert.deepEqual(failures, [system, embedded, reference].filter((_, i) => expected[i] === 'fail'));
            assert.equal(report.status, failures.length ? 'invalid' : 'partial');
            for (const id of ['6.2.11.7.2-1', '6.2.11.7.2-2']) {
                assert.equal(report.rules.find(r => r.id === id)?.status, 'pass', id);
            }
        });
    }
});

test('Type 0 predefined collections use Table 119 supplements independently of rendering assets', async () => {
    for (const [name, ordering, supplement] of [
        ['UniGB-UTF16-H', 'GB1', 4], ['UniCNS-UTF16-V', 'CNS1', 4],
        ['UniJIS-UTF16-H', 'Japan1', 5], ['UniKS-UTF16-H', 'Korea1', 2],
    ]) {
        const cidEncoding = '/' + name;
        const bytes = level => fixture({ cidEncoding, cidSystemInfo: collection(ordering, level) });
        await check(bytes(supplement), ['pass', 'pass', na]);
        await check(bytes(supplement + 1), ['fail', 'pass', na]);
    }
    // H is predefined for these two CMaps, V is not.
    for (const cidEncoding of ['/90pv-RKSJ-V', '/KSCpc-EUC-V']) {
        await check(fixture({ cidEncoding }), ['fail', 'fail', na]);
    }
    for (const cidEncoding of ['/Identity-H', '/Identity-V']) {
        await check(fixture({ cidEncoding, cidSystemInfo: collection('Other', 99, 'Example') }), ['pass', 'pass', na]);
    }
});

test('Type 0 CIDSystemInfo compares the Encoding dictionary even with indirect values', async () => {
    const options = {
        cidEncoding: '16 0 R',
        cidEncodingCMap: 'begincmap\n/CMapName /PdfaEncoding def\n/CMapType 1 def\n'
            + collection('Japan1', 2) + ' def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n'
            + '1 begincidchar\n<0001> 1\nendcidchar\nendcmap',
        cidEncodingSystemInfo: '/CIDSystemInfo 17 0 R',
        unicodeExtraObjects: [[17, '<< /Registry 18 0 R /Ordering (Japan1) /Supplement 19 0 R >>'], [18, '(Adobe)'], [19, '2']],
        compressed: true,
    };
    for (const [cidSystemInfo, status] of [
        [collection('Japan1', 1), 'pass'], [collection('Japan1', 2), 'pass'],
        [collection('Japan1', 3), 'fail'], [collection('GB1', 2), 'fail'],
        [collection('Japan1', 2, 'Other'), 'fail'], [collection('Japan1', '99 0 R'), 'unknown'],
        ['/CIDSystemInfo 99 0 R', 'unknown'],
    ]) {
        await check(fixture({ ...options, cidSystemInfo }), [status, 'pass', na]);
    }
    const parent = makePdfaEncodingBoundaryCases(xml).find(c => c.file === 'encoding-cid-unresolved-parent.pdf');
    await check(parent.bytes, ['pass', 'unknown', 'unknown']);
    await check(fixture({ cidEncoding: '99 0 R' }), ['unknown', 'unknown', 'unknown']);
});

test('Type 0 checks include invisible text and invoked Forms across profiles', async () => {
    for (const conformance of ['A', 'B', 'U']) {
        const options = {
            cidEncoding: '17 0 R', unicodeExtraObjects: [[17, '/CustomEncoding']],
            conformance, mode: 3,
        };
        const profile = '3' + conformance.toLowerCase();
        const report = await check(fixture({ ...options, placement: 'form' }), ['fail', 'fail', na], profile);
        assert.match(report.rules.find(r => r.id === embedded).location, /\/Do.*\/Tj$/);
        await check(fixture({ ...options, placement: 'unusedForm' }), [na, na, na], profile);
    }
});

test('UseCMap accepts a predefined indirect name and preserves proven failures on unreadable maps', async () => {
    const derived = (entry, name) => fixture({
        cidEncoding: '16 0 R', cidEncodingDictionary: '/UseCMap 17 0 R',
        cidEncodingCMap: 'begincmap\n/CMapName /PdfaEncoding def\n/CMapType 1 def\n'
            + collection('Identity', 0) + ' def\n/' + name + ' usecmap\n'
            + '1 begincidchar\n<0001> 1\nendcidchar\nendcmap',
        unicodeExtraObjects: [[17, entry]],
    });
    await check(derived('/Identity-H', 'Identity-H'), ['pass', 'pass', 'pass']);
    await check(derived('/Identity-H', 'Identity-V'), ['pass', 'unknown', 'unknown']);
    await check(derived('/Unlisted', 'Unlisted'), ['pass', 'unknown', 'fail']);
    const body = 'broken';
    const parent = name => `<< /Type /CMap /CMapName /${name} /Length ${body.length} >>\nstream\n${body}\nendstream`;
    await check(derived(parent('Identity-H'), 'Identity-H'), ['pass', 'unknown', 'unknown']);
    await check(derived(parent('Unlisted'), 'Unlisted'), ['pass', 'unknown', 'fail']);
});
