import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import {
    makePdfaCjkBoundaryCases, makePdfaCjkReferenceCases, makePdfaCMapBoundaryCases,
    makePdfaCMapReferenceCases, makePdfaEncodingBoundaryCases,
    makePdfaEncodingReferenceCases, makePdfaFontCases,
    makePdfaFontFixture, makePdfaNativeFontCases, makePdfaOriginalGlyphCases,
    makePdfaTrueTypeBoundaryCases, makePdfaTrueTypeCases, makePdfaType1BoundsCases,
    makePdfaType1CompositionCases, makePdfaType1ConditionalOtherSubrCases, makePdfaType1OtherSubrProofCases,
    makePdfaType1OutlineCases, makePdfaUnicodeCases,
    makePdfaUnicodeRangeCases, makePdfaUnicodeValueCases, simpleUnicodeMap,
} from './pdfa-font-cases.mjs';
import { appendPdfRevision } from './pdf-fixtures.mjs';
import { makeNativeType1 } from './pdfa-native-font-fixtures.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

test('PDF/A font rules follow actual rendering and the original glyph mappings', async t => {
    for (const { name, bytes, expect } of makePdfaFontCases(xml)) {
        await t.test(name, async () => {
            const hash = await sha256(bytes);
            const report = await validatePdfA(bytes);
            assert.equal(await sha256(bytes), hash);
            assert.equal(report.sourceSha256, hash);
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.ok(finding, 'Missing font rule ' + id);
                assert.equal(finding.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.ok(finding.location, 'A violation needs a location');
            }
            const expectedFailure = Object.values(expect).includes('fail');
            assert.equal(report.status, expectedFailure ? 'invalid' : 'partial');
            if (!expectedFailure) assert.deepEqual(report.rules.filter(rule => rule.status === 'fail'), []);
        });
    }
});

const unicodeRule = '6.2.11.7.2-1';
const unicodeValuesRule = '6.2.11.7.2-2';
const repertoire = 'PDF-FONT-REPERTOIRE';

test('PDF/A-3u distinguishes missing mappings for used and unused codes', async t => {
    for (const { name, bytes, expect } of [...makePdfaUnicodeCases(xml), ...makePdfaUnicodeRangeCases(xml)]) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                assert.equal(report.rules.find(rule => rule.id === id)?.status, status, id);
            }
            const failure = expect[unicodeRule] === 'fail';
            assert.equal(report.status, failure ? 'invalid' : 'partial');
            if (failure) assert.match(report.rules.find(rule => rule.id === unicodeRule).location, /\/Contents\/Tj$/);
        });
    }
});

test('PDF/A evaluates invisible text for A and U but not for B', async () => {
    const bytes = makePdfaFontFixture(xml, { font: 'cid', conformance: 'A', mode: 3, unicodeMappings: null });
    for (const [profile, expected] of [['3a', 'fail'], ['3u', 'fail'], ['3b', 'not-applicable']]) {
        const report = await validatePdfA(bytes, { profile });
        assert.equal(report.rules.find(rule => rule.id === unicodeRule)?.status, expected, profile);
        assert.equal(report.rules.find(rule => rule.id === unicodeValuesRule)?.status,
            profile === '3b' ? 'not-applicable' : 'pass', profile);
        assert.equal(report.rules.find(rule => rule.id === '6.2.11.4.1-1')?.status, 'not-applicable');
    }
});

test('PDF/A rejects forbidden Unicode values in used codes and allows permitted values', async t => {
    for (const { name, bytes, expect } of makePdfaUnicodeValueCases(xml)) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                assert.equal(report.rules.find(rule => rule.id === id)?.status, status, id);
            }
            const failure = expect[unicodeValuesRule] === 'fail';
            assert.equal(report.status, failure ? 'invalid' : 'partial');
            if (failure) assert.match(report.rules.find(rule => rule.id === unicodeValuesRule).location, /\/Contents\/Tj$/);
        });
    }
});

