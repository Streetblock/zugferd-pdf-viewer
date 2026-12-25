import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaCidLimitCases, makePdfaCidLimitExceptionCases } from './pdfa-cid-limit-cases.mjs';
import { cidEncodingMap, makePdfaFontFixture } from './pdfa-font-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const id = '6.1.13-10';
const cases = makePdfaCidLimitCases(xml);
const exceptions = makePdfaCidLimitExceptionCases(xml);

async function check(bytes, expected, profile = '3u') {
    const hash = await sha256(bytes);
    const report = await validatePdfA(bytes, { profile });
    assert.equal(report.sourceSha256, hash);
    assert.equal(await sha256(bytes), hash);
    const matches = report.rules.filter(rule => rule.id === id);
    assert.equal(matches.length, 1);
    const [rule] = matches;
    assert.equal(rule.status, expected, JSON.stringify(rule));
    assert.equal(rule.applicability, expected === 'not-applicable' ? expected : 'applicable');
    assert.ok(rule.evidence);
    if (expected === 'fail') {
        assert.equal(report.status, 'invalid');
        assert.match(rule.location, /\/Encoding(?:\/UseCMap)*$/);
        assert.match(rule.evidence, /65535/);
    }
    return rule;
}

test('CID limit in the original encoding is independent of glyph lookup', async t => {
    assert.equal(new Set([...cases, ...exceptions].map(c => c.name)).size, cases.length + exceptions.length);
    for (const { name, bytes, expect, profile } of [...cases, ...exceptions]) {
        await t.test(name, async () => {
            const rule = await check(bytes, expect[id], profile);
            if (name === 'cid-limit-grandparent-over.pdf') assert.match(rule.location, /\/UseCMap\/UseCMap$/);
            if (name === 'cid-limit-range-over.pdf') assert.match(rule.evidence, /65536/);
            if (name === 'cid-limit-range-overflow.pdf') assert.match(rule.evidence, /2147483649/);
            if (name === 'cid-limit-range-rectangle-wide.pdf') assert.match(rule.evidence, /65533.*65772/);
        });
    }
});

const fixture = (body, dictionary = '') => makePdfaFontFixture(xml, {
    font: 'cid', conformance: 'U', cidEncoding: '16 0 R', cidEncodingCMap: body, cidEncodingDictionary: dictionary,
});
const single = n => `1 begincidchar\n<0001> ${n}\nendcidchar`;
const local = block => cidEncodingMap(undefined, block);

test('CID bounds apply across PDF/A-3 profiles', async () => {
    for (const profile of ['3a', '3b', '3u']) {
        await check(fixture(local(single(65535))), 'pass', profile);
        await check(fixture(local(single(65536))), 'fail', profile);
    }
});

test('Unsupported operators, indeterminate bases and read limits cannot supply a pass', async () => {
    for (const suffix of ['end', '1 dict begin', '(1 begincidchar <0002> 65536 endcidchar) cvx exec', '0 '.repeat(20001)]) {
        await check(fixture(local(single(1) + '\n' + suffix)), 'unknown');
    }
    const child = block => cidEncodingMap('', block, { parentName: 'Wrong' });
    await check(fixture(child('1 begincidrange\n<0000> <0001> 65535\nendcidrange'), '/UseCMap /Identity-H'), 'unknown');
    await check(fixture(child(single(65536)), '/UseCMap /Identity-H'), 'fail');
    await check(fixture(local(single(1)), '/UseCMap 16 0 R'), 'unknown');
    await check(fixture(local(single(65536)), '/DecodeParms 99 0 R'), 'unknown');
    await check(fixture(local(single('16#1000G'))), 'unknown');
    await check(fixture(local(single('99999999999999999999999999999999'))), 'fail');
});