test('Inherited CMaps and overlapping mappings are resolved in definition order', async t => {
    const cases = [...makePdfaCMapReferenceCases(xml), ...makePdfaCMapBoundaryCases(xml)];
    for (const { name, bytes, expect } of cases) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            const failure = Object.values(expect).includes('fail');
            assert.equal(report.status, failure ? 'invalid' : 'partial');
        });
    }

    const inheritedForbidden = cases.find(({ file }) => file === 'cmap-inherited-forbidden-target.pdf');
    const report = await validatePdfA(inheritedForbidden.bytes, { profile: '3b' });
    for (const id of [unicodeRule, unicodeValuesRule]) {
        assert.equal(report.rules.find(rule => rule.id === id)?.status, 'not-applicable', id);
    }
});

test('Incomplete or malformed CMaps leave Unicode mapping open', async () => {
    const pdf = makePdfaFontFixture(xml, { font: 'cid', conformance: 'U' });
    const prelude = 'begincmap\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
    for (const section of [
        '2 beginbfchar\n<0002> <0020>\nendbfchar',
        '1 beginbfchar\n<0002> <D800>\nendbfchar',
        '/Parent usecmap\n1 beginbfchar\n<0002> <0020>\nendbfchar',
        '1 beginbfrange\n<0001> <0002> [<0041>]\nendbfrange',
        '1 beginbfrange\n<0002> <0001> <0041>\nendbfrange',
        '1 beginbfrange\n<0001> <0002> <00FF>\nendbfrange',
        '1 beginbfrange\n<00FF> <0100> [<0041> <0042>]\nendbfrange',
    ]) {
        const map = prelude + section + '\nendcmap';
        const input = appendPdfRevision(pdf, [[15, `<< /Length ${map.length} >>\nstream\n${map}\nendstream`]]);
        const report = await validatePdfA(input, { profile: '3u' });
        assert.equal(report.rules.find(rule => rule.id === unicodeRule)?.status, 'unknown', section);
        assert.equal(report.rules.find(rule => rule.id === unicodeValuesRule)?.status, 'unknown', section);
    }
});

test('PDF/A resolves Unicode using simple and non-Identity composite font encodings', async t => {
    const cases = [...makePdfaEncodingReferenceCases(xml), ...makePdfaEncodingBoundaryCases(xml)];
    for (const { name, bytes, expect } of cases) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            if (Object.values(expect).includes('fail')) assert.equal(report.status, 'invalid');
        });
    }
});

test('PDF/A resolves named CMaps and the Adobe CJK character collections', async t => {
    const cases = [...makePdfaCjkReferenceCases(xml), ...makePdfaCjkBoundaryCases(xml)];
    for (const { name, bytes, expect } of cases) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            if (Object.values(expect).includes('fail')) assert.equal(report.status, 'invalid');
        });
    }
});

test('PDF/A distinguishes simple font Unicode, TrueType encoding and rendered glyphs', async t => {
    for (const { name, bytes, expect } of [...makePdfaNativeFontCases(xml), ...makePdfaTrueTypeCases(xml)]) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') {
                    assert.match(finding.location, id === repertoire ? /\/FontDescriptor\/Flags$/ : /\/Contents\/Tj$/);
                }
            }
            const expected = Object.keys(expect).filter(id => expect[id] === 'fail');
            if ('6.2.11.6-2' in expect) {
                const failures = report.rules.filter(rule => rule.status === 'fail').map(rule => rule.id);
                assert.deepEqual(failures.sort(), expected.sort(), name);
                assert.equal(report.status, expected.length ? 'invalid' : 'partial');
            } else if (expected.length) {
                assert.equal(report.status, 'invalid');
            }
        });
    }
});

test('TrueType flags, duplicate cmaps and original glyph index bounds', async t => {
    for (const { file, bytes, expect } of makePdfaTrueTypeBoundaryCases(xml)) {
        await t.test(file, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const rule = report.rules.find(item => item.id === id);
                assert.equal(rule?.status, status, JSON.stringify(rule));
                if (status === 'fail') {
                    assert.match(rule.location, id === 'PDF-FONT-FLAGS' ? /\/FontDescriptor\/Flags$/ : /\/Contents\/Tj$/);
                }
            }
            const expected = Object.keys(expect).filter(id => expect[id] === 'fail');
            assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id).sort(), expected.sort());
            assert.equal(report.status, expected.length ? 'invalid' : 'partial');
        });
    }
});

test('Symbolic and Nonsymbolic must be exclusive independently of glyph selection and text visibility', async () => {
    const id = 'PDF-FONT-FLAGS';
    for (const conformance of ['A', 'B', 'U']) {
        for (const mode of [0, 3]) {
            for (const [invalid, valid] of [[0, 32], [36, 4], [1, 33], [37, 5]]) {
                const inspect = simpleFlags => validatePdfA(makePdfaFontFixture(xml, {
                    font: 'simple', placement: 'form', simpleFlags, mode, conformance,
                    unicodeCMap: simpleUnicodeMap('<41> <0041>'),
                }), { profile: '3' + conformance.toLowerCase() });
                const bad = await inspect(invalid), good = await inspect(valid);
                const finding = bad.rules.find(rule => rule.id === id);
                assert.equal(finding.status, 'fail');
                assert.equal(finding.specification, 'ISO 32000-1:2008');
                assert.equal(finding.clause, '9.8.2, Tabelle 123');
                assert.ok(finding.evidence.includes('/Flags ' + invalid + ' '));
                assert.match(finding.location, /\/FontDescriptor\/Flags$/);
                assert.equal(bad.status, 'invalid');
                assert.equal(good.rules.find(rule => rule.id === id).status, 'pass');
                assert.equal(bad.rules.find(rule => rule.id === repertoire).status, 'unknown');
                assert.equal(good.rules.find(rule => rule.id === repertoire).status, valid & 4 ? 'fail' : 'pass');
                const other = report => report.rules.filter(rule => rule.id !== id && rule.id !== repertoire)
                    .map(rule => [rule.id, rule.status]);
                assert.deepEqual(other(bad), other(good));
            }
        }
    }
});

test('unused Type 1 glyphs determine the declared class across levels and rendering modes', async () => {
    const simpleProgram = { key: 'FontFile', ...makeNativeType1({ names: ['A', 'space', 'Omega'] }) };
    for (const conformance of ['A', 'B', 'U']) {
        for (const placement of ['form', 'unusedForm']) {
            for (const simpleFlags of [4, 32, 48]) {
                const bytes = makePdfaFontFixture(xml, {
                    font: 'simple', simpleSubtype: 'Type1', conformance, simpleProgram, simpleFlags,
                    mode: 3, placement, simpleEncoding: null, unicodeCMap: simpleUnicodeMap('<41> <0041>'),
                });
                const report = await validatePdfA(bytes, { profile: '3' + conformance.toLowerCase() });
                const finding = report.rules.find(rule => rule.id === repertoire);
                assert.equal(finding.status, simpleFlags === 4 ? 'pass' : 'fail');
                assert.equal(finding.specification, 'ISO 32000-1:2008');
                assert.match(finding.evidence, /\/Omega.*Annex D\.2/);
                assert.match(finding.location, /\/FontDescriptor\/Flags$/);
                assert.equal(report.rules.find(r => r.id === 'PDF-FONT-FLAGS-RESERVED').status,
                    simpleFlags === 48 ? 'fail' : 'pass');
            }
        }
    }
});

test('descriptors sharing one program keep independent classes and the strongest evidence', async () => {
    const base = makePdfaFontFixture(xml, { font: 'simple', compressed: true, simpleEncoding: '/WinAnsiEncoding' });
    const font = (flags, file) => '<< /Type /Font /Subtype /TrueType /BaseFont /PdfaTest '
        + `/FontDescriptor << /Type /FontDescriptor /Flags ${flags} /FontFile2 ${file} 0 R >> >>`;
    for (const [first, second, status] of [
        [font(32, 13), font(32, 13), 'pass'],
        [font(32, 13), font(32, 99), 'unknown'],
        [font(32, 99), font(4, 13), 'fail'],
        [font(4, 13), font(32, 99), 'fail'],
    ]) {
        const bytes = appendPdfRevision(base, new Map([[20, first], [21, second]]));
        const report = await validatePdfA(bytes);
        const finding = report.rules.find(rule => rule.id === repertoire);
        assert.equal(finding.status, status);
        if (status === 'fail') {
            assert.match(finding.evidence, /\/Flags 4 declares Symbolic.*All 2 named glyphs/);
            assert.equal(finding.location, `Objekt ${first === font(4, 13) ? 20 : 21} 0 R/FontDescriptor/Flags`);
        }
    }
});

test('the repertoire stays open for malformed, ambiguous and CID-based font programs', async () => {
    const type1 = makeNativeType1({ names: ['A', 'Omega'] });
    const lengthError = type1.lengths.replace(/\/Length2 \d+/, '/Length2 5');
    for (const options of [
        { font: 'cid' },
        { font: 'simple', simpleFlags: null },
        { font: 'simple', simpleSubtype: 'Type1', simpleProgram: { key: 'FontFile', ...type1, lengths: lengthError } },
        { font: 'simple', simpleSubtype: 'Type1', simpleProgram: {
            key: 'FontFile3', bytes: Buffer.of(1, 0, 4, 4), lengths: '/Subtype /Type1C',
        } },
    ]) {
        const report = await validatePdfA(makePdfaFontFixture(xml, options));
        assert.equal(report.rules.find(rule => rule.id === repertoire)?.status, 'unknown');
    }
});

test('unused descriptors are checked without implying that any glyph was used', async () => {
    for (const simpleSubtype of ['TrueType', 'Type1']) {
        const bytes = makePdfaFontFixture(xml, { font: 'simple', simpleSubtype, placement: 'unusedForm',
            simpleFlags: 36, simpleProgram: null });
        const report = await validatePdfA(bytes, { profile: '3b' });
        assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id), ['PDF-FONT-FLAGS']);
        assert.equal(report.rules.find(r => r.id === repertoire).status, 'not-applicable');
        assert.equal(report.rules.find(r => r.id === '6.2.11.8-1').status, 'not-applicable');
    }
});

test('reserved bits remain separate from the symbol pair, glyph use and the PDF/A integer limit', async () => {
    const reserved = 'PDF-FONT-FLAGS-RESERVED';
    for (const conformance of ['A', 'B', 'U']) {
        for (const [simpleFlags, expected, bits] of [
            [262178, [], []],
            [48, [reserved], [5]],
            [2147483824, ['6.1.13-1', reserved], [5, 8, 32]],
            [52, ['PDF-FONT-FLAGS', reserved], [5]],
        ]) {
            for (const placement of ['form', 'unusedForm']) {
                const bytes = makePdfaFontFixture(xml, { font: 'simple', simpleFlags, placement, conformance,
                    mode: 3, simpleEncoding: simpleFlags === 52 ? null : '/WinAnsiEncoding', simpleProgram: null,
                    unicodeCMap: simpleUnicodeMap('<41> <0041>') });
                const report = await validatePdfA(bytes, { profile: '3' + conformance.toLowerCase() });
                assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id), expected);
                const finding = report.rules.find(rule => rule.id === reserved);
                assert.equal(finding.status, bits.length ? 'fail' : 'pass');
                assert.equal(finding.specification, 'ISO 32000-1:2008');
                assert.equal(finding.clause, '9.8.2, Tabelle 123');
                assert.match(finding.location, /\/FontDescriptor\/Flags$/);
                if (bits.length) assert.ok(finding.evidence.endsWith(' ' + bits.join(', ') + '.'));
            }
        }
    }
});

test('Unknown TrueType flags stay distinct from zero or contradictory bits', async () => {
    for (const simpleFlags of [null, '99 0 R', '/Unknown', -1, 48.5, 0x100000030]) {
        const bytes = makePdfaFontFixture(xml, { font: 'simple', simpleFlags, simpleEncoding: '/StandardEncoding' });
        const report = await validatePdfA(bytes, { profile: '3b' });
        for (const id of ['PDF-FONT-FLAGS', 'PDF-FONT-FLAGS-RESERVED', '6.2.11.6-2', '6.2.11.6-3', '6.2.11.6-4']) {
            assert.equal(report.rules.find(r => r.id === id).status, 'unknown', id);
        }
    }
});

test('Symbolic TrueType checks apply to invisible text inside forms independently of embedding', async () => {
    for (const conformance of ['A', 'B', 'U']) {
        for (const [options, encoding, cmap] of [
            [{}, 'fail', 'fail'],
            [{ simpleEncoding: '99 0 R' }, 'unknown', 'fail'],
            [{ simpleProgram: null }, 'fail', 'not-applicable'],
            [{ simpleEncoding: null }, 'pass', 'fail'],
            [{ missingResource: true }, 'unknown', 'unknown'],
        ]) {
            const bytes = makePdfaFontFixture(xml, { font: 'simple', simpleFlags: 5, mode: 3,
                placement: 'form', conformance, ...options });
            const report = await validatePdfA(bytes, { profile: '3' + conformance.toLowerCase() });
            for (const [id, expected] of [['6.2.11.6-3', encoding], ['6.2.11.6-4', cmap],
                ['6.2.11.4.1-1', 'not-applicable'], ['6.2.11.4.1-2', 'not-applicable']]) {
                assert.equal(report.rules.find(r => r.id === id)?.status, expected, id);
            }
        }
    }
});

test('TrueType rejects unlisted .notdef names and checks actual use separately in all PDF/A-3 profiles', async () => {
    const encoding = '6.2.11.6-2', usage = '6.2.11.8-1';
    for (const conformance of ['A', 'B', 'U']) {
        for (const mode of [0, 3]) {
            for (const [differences, expected] of [
                ['66 /B', []],
                ['66 /.notdef', [encoding]],
                ['65 /.notdef 65 /A', [encoding]],
                ['65 /.notdef', [encoding, usage]],
            ]) {
                const bytes = makePdfaFontFixture(xml, { font: 'simple', conformance, mode,
                    simpleEncoding: `<< /BaseEncoding /WinAnsiEncoding /Differences [${differences}] >>`,
                    unicodeCMap: simpleUnicodeMap('<41> <0041>') });
                const { rules } = await validatePdfA(bytes, { profile: '3' + conformance.toLowerCase() });
                const label = `${conformance} mode ${mode} [${differences}]`;
                assert.deepEqual(rules.filter(rule => rule.status === 'fail').map(rule => rule.id), expected, label);
                for (const id of [encoding, usage]) {
                    const rule = rules.find(r => r.id === id);
                    assert.equal(rule.status, expected.includes(id) ? 'fail' : 'pass', label);
                    if (id === encoding && rule.status === 'fail') assert.match(rule.evidence, /Adobe Glyph List/, label);
                }
            }
        }
    }
});

test('TrueType separates .notdef, missing Unicode and explicit forbidden values', async () => {
    const simpleEncoding = '<< /BaseEncoding /WinAnsiEncoding /Differences [65 /.notdef] >>';
    const mapping = hex => simpleUnicodeMap('<41> <' + hex + '>');
    for (const mode of [0, 3]) {
        for (const [unicodeCMap, coverage, value] of [
            [null, 'fail', 'pass'], [mapping('0041'), 'pass', 'pass'],
            [mapping('0000'), 'pass', 'fail'], [mapping('FEFF'), 'pass', 'fail'],
            ['broken', 'unknown', 'unknown'],
        ]) {
            const bytes = makePdfaFontFixture(xml, { font: 'simple', simpleEncoding, mode, unicodeCMap });
            const { rules } = await validatePdfA(bytes, { profile: '3u' });
            const rule = id => rules.find(r => r.id === id);
            assert.equal(rule('6.2.11.8-1').status, 'fail');
            assert.equal(rule(unicodeRule).status, coverage);
            assert.equal(rule(unicodeValuesRule).status, value);
            if (!unicodeCMap) assert.match(rule(unicodeRule).evidence, /\.notdef/);
        }
    }
});

test('implicit TrueType completion never overrides an explicit, ambiguous or unreadable mapping', async () => {
    const implicit = '<< /Differences [] >>';
    for (const [simpleEncoding, options, expected] of [
        ['<< >>', {}, 'pass'],
        ['<< /Differences [66 /.notdef] >>', {}, 'fail'],
        ['<< /Differences [66 /PrivateGlyph] >>', {}, 'fail'],
        ['<< /Differences [65 /PrivateGlyph] >>', {}, 'fail'],
        ['<< /Differences [65 /dalethatafpatah] >>', {}, 'fail'],
        ['<< /Differences [65 /apple] >>', {}, 'fail'],
        ['<< /Differences [65 /Alpha] >>', {}, 'pass'],
        ['<< /Differences [65 /A 65 /B] >>', {}, 'fail'],
        ['<< /Differences [65] >>', {}, 'fail'],
        ['<< /Differences 99 0 R >>', {}, 'unknown'],
        ['<< /BaseEncoding 99 0 R >>', {}, 'unknown'],
        ['<< /BaseEncoding /StandardEncoding >>', {}, 'fail'],
        [implicit, { simpleFlags: 4 }, 'fail'],
        [implicit, { simpleFlags: null }, 'unknown'],
        [implicit, { simpleProgram: null, simpleCode: 128 }, 'fail'],
        [implicit, { simpleProgram: { key: 'FontFile2', bytes: Buffer.of(1), lengths: '/Length1 1' } }, 'unknown'],
        [implicit, { unicodeCMap: 'broken' }, 'unknown'],
        [null, { simpleProgram: null }, 'fail'],
    ]) {
        const bytes = makePdfaFontFixture(xml, { font: 'simple', simpleEncoding, simpleCode: 66, ...options });
        const report = await validatePdfA(bytes, { profile: '3u' });
        const finding = report.rules.find(r => r.id === unicodeRule);
        assert.equal(finding.status, expected, JSON.stringify({ simpleEncoding, options, finding }));
        if (expected !== 'pass') assert.doesNotMatch(finding.evidence, /implicit StandardEncoding/);
    }
});

test('TrueType rejects an unsupported Unicode source only when the evidence is conclusive', async () => {
    for (const mode of [0, 3]) {
        for (const [simpleEncoding, options, expected] of [
            ['/StandardEncoding', {}, 'fail'],
            ['/StandardEncoding', { unicodeCMap: simpleUnicodeMap('<41> <0041>') }, 'pass'],
            ['<< /BaseEncoding /StandardEncoding >>', {}, 'fail'],
            ['<< /BaseEncoding /StandardEncoding /Differences [65 /A] >>', {}, 'pass'],
            ['/StandardEncoding', { unicodeCMap: 'broken' }, 'unknown'],
            ['99 0 R', {}, 'unknown'],
            ['<< /BaseEncoding 99 0 R >>', {}, 'unknown'],
            ['<< /Differences [] >>', { simpleProgram: null }, 'pass'],
            ['<< /Differences [] >>', { simpleProgram: { key: 'FontFile2', bytes: Buffer.of(1), lengths: '/Length1 1' } }, 'unknown'],
            ['<< /Differences [65 /A] >>', { simpleProgram: null }, 'pass'],
            ['/WinAnsiEncoding', { simpleProgram: null }, 'pass'],
            ['/MacRomanEncoding', {}, 'pass'],
        ]) {
            const bytes = makePdfaFontFixture(xml, { font: 'simple', simpleEncoding, mode, ...options });
            const { rules } = await validatePdfA(bytes, { profile: '3u' });
            const rule = id => rules.find(r => r.id === id);
            assert.equal(rule(unicodeRule).status, expected, simpleEncoding);
            if (expected !== 'unknown') assert.equal(rule(unicodeValuesRule).status, 'pass');
            if (simpleEncoding === '/StandardEncoding') {
                assert.equal(rule('6.2.11.6-2').status, 'fail');
                assert.equal(rule('6.2.11.4.1-1').status, mode === 3 ? 'not-applicable' : 'pass');
                assert.equal(rule('6.2.11.8-1').status, 'unknown');
            }
        }
    }
});

test('PDF/A-3a and 3b check non-symbolic TrueType encoding independently of Unicode coverage', async () => {
    for (const conformance of ['A', 'B']) {
        const bytes = makePdfaFontFixture(xml, { font: 'simple', conformance, simpleEncoding: '<< /Differences [] >>' });
        const report = await validatePdfA(bytes, { profile: '3' + conformance.toLowerCase() });
        assert.equal(report.rules.find(rule => rule.id === '6.2.11.6-2')?.status, 'fail');
        assert.equal(report.rules.find(rule => rule.id === unicodeRule)?.status, conformance === 'B' ? 'not-applicable' : 'pass');
        assert.equal(report.status, 'invalid');
        const missing = makePdfaFontFixture(xml, {
            font: 'simple', conformance, simpleEncoding: '<< /Differences [] >>', simpleCode: 66,
        });
        const checkedB = await validatePdfA(missing, { profile: '3' + conformance.toLowerCase() });
        assert.equal(checkedB.rules.find(r => r.id === '6.2.11.4.1-2').status, 'fail');
        assert.equal(checkedB.rules.find(r => r.id === '6.2.11.6-2').status, 'fail');
        assert.equal(checkedB.rules.find(r => r.id === unicodeRule).status, conformance === 'B' ? 'not-applicable' : 'pass');
        const standard = makePdfaFontFixture(xml, { font: 'simple', conformance, simpleEncoding: '/StandardEncoding' });
        const checked = await validatePdfA(standard, { profile: '3' + conformance.toLowerCase() });
        assert.equal(checked.rules.find(r => r.id === '6.2.11.6-2').status, 'fail');
        assert.equal(checked.rules.find(r => r.id === unicodeRule).status, conformance === 'B' ? 'not-applicable' : 'fail');
        assert.equal(checked.rules.find(r => r.id === unicodeValuesRule).status, conformance === 'B' ? 'not-applicable' : 'pass');
    }
});

test('PDF/A checks original glyph selection in symbolic TrueType and encrypted Type 1 programs', async t => {
    for (const { name, bytes, expect } of makePdfaOriginalGlyphCases(xml)) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            if (Object.values(expect).includes('fail')) assert.equal(report.status, 'invalid');
        });
    }
});

test('PDF/A follows visible Type 1 contours and only the called static subroutines', async t => {
    for (const { name, bytes, expect } of makePdfaType1OutlineCases(xml)) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            if (Object.values(expect).includes('fail')) assert.equal(report.status, 'invalid');
        });
    }
});

test('PDF/A verifies Type 1 composition, Flex and recognized OtherSubrs results', async t => {
    for (const { name, bytes, expect } of makePdfaType1CompositionCases(xml)) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            if (Object.values(expect).includes('fail')) assert.equal(report.status, 'invalid');
        });
    }
});

test('PDF/A checks Type 1 curve extrema and provable OtherSubrs stack effects', async t => {
    for (const { name, bytes, expect } of [...makePdfaType1BoundsCases(xml), ...makePdfaType1OtherSubrProofCases(xml)]) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            if (Object.values(expect).includes('fail')) assert.equal(report.status, 'invalid');
        });
    }
});

test('PDF/A proves or leaves open Type 1 OtherSubrs control flow and return values', async t => {
    for (const { name, bytes, expect } of makePdfaType1ConditionalOtherSubrCases(xml)) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.match(finding.location, /\/Contents\/Tj$/);
            }
            if (Object.values(expect).includes('fail')) assert.equal(report.status, 'invalid');
        });
    }
});
