import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import {
    makePdfaFontFixture, makePdfaImplicitTrueTypeCases, makePdfaMissingProgramCases, makePdfaNotdefReferenceCases,
    makePdfaNativeFontCases, makePdfaOriginalGlyphCases, makePdfaRepertoireCases,
    makePdfaReservedFlagCases, makePdfaTrueTypeComparisonCases,
} from './pdfa-font-cases.mjs';
import { makeNamelessCidTrueType } from './pdfa-native-font-fixtures.mjs';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import {
    checkFailureExpectations, comparePdfAFailures, expectedReferenceStatus, hasTrueTypeEncodingError,
    summarizeReferenceCases,
} from '../tools/pdfa-reference-comparison.mjs';

const embedding = '6.2.11.4.1-1', glyph = '6.2.11.4.1-2', encoding = '6.2.11.6-2', notdef = '6.2.11.8-1';
const unicode = '6.2.11.7.2-1', unicodeValue = '6.2.11.7.2-2';
const unusedNotdef = ['default', 'nonsymFlag0', 'mode3'].map(name => `more/${name}-notdefUnused.pdf`);
const flags = 'PDF-FONT-FLAGS';
const reserved = 'PDF-FONT-FLAGS-RESERVED';
const repertoire = 'PDF-FONT-REPERTOIRE';
const zeroFlagControls = ['win', 'mac', 'diffA', 'diffAbsent', 'diffEmpty', 'diffNoNum', 'diffIllegalNum', 'notdefUnused'];
const fixture = { file: 'sample.pdf', compliant: false, referenceFailures: [encoding, glyph] };
const gap = { ...fixture, expectedMissingFailures: [glyph], rules: { [glyph]: 'unknown', [encoding]: 'fail' } };
const clean = { file: 'clean.pdf', compliant: true, referenceFailures: [] };
const failures = ids => ids.map(id => ({ id, status: 'fail' }));

function compare(testCase, ids, status = ids.length ? 'invalid' : 'partial', actual = testCase.referenceFailures) {
    checkFailureExpectations(testCase);
    const reference = { compliant: !actual.length, failures: failures(actual) };
    const report = { status, rules: [{ id: '6.1.2-1', status: 'pass' }, ...failures(ids)] };
    return comparePdfAFailures(testCase, reference, report);
}

test('all pinned PDF/A cases have valid failure expectations', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-3u-reference.json', import.meta.url), 'utf8'));
    for (const entry of manifest.cases) {
        checkFailureExpectations(entry, manifest);
        const flagged = /^ttf-(both|zero)-flags-/.test(entry.file);
        const unused = entry.file === 'ttf-zero-flags-notdefUnused.pdf';
        const mismatch = entry.file.startsWith('glyph-symbolic-ttf-') || [
            'native-type1-custom-last-wins.pdf', 'native-type1-private-name.pdf', 'native-type1c-private-name.pdf',
        ].includes(entry.file);
        assert.deepEqual(entry.expectedAdditionalFailures ?? [],
            [...(unused ? [encoding] : []), ...(flagged ? [flags] : []), ...(mismatch ? [repertoire] : [])], entry.file);
    }
});

// Inspect only the fixed layout of our synthetic probes. The last xref
// offsets can change when a different glyph or encoding name is inserted.
function probeBody(bytes) {
    const xref = bytes.lastIndexOf('\nxref\n');
    assert.ok(xref > bytes.lastIndexOf('\nendobj\n'));
    return bytes.toString('latin1', 0, xref);
}

function probeStream(body, number) {
    const offset = body.lastIndexOf(`\n${number} 0 obj\n`);
    assert.ok(offset >= 0, `Missing probe object ${number}`);
    const object = body.slice(offset);
    const header = /^\n\d+ 0 obj\n<< \/Length (\d+) [^\n]*\/Filter \/FlateDecode >>\nstream\n/.exec(object);
    assert.ok(header, `Missing probe stream ${number}`);
    const start = header[0].length;
    const compressed = Buffer.from(object.slice(start, start + Number(header[1])), 'latin1');
    return inflateSync(compressed, { maxOutputLength: 4096 });
}

function probeTable(font, name) {
    const directory = font.subarray(12, 12 + 16 * font.readUInt16BE(4));
    const record = directory.indexOf(name);
    assert.ok(record >= 0 && record % 16 === 0, name);
    const start = directory.readUInt32BE(record + 8);
    return font.subarray(start, start + directory.readUInt32BE(record + 12));
}

test('StandardEncoding isolates the veraPDF read error from embedding, glyph selection and Unicode', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url), 'utf8'));
    const byName = new Map(manifest.cases.map(entry => [entry.file, entry]));
    const main = JSON.parse(await readFile(new URL('fixtures/pdfa-3u-reference.json', import.meta.url), 'utf8'));
    const flagged = cases => cases.filter(entry => entry.expectedTrueTypeEncodingError);
    const reviewed = flagged(manifest.cases);
    assert.equal(reviewed.length, 12);
    assert.deepEqual(flagged(main.cases).map(entry => entry.sha256), [byName.get('more/nonsymFlag0-std.pdf').sha256]);

    const bodies = new Map();
    for (const { file, bytes } of makePdfaTrueTypeComparisonCases(xml)) {
        if (!/-(std|win)\.pdf$/.test(file)) continue;
        bodies.set(file, probeBody(bytes));
    }
    for (const entry of reviewed) {
        const { file, rules } = entry;
        const win = byName.get(file.replace(/-std\.pdf$/, '-win.pdf'));
        const body = bodies.get(file);
        assert.match(body, /\/Encoding \/StandardEncoding /, file);
        assert.match(body, /\/FontFile2 13 0 R/, file);
        assert.equal(body.replace('/Encoding /StandardEncoding', '/Encoding /WinAnsiEncoding'), bodies.get(win.file), file);
        const font = probeStream(body, 13);
        // Check maxp.numGlyphs in the original sfnt, independently of the worker.
        assert.equal(probeTable(font, 'maxp').readUInt16BE(4), 3, file);
        const text = probeStream(body, 8).toString('ascii');
        assert.match(text, /^BT \/F1 12 Tf (3 Tr )?20 100 Td \(A\) Tj ET$/, file);
        const mode3 = text.includes('3 Tr');
        const toUnicode = body.includes('/ToUnicode 15 0 R');
        assert.equal(mode3, file === 'more/mode3-std.pdf', file);
        assert.equal(toUnicode, file.startsWith('more/'), file);
        if (toUnicode) assert.match(probeStream(body, 15).toString('ascii'), /<41> <0041>/, file);
        assert.deepEqual(entry.expectedMissingFailures, mode3 ? [notdef] : [embedding, notdef], file);
        assert.deepEqual(entry.referenceFailures, [
            ...(mode3 ? [] : [embedding]), encoding, ...(toUnicode ? [] : [unicode]), notdef,
        ], file);
        assert.equal(rules[embedding], mode3 ? 'not-applicable' : 'pass', file);
        assert.equal(rules[glyph], mode3 ? 'not-applicable' : 'unknown', file);
        assert.equal(rules[notdef], 'unknown', file);
        assert.equal(rules[encoding], 'fail', file);
        assert.equal(rules[unicode], toUnicode ? 'pass' : 'fail', file);
        assert.deepEqual(win.referenceFailures, file === 'inputs/badGid-std.pdf' ? [glyph] : [], win.file);
    }
    // These two controls really lack a program or use the symbolic path.
    const missing = byName.get('more/noProgram-std.pdf');
    assert.equal(missing.rules[embedding], 'fail');
    assert.deepEqual(missing.referenceFailures, [embedding, encoding]);
    assert.deepEqual(byName.get('more/badFlags-std.pdf').referenceFailures, [glyph, '6.2.11.6-3', '6.2.11.6-4']);
});

test('only the matching veraPDF exception and its own stack frame identify the encoding read error', () => {
    const message = 'java.io.IOException: Error in reading /Encoding entry in font dictionary(object key = 13 0 obj)';
    const frame = '\tat org.verapdf.pd.font.truetype.TrueTypeFontProgram.createCIDToNameTable(TrueTypeFontProgram.java:273)';
    for (const newline of ['\n', '\r\n']) {
        assert.ok(hasTrueTypeEncodingError(['Warning', message, frame, ''].join(newline)));
        assert.ok(!hasTrueTypeEncodingError([message, 'java.io.IOException: unrelated', frame].join(newline)));
    }
    for (const log of ['', message, frame, frame + '\n' + message]) assert.ok(!hasTrueTypeEncodingError(log));
});

test('a changed veraPDF encoding diagnostic requires review without suppressing any failures', () => {
    const reference = { compliant: false, failures: failures([encoding, glyph]), trueTypeEncodingError: true };
    const report = { status: 'invalid', rules: failures([encoding]) };
    const pinned = { ...gap, expectedTrueTypeEncodingError: true };
    assert.deepEqual(comparePdfAFailures(pinned, reference, report).errors, []);
    assert.match(comparePdfAFailures(gap, reference, report).errors.join(' '), /TrueType encoding diagnostic/);
    assert.match(comparePdfAFailures(pinned, { ...reference, trueTypeEncodingError: false }, report).errors.join(' '),
        /TrueType encoding diagnostic/);
    assert.match(comparePdfAFailures({ ...fixture, expectedTrueTypeEncodingError: true }, reference, report)
        .errors.join(' '), /Missing browser failures/);
    assert.throws(() => checkFailureExpectations({ ...gap, expectedTrueTypeEncodingError: 'true' }), assert.AssertionError);
});

async function checkTrueTypeProbes(manifest, fixtures) {
    const pinned = new Map(manifest.cases.map(entry => [entry.file, entry]));
    const results = [];
    assert.equal(manifest.profile, '3u');
    assert.equal(manifest.veraPdfVersion, '1.30.2');
    assert.equal(pinned.size, manifest.cases.length);
    for (const { file, bytes } of fixtures) {
        const entry = pinned.get(file);
        assert.ok(entry, file);
        pinned.delete(file);
        checkFailureExpectations(entry, manifest);
        const report = await validatePdfA(bytes, { profile: manifest.profile });
        assert.equal(report.sourceSha256, entry.sha256, file);
        const reference = {
            compliant: entry.compliant, failures: failures(entry.referenceFailures),
            trueTypeEncodingError: entry.expectedTrueTypeEncodingError ?? false,
        };
        const comparison = comparePdfAFailures(entry, reference, report, manifest);
        assert.deepEqual(comparison.errors, [], file);
        results.push({
            file, reference, browser: { status: report.status, openFontRules: comparison.openFontRules },
            missingFailures: comparison.missingFailures, additionalFailures: comparison.additionalFailures,
        });
        for (const [id, status] of Object.entries(entry.rules)) {
            assert.equal(report.rules.find(rule => rule.id === id)?.status, status, file + ' ' + id);
        }
    }
    assert.equal(pinned.size, 0);
    return summarizeReferenceCases(results);
}

test('only the embedded program and its declared class determine the repertoire verdict', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-repertoire.json', import.meta.url)));
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const fixtures = makePdfaRepertoireCases(xml);
    const summary = await checkTrueTypeProbes(manifest, fixtures);
    assert.equal(manifest.suite, 'pdfa-repertoire');
    assert.equal(summary.referenceCompliant.cases, 34);
    assert.equal(summary.browserPartial.cases, 21);
    assert.deepEqual(summary.all.byRule, { [repertoire]: 10, [glyph]: 4, [notdef]: 4, '6.2.11.5-1': 4 });
    assert.equal(summary.differentFailureLists, 13);
    assert.deepEqual(summary.differentDecisions.sort(), [
        'cid-cns1-nonsymbolic.pdf', 'cid-gb1-nonsymbolic.pdf', 'cid-japan1-cidset.pdf',
        'cid-japan1-nonsymbolic.pdf', 'cid-japan1-supplement-1.pdf', 'cid-japan1-unused.pdf',
        'cid-korea1-nonsymbolic.pdf',
        'truetype-latin-symbolic.pdf', 'truetype-unused-alpha.pdf', 'type1-latin-symbolic.pdf',
        'type1-unused-omega.pdf', 'type1-unused-uni0041.pdf', 'type1c-unused-private.pdf',
    ]);
    const bodies = new Map(fixtures.map(({ file, bytes }) => [file, probeBody(bytes)]));
    for (const { file, status } of fixtures) {
        const row = manifest.cases.find(entry => entry.file === file);
        assert.equal(row.rules[repertoire], status, file);
        assert.equal(expectedReferenceStatus(row, repertoire), 'absent');
        assert.deepEqual(row.expectedAdditionalFailures ?? [], status === 'fail' ? [repertoire] : []);
    }
    for (const base of ['type1-latin', 'type1-unused-omega', 'type1c-unused-private']) {
        const normal = bodies.get(base + '.pdf');
        assert.equal(bodies.get(base + '-symbolic.pdf'), normal.replace('/Flags 32 ', '/Flags 4 '));
    }
    const latin = bodies.get('type1-latin.pdf'), omega = bodies.get('type1-unused-omega.pdf');
    assert.deepEqual(probeStream(latin, 8), probeStream(omega, 8));
    assert.deepEqual(probeStream(latin, 15), probeStream(omega, 15));
    assert.notDeepEqual(probeStream(latin, 13), probeStream(omega, 13));
    const probe = manifest.cases.find(row => row.file === 'type1-unused-omega.pdf');
    assert.throws(() => checkFailureExpectations(probe), /Unexpected viewer-only/);
    assert.throws(() => checkFailureExpectations(probe, { ...manifest, cases: [probe] }), /complete pinned/);
    const altered = structuredClone(manifest);
    altered.cases[0].sha256 = '0'.repeat(64);
    assert.throws(() => checkFailureExpectations(altered.cases[2], altered), /complete pinned/);
});

test('CID evidence comes from the descendant, the map and an original nameless outline', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const cases = makePdfaRepertoireCases(xml).filter(row => row.file.startsWith('cid-'));
    const bodies = new Map(cases.map(({ file, bytes }) => [file, probeBody(bytes)]));
    const program = probeStream(bodies.get('cid-japan1-symbolic.pdf'), 13);
    assert.equal(probeTable(program, 'post').readUInt32BE(), 0x30000);
    assert.equal(program.subarray(12, 12 + program.readUInt16BE(4) * 16).includes('cmap'), false);
    const loca = probeTable(program, 'loca');
    assert.ok(loca.readUInt16BE(2) < loca.readUInt16BE(4));
    assert.equal(loca.readUInt16BE(4), loca.readUInt16BE(6));
    for (const [ordering, cid] of [['Japan1', 1125], ['GB1', 940], ['CNS1', 595], ['Korea1', 3436]]) {
        const base = 'cid-' + ordering.toLowerCase();
        const symbolic = bodies.get(base + '-symbolic.pdf');
        assert.equal(bodies.get(base + '-nonsymbolic.pdf'), symbolic.replace('/Flags 4 ', '/Flags 32 '));
        for (const suffix of ['symbolic', 'nonsymbolic']) {
            const { bytes } = cases.find(row => row.file === base + '-' + suffix + '.pdf');
            const report = await validatePdfA(bytes, { profile: '3u' });
            const finding = report.rules.find(rule => rule.id === repertoire);
            assert.ok(finding.evidence.includes(`Adobe-${ordering}-0 CID ${cid} maps to embedded GID 1`));
            assert.match(finding.location, /DescendantFonts\[0\]\/FontDescriptor\/Flags$/);
        }
    }
    for (const body of bodies.values()) assert.deepEqual(probeStream(body, 13), program);
    const usedSpace = bodies.get('cid-japan1-unused.pdf');
    assert.match(probeStream(usedSpace, 8).toString(), /<0001> Tj/);
    assert.doesNotMatch(probeStream(usedSpace, 15).toString(), /<0465>/i);
    assert.equal(probeStream(usedSpace, 12).readUInt16BE(2 * 1125), 1);
    const included = probeStream(bodies.get('cid-japan1-cidset.pdf'), 17);
    assert.equal(included[1125 >> 3], 0x04);
    assert.equal(probeStream(bodies.get('cid-japan1-cidset-conflict.pdf'), 17).length, 1);
    const before = bodies.get('cid-japan1-supplement-0.pdf');
    assert.equal(bodies.get('cid-japan1-supplement-1.pdf'), before.replace('/Supplement 0', '/Supplement 1'));
});

test('A CID with inconsistent outline bounds cannot prove either symbol class', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const original = makePdfaRepertoireCases(xml).find(c => c.file === 'cid-japan1-symbolic.pdf');
    const program = probeStream(probeBody(original.bytes), 13);
    const damaged = Buffer.from(program);
    // The test font uses short loca offsets. Change only GID 1's xMax and rebuild checksums.
    assert.equal(probeTable(damaged, 'head').readInt16BE(50), 0);
    const offset = 2 * probeTable(damaged, 'loca').readUInt16BE(2) + 6;
    const glyf = probeTable(damaged, 'glyf');
    glyf.writeInt16BE(glyf.readInt16BE(offset) - 1, offset);
    for (const [cidFlags, expected] of [[4, 'pass'], [32, 'fail']]) {
        for (const font of [program, damaged]) {
            const bytes = makePdfaFontFixture(xml, {
                font: 'cid', conformance: 'U', compressed: true, cidFlags, cid: 1125,
                cidProgram: makeNamelessCidTrueType(font), mappedCidGlyphs: [[1125, 1]],
                cidSystemInfo: '/CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 0 >>',
                unicodeMappings: [['0465', '4E9C']],
            });
            if (font === program && cidFlags === 4) assert.deepEqual(bytes, original.bytes);
            const report = await validatePdfA(bytes, { profile: '3u' });
            assert.equal(report.rules.find(r => r.id === repertoire).status, font === damaged ? 'unknown' : expected);
        }
    }
});

test('the original nine additional rejections have independent font evidence', async () => {
    const main = JSON.parse(await readFile(new URL('fixtures/pdfa-3u-reference.json', import.meta.url)));
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const files = new Map([...makePdfaNativeFontCases(xml), ...makePdfaOriginalGlyphCases(xml)]
        .map(row => [row.file, row.bytes]));
    const rows = main.cases.filter(row => row.compliant && row.rules[repertoire] === 'fail');
    assert.equal(rows.length, 9);
    for (const row of rows) {
        const bytes = files.get(row.file);
        const report = await validatePdfA(bytes, { profile: '3u' });
        assert.equal(report.sourceSha256, row.sha256, row.file);
        const finding = report.rules.find(rule => rule.id === repertoire);
        assert.equal(finding.status, 'fail');
        assert.deepEqual(report.rules.filter(rule => rule.status === 'fail').map(rule => rule.id), [repertoire]);
        if (row.file === 'native-type1-custom-last-wins.pdf') {
            assert.match(finding.evidence, /Nonsymbolic.*PrivateGlyph/);
        } else {
            assert.match(finding.evidence, /Symbolic.*All 2 named glyphs/);
            const font = probeStream(probeBody(bytes), 13);
            const post = probeTable(font, 'post');
            assert.equal(probeTable(font, 'maxp').readUInt16BE(4), 3);
            assert.equal(post.readUInt32BE(), 0x20000);
            // Three original GIDs with Macintosh indices for .notdef, A, space.
            assert.deepEqual([32, 34, 36, 38].map(i => post.readUInt16BE(i)), [3, 0, 36, 3]);
        }
        const changed = { ...row, sha256: '0'.repeat(64) };
        assert.throws(() => checkFailureExpectations(changed, { ...main, cases: [changed] }), /Unexpected viewer-only/);
    }
});

test('every reserved position has an isolated PDF probe and an independent veraPDF result', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-reserved-flags.json', import.meta.url)));
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const cases = makePdfaReservedFlagCases(xml);
    assert.equal(manifest.suite, 'pdfa-reserved-flags');
    assert.equal(cases.length, 27);
    const summary = await checkTrueTypeProbes(manifest, cases);
    assert.deepEqual(summary.all.byRule, { [repertoire]: 1 });
    assert.equal(summary.referenceCompliant.cases, 26);
    assert.equal(summary.browserPartial.cases, 2);
    assert.equal(summary.differentFailureLists, 25);
    assert.equal(summary.differentDecisions.length, 24);
    const control = probeBody(cases.find(row => row.flags === 32).bytes);
    const individual = [];
    for (const { file, bytes, flags: value, positions } of cases) {
        const row = manifest.cases.find(entry => entry.file === file);
        assert.equal(probeBody(bytes), control.replace('/Flags 32 ', '/Flags ' + value + ' '), file);
        assert.equal(expectedReferenceStatus(row, reserved), 'absent');
        assert.deepEqual(row.referenceFailures, value >= 2 ** 31 ? ['6.1.13-1'] : [], file);
        assert.deepEqual(row.expectedAdditionalFailures ?? [],
            [...(value === 16 ? [flags] : []), ...(positions.length ? [reserved] : [])], file);
        assert.equal(row.rules[reserved], positions.length ? 'fail' : 'pass', file);
        assert.equal(row.rules[repertoire], value === 16 ? 'unknown' : undefined);
        if (file.startsWith('reserved-')) {
            const bit = Number(file.slice('reserved-'.length, -4));
            assert.equal(value, 32 + 2 ** (bit - 1));
            assert.deepEqual(positions, [bit]);
            individual.push(bit);
        }
    }
    assert.deepEqual(individual, [5, 8, 9, 10, 11, 12, 13, 14, 15, 16, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32]);
});

test('all extended TrueType probes retain their exact bytes, rule outcomes and rejection decisions', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url), 'utf8'));
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const fixtures = makePdfaTrueTypeComparisonCases(xml);
    assert.equal(fixtures.length, 246);
    const summary = await checkTrueTypeProbes(manifest, fixtures);
    assert.equal(summary.all.withOpenFontRules, 189);
    assert.equal(summary.all.byRule[repertoire], 116);
    assert.equal(summary.all.byRule['6.2.11.5-1'], 70);
    assert.deepEqual(summary.browserPartial, {
        cases: 54, withOpenFontRules: 31,
        byRule: { [notdef]: 17, [encoding]: 11, [glyph]: 7, [repertoire]: 24, '6.2.11.5-1': 7 },
    });
    assert.deepEqual(summary.referenceCompliant, {
        cases: 64, withOpenFontRules: 39,
        byRule: { [notdef]: 19, [encoding]: 13, [glyph]: 9, [repertoire]: 32, '6.2.11.5-1': 9 },
    });
    assert.equal(summary.differentFailureLists, 69);
    assert.deepEqual(summary.differentDecisions.sort(), [
        'more/default-notdefUnused.pdf', 'more/mode3-notdefUnused.pdf',
        ...zeroFlagControls.map(key => `more/nonsymFlag0-${key}.pdf`),
    ].sort());
});

test('flag conflicts and their main-suite aliases preserve the original font program and text', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url)));
    const main = JSON.parse(await readFile(new URL('fixtures/pdfa-3u-reference.json', import.meta.url)));
    const bodies = new Map(makePdfaTrueTypeComparisonCases(xml).map(({ file, bytes }) => [file, probeBody(bytes)]));
    const rows = manifest.cases.filter(row => row.rules[flags] === 'fail');
    assert.equal(rows.length, 38);
    assert.equal(main.cases.filter(row => row.rules[flags] === 'fail').length, 36);
    for (const entry of rows) {
        const [, variant, key] = /^more\/(badFlags|nonsymFlag0)-(.+)\.pdf$/.exec(entry.file);
        const both = variant === 'badFlags';
        const original = bodies.get(`more/default-${key}.pdf`);
        assert.equal(bodies.get(entry.file), original.replace('/Flags 32 ', both ? '/Flags 36 ' : '/Flags 0 '));
        assert.equal(entry.compliant, !both && zeroFlagControls.includes(key), entry.file);
        assert.equal(expectedReferenceStatus(entry, flags), 'absent');
        assert.ok(entry.expectedAdditionalFailures.includes(flags));
        if (key === 'notdef') continue;
        const file = `ttf-${both ? 'both' : 'zero'}-flags-${key}.pdf`;
        assert.deepEqual(main.cases.find(row => row.file === file), { ...entry, file });
    }
});

test('only code 65 is shown in the three unused .notdef probes, including the main-suite alias', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url)));
    const main = JSON.parse(await readFile(new URL('fixtures/pdfa-3u-reference.json', import.meta.url)));
    const files = new Map(makePdfaTrueTypeComparisonCases(xml).map(({ file, bytes }) => [file, bytes]));
    for (const file of unusedNotdef) {
        const row = manifest.cases.find(entry => entry.file === file);
        const body = probeBody(files.get(file));
        assert.match(body, /\/BaseEncoding \/WinAnsiEncoding \/Differences \[66 \/\.notdef\]/);
        assert.ok(body.includes('/FirstChar 65 /LastChar 65'), file);
        assert.equal(probeStream(body, 8).toString('ascii'),
            `BT /F1 12 Tf ${file.includes('mode3') ? '3 Tr ' : ''}20 100 Td (A) Tj ET`);
        assert.match(probeStream(body, 15).toString('ascii'), /<41> <0041>/);
        const selected = probeBody(files.get(file.replace('notdefUnused', 'notdef')));
        assert.equal(body.replace('66 /.notdef', '65 /.notdef'), selected, file);
        assert.equal(row.compliant, true);
        const zero = file.includes('nonsymFlag0');
        assert.deepEqual(row.expectedAdditionalFailures, zero ? [encoding, flags] : [encoding]);
        assert.equal(row.rules[encoding], 'fail');
        assert.equal(row.rules[notdef], 'pass');
        assert.equal(row.rules[unicode], 'pass');
        assert.equal(row.rules[unicodeValue], 'pass');
        if (zero) {
            const alias = 'ttf-zero-flags-notdefUnused.pdf';
            assert.deepEqual(main.cases.find(entry => entry.file === alias), { ...row, file: alias });
        }
    }
});

test('implicit TrueType names establish Unicode independently of the selected glyph', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-implicit-truetype.json', import.meta.url), 'utf8'));
    const cases = makePdfaImplicitTrueTypeCases(xml);
    assert.equal(cases.length, 12);
    await checkTrueTypeProbes(manifest, cases);

    const files = new Map(cases.map(({ file, bytes }) => [file, bytes]));
    const originals = new Map(makePdfaTrueTypeComparisonCases(xml).map(({ file, bytes }) => [file, bytes]));
    const original = files.get('missing-code.pdf');
    assert.deepEqual(original, originals.get('inputs/native-ttf-missing-code.pdf'));
    assert.deepEqual(files.get('no-program-A.pdf'), originals.get('inputs/native-ttf-no-embedded-program.pdf'));
    const body = probeBody(original);
    assert.match(body, /\/Subtype \/TrueType .*\/Encoding << \/Differences \[\] >> \/FirstChar 66 \/LastChar 66 /);
    assert.match(body, /\/Flags 32 .*\/FontFile2 13 0 R/);
    assert.doesNotMatch(body, /\/ToUnicode\b/);
    assert.equal(probeStream(body, 8).toString('ascii'), 'BT /F1 12 Tf 20 100 Td <42> Tj ET');
    // Both cmap records point to the same format 4 subtable. Its only
    // ranges are space, A and the sentinel. post lists .notdef, A, space.
    const font = probeStream(body, 13);
    const cmap = probeTable(font, 'cmap');
    assert.equal(cmap.subarray(0, 20).toString('hex'), '0000000200000003000000140003000100000014');
    const table = cmap.subarray(20);
    assert.equal(table.readUInt16BE(0), 4);
    assert.equal(table.readUInt16BE(6), 6);
    for (const offset of [14, 22]) {
        assert.deepEqual([0, 2, 4].map(i => table.readUInt16BE(offset + i)), [32, 65, 65535]);
    }
    const post = probeTable(font, 'post');
    assert.equal(post.readUInt32BE(0), 0x00020000);
    assert.deepEqual([32, 34, 36, 38].map(i => post.readUInt16BE(i)), [3, 0, 36, 3]);

    for (const [file, evidence] of [
        ['missing-code.pdf', /\/B \(U\+0042\)/],
        ['invisible.pdf', /\/B \(U\+0042\)/],
        ['other-code.pdf', /\/B \(U\+0042\)/],
        ['no-program.pdf', /\/B \(U\+0042\)/],
        ['no-program-A.pdf', /\/A \(U\+0041\)/],
        ['quoteright.pdf', /\/quoteright \(U\+2019\)/],
        ['explicit-A.pdf', /original font encoding/],
        ['forbidden.pdf', /explicit ToUnicode/],
        ['to-unicode.pdf', /explicit ToUnicode/],
    ]) {
        const report = await validatePdfA(files.get(file), { profile: '3u' });
        assert.match(report.rules.find(r => r.id === unicode).evidence, evidence, file);
    }
});

test('missing TrueType programs do not exempt Differences names, even for invisible text', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const originals = new Map(makePdfaTrueTypeComparisonCases(xml).map(({ file, bytes }) => [file, bytes]));
    const names = new Map([
        ['diffA', 'A'], ['diffApost', 'A.alt'], ['diffIllegal', 'PrivateGlyph'], ['diffPrivate', 'a1'],
        ['diffSequence', 'dalethatafpatahatafpatah'], ['diffUniA', 'uni0041'], ['diffListed', 'dalethatafpatah'],
    ]);
    const cases = makePdfaMissingProgramCases(xml);
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-no-program.json', import.meta.url), 'utf8'));
    assert.equal(manifest.suite, 'pdfa-no-program');
    const summary = await checkTrueTypeProbes(manifest, cases);
    assert.deepEqual(summary, {
        all: { cases: 14, withOpenFontRules: 14, byRule: { [notdef]: 14 } },
        referenceCompliant: { cases: 7, withOpenFontRules: 7, byRule: { [notdef]: 7 } },
        browserPartial: { cases: 2, withOpenFontRules: 2, byRule: { [notdef]: 2 } },
        differentFailureLists: 10,
        differentDecisions: ['mode3-diffApost.pdf', 'mode3-diffIllegal.pdf', 'mode3-diffPrivate.pdf',
            'mode3-diffSequence.pdf', 'mode3-diffUniA.pdf'],
    });
    const expectedFiles = [...names.keys()].flatMap(key => [`mode0-${key}.pdf`, `mode3-${key}.pdf`]);
    assert.deepEqual(cases.map(item => item.file).sort(), expectedFiles.sort());
    for (const { file, key, mode, bytes } of cases) {
        assert.equal(file, `mode${mode}-${key}.pdf`);
        const name = names.get(key);
        const listed = name === 'A' || name === 'dalethatafpatah';
        const entry = manifest.cases.find(item => item.file === file);
        assert.equal(entry.compliant, mode === 3);
        assert.deepEqual(entry.referenceFailures, mode === 3 ? [] : [embedding]);
        assert.deepEqual(entry.expectedAdditionalFailures ?? [], listed ? [] : [encoding]);
        assert.equal(entry.rules[notdef], 'unknown');
        const body = probeBody(bytes);
        assert.ok(body.includes(`/BaseEncoding /WinAnsiEncoding /Differences [65 /${name}]`), file);
        assert.match(body, /\/FontDescriptor \/FontName \/PdfaTest \/Flags 32 /, file);
        assert.doesNotMatch(body, /\/FontFile[23]?\b/, file);
        assert.ok(body.includes('/ToUnicode 15 0 R'), file);
        assert.match(probeStream(body, 15).toString('ascii'), /<41> <0041>/, file);
        const text = probeStream(body, 8).toString('ascii');
        assert.equal(text, `BT /F1 12 Tf ${mode === 3 ? '3 Tr ' : ''}20 100 Td (A) Tj ET`, file);
        if (key !== 'diffListed') {
            if (mode === 0) assert.deepEqual(bytes, originals.get(`more/noProgram-${key}.pdf`), file);
            const variant = mode === 3 ? 'mode3' : 'default';
            const embedded = probeBody(originals.get(`more/${variant}-${key}.pdf`));
            assert.ok(embedded.includes('/FontFile2 13 0 R'), file);
            // Removing the descriptor entry and its stream must reproduce
            // the entire unembedded probe up to the final xref offsets.
            const withoutProgram = embedded.replace(' /FontFile2 13 0 R', '')
                .replace(/\n13 0 obj\n[\s\S]*?\nendobj/, '');
            assert.equal(withoutProgram, body, file);
        }
        const report = await validatePdfA(bytes, { profile: '3u' });
        const rule = id => report.rules.find(item => item.id === id);
        assert.equal(rule(embedding).status, mode === 3 ? 'not-applicable' : 'fail', file);
        assert.equal(rule(glyph).status, 'not-applicable', file);
        assert.equal(rule(encoding).status, listed ? 'pass' : 'fail', file);
        if (!listed) assert.match(rule(encoding).evidence, /Adobe Glyph List/, file);
        assert.equal(rule(unicode).status, 'pass', file);
        assert.equal(rule(unicodeValue).status, 'pass', file);
        assert.equal(rule(notdef).status, 'unknown', file);
        const expected = [...(mode === 3 ? [] : [embedding]), ...(listed ? [] : [encoding])];
        assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id).sort(), expected, file);
        assert.equal(report.status, expected.length ? 'invalid' : 'partial', file);
    }
});

test('eight selected .notdef names have no Unicode destination until ToUnicode supplies one', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const original = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url), 'utf8'));
    const controls = JSON.parse(await readFile(new URL('fixtures/pdfa-notdef-reference.json', import.meta.url), 'utf8'));
    const fixtures = makePdfaNotdefReferenceCases(xml);
    assert.equal(fixtures.length, 18);
    const summary = await checkTrueTypeProbes(controls, fixtures);
    assert.equal(summary.differentFailureLists, 15);
    assert.deepEqual(summary.differentDecisions, []);

    const bodies = new Map([...makePdfaTrueTypeComparisonCases(xml), ...fixtures]
        .map(({ file, bytes }) => [file, probeBody(bytes)]));
    const reviewed = original.cases.filter(c => /^inputs\/\w+-notdef\.pdf$/.test(c.file));
    assert.equal(reviewed.length, 8);
    const byName = new Map(controls.cases.map(entry => [entry.file, entry]));
    for (const { file, rules, expectedMissingFailures, expectedAdditionalFailures } of reviewed) {
        const body = bodies.get(file);
        assert.match(body, /\/BaseEncoding \/WinAnsiEncoding \/Differences \[65 \/\.notdef\]/, file);
        assert.doesNotMatch(body, /\/ToUnicode\b/, file);
        assert.equal(body.replace('65 /.notdef', '65 /A'), bodies.get(file.replace('-notdef.', '-diffA.')), file);
        const text = probeStream(body, 8);
        assert.match(text.toString('ascii'), /\(A\) Tj/, file);
        const font = probeStream(body, 13);
        // The format 2 post table names glyph zero .notdef. Its short
        // loca interval is nonempty even in the program with a broken A.
        const post = probeTable(font, 'post');
        assert.equal(post.readUInt32BE(0), 0x00020000, file);
        assert.equal(post.readUInt16BE(34), 0, file);
        assert.equal(probeTable(font, 'head').readInt16BE(50), 0, file);
        const loca = probeTable(font, 'loca');
        assert.equal(loca.readUInt16BE(0), 0, file);
        assert.equal(loca.readUInt16BE(2) * 2, 24, file);
        assert.ok(probeTable(font, 'glyf').length >= 24, file);
        assert.equal(rules[notdef], 'fail', file);
        assert.equal(rules[unicode], 'fail', file);
        assert.equal(rules[unicodeValue], 'pass', file);
        assert.equal(rules[encoding], 'fail', file);
        const badGid = file === 'inputs/badGid-notdef.pdf';
        assert.deepEqual(expectedMissingFailures, badGid ? [glyph, unicodeValue] : [unicodeValue], file);
        const extraEncoding = file === 'inputs/macOnly-notdef.pdf' ? [] : [encoding];
        assert.deepEqual(expectedAdditionalFailures, [...extraEncoding, unicode], file);
        for (const hex of ['0041', '0000']) {
            const name = file.slice('inputs/'.length, -4) + '-' + hex + '.pdf';
            const mapped = bodies.get(name);
            assert.deepEqual(probeStream(mapped, 8), text, name);
            assert.deepEqual(probeStream(mapped, 13), font, name);
            assert.ok(mapped.includes('/Differences [65 /.notdef]'), name);
            assert.ok(mapped.includes('/ToUnicode 15 0 R'), name);
            assert.ok(probeStream(mapped, 15).toString('ascii').includes(`<41> <${hex}>`), name);
            const entry = byName.get(name);
            assert.deepEqual(entry.rules, {
                ...rules, [unicode]: 'pass', [unicodeValue]: hex === '0000' ? 'fail' : 'pass',
            }, name);
            assert.deepEqual(entry.expectedMissingFailures ?? [], badGid ? [glyph] : [], name);
            assert.deepEqual(entry.expectedAdditionalFailures ?? [], extraEncoding, name);
        }
    }

    // The genuine zero value is independently detectable on a normal A.
    const nul = 'default-A-0000.pdf';
    assert.equal(bodies.get(nul), bodies.get('default-notdef-0000.pdf').replace('65 /.notdef', '65 /A'));
    assert.deepEqual(byName.get(nul).referenceFailures, [unicodeValue]);
    // With the same broken A entry, veraPDF stops reporting a missing
    // glyph when another source code explicitly selects the same .notdef.
    const space = 'badGid-space-notdef.pdf';
    const font = probeStream(bodies.get(space), 13);
    assert.deepEqual(font, probeStream(bodies.get('badGid-notdef-0041.pdf'), 13));
    // The test font has one Microsoft Unicode subtable. Its first format 4
    // segment maps only U+0041, with idRangeOffset = 0 and idDelta = -62.
    const cmap = probeTable(font, 'cmap');
    assert.equal(cmap.readUInt16BE(2), 1);
    assert.equal(cmap.readUInt32BE(4), 0x00030001);
    const table = cmap.subarray(cmap.readUInt32BE(8));
    assert.equal(table.readUInt16BE(0), 4);
    assert.equal(table.readUInt16BE(6), 4);
    assert.equal(table.readUInt16BE(14), 65);
    assert.equal(table.readUInt16BE(20), 65);
    assert.equal(table.readUInt16BE(28), 0);
    assert.equal(65 + table.readInt16BE(24), probeTable(font, 'maxp').readUInt16BE(4));
    assert.ok(bodies.get(space).includes('/Differences [32 /.notdef]'));
    assert.match(probeStream(bodies.get(space), 8).toString('ascii'), /<20> Tj/);
    assert.deepEqual(byName.get(space).referenceFailures, [notdef]);
    assert.deepEqual(byName.get(space).expectedAdditionalFailures, [encoding]);
});

test('the full comparison ignores order and successful rules', () => {
    assert.deepEqual(compare(clean, []).errors, []);
    assert.deepEqual(compare(fixture, [glyph, encoding], 'invalid', [glyph, encoding]), {
        browserFailures: failures([glyph, encoding]), openFontRules: [], missingFailures: [], additionalFailures: [], errors: [],
    });
});

test('a documented difference pins the exact browser and veraPDF statuses independently', () => {
    for (const status of ['unknown', 'pass']) {
        const entry = { ...gap, rules: { [glyph]: status } };
        checkFailureExpectations(entry);
        assert.equal(expectedReferenceStatus(entry, glyph), 'fail');
        assert.equal(expectedReferenceStatus({ ...entry, expectedMissingFailures: [] }, glyph),
            status === 'pass' ? 'pass' : null);
    }
    for (const rules of [{}, { [glyph]: 'fail' }]) {
        assert.throws(() => checkFailureExpectations({ ...gap, rules }), /Pin the browser status/);
    }
});

test('the exact missing IDs are pinned per fixture, including when a gap closes', () => {
    const tolerated = compare(gap, [encoding]);
    assert.deepEqual(tolerated.errors, []);
    assert.deepEqual(tolerated.missingFailures, [glyph]);
    assert.deepEqual(tolerated.additionalFailures, []);
    for (const result of [compare(fixture, [encoding]), compare(gap, [glyph]), compare(gap, [encoding, glyph])]) {
        assert.match(result.errors.join(' '), /Missing browser failures/);
    }
});

test('an additional failure is an error even if the viewer already rejects the PDF', () => {
    const result = compare(gap, [encoding, notdef]);
    assert.deepEqual(result.missingFailures, [glyph]);
    assert.deepEqual(result.additionalFailures, [notdef]);
    assert.match(result.errors.join(' '), /Additional browser failures/);
    assert.match(compare(fixture, [glyph, encoding, encoding]).errors.join(' '), /Duplicate browser/);
});

test('an additional finding can only be pinned on an independently rejected probe', () => {
    const extra = { ...fixture, expectedAdditionalFailures: [notdef], rules: { [notdef]: 'fail' } };
    assert.equal(expectedReferenceStatus(extra, notdef), 'pass');
    assert.deepEqual(compare(extra, [glyph, encoding, notdef]).errors, []);
    assert.match(compare(extra, [glyph, encoding]).errors.join(' '), /Additional browser failures/);
    assert.match(compare(extra, [glyph, encoding, notdef, '6.1.2-2']).errors.join(' '), /Additional browser failures/);
    for (const overrides of [
        clean, { rules: {} }, { rules: { [notdef]: 'pass' } },
        { expectedAdditionalFailures: [encoding], rules: { [encoding]: 'fail' } },
        { expectedAdditionalFailures: [notdef, notdef] }, { expectedAdditionalFailures: null },
    ]) {
        assert.throws(() => checkFailureExpectations({ ...extra, ...overrides }), assert.AssertionError);
    }
});

test('unused .notdef exceptions require an exact pinned case, rule set, profile and reference version', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url)));
    const original = manifest.cases.find(entry => entry.file === unusedNotdef[0]);
    const reference = { compliant: true, failures: [] };
    const report = { status: 'invalid', rules: failures([encoding]) };
    assert.deepEqual(comparePdfAFailures(original, reference, report, manifest).errors, []);
    for (const [changes, context] of [
        [{ file: 'more/other-notdefUnused.pdf' }], [{ sha256: '0'.repeat(64) }],
        [{ rules: { ...original.rules, [notdef]: 'fail' }, expectedAdditionalFailures: [encoding, notdef] }],
        [{ rules: { ...original.rules, [notdef]: 'unknown' } }],
        [{}, { profile: '3b' }], [{}, { veraPdfVersion: '1.30.3' }],
    ]) {
        const entry = { ...original, ...changes };
        const altered = { ...manifest, ...context, cases: [entry] };
        assert.throws(() => checkFailureExpectations(entry, altered), /Unexpected viewer-only/);
        assert.match(comparePdfAFailures(entry, reference, report, altered).errors.join(' '), /Browser rejected/);
    }
    for (const rules of [[], failures([glyph]), failures([encoding, glyph])]) {
        const result = comparePdfAFailures(original, reference, { ...report, rules }, manifest);
        assert.match(result.errors.join(' '), /Additional browser failures/);
    }
    assert.match(comparePdfAFailures(original, reference, { ...report, status: 'partial' }, manifest)
        .errors.join(' '), /Expected browser status invalid/);
});

test('a flags-only rejection requires the exact probe, status, version and profile', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url)));
    const row = manifest.cases.find(entry => entry.file === 'more/nonsymFlag0-win.pdf');
    const reference = { compliant: true, failures: [] };
    const report = { status: 'invalid', rules: failures([flags]) };
    assert.deepEqual(comparePdfAFailures(row, reference, report, manifest).errors, []);
    for (const [changes, context] of [
        [{ file: 'more/default-win.pdf' }], [{ file: 'ttf-zero-flags-mac.pdf' }], [{ sha256: '0'.repeat(64) }],
        [{ rules: { ...row.rules, [notdef]: 'fail' }, expectedAdditionalFailures: [flags, notdef] }],
        [{}, { profile: '3a' }], [{}, { veraPdfVersion: '1.30.3' }],
    ]) {
        const entry = { ...row, ...changes };
        const altered = { ...manifest, ...context, cases: [entry] };
        assert.throws(() => checkFailureExpectations(entry, altered), /Unexpected viewer-only/);
        assert.match(comparePdfAFailures(entry, reference, report, altered).errors.join(' '), /Browser rejected/);
    }
    for (const rules of [[], failures([glyph]), failures([flags, glyph])]) {
        assert.match(comparePdfAFailures(row, reference, { ...report, rules }, manifest).errors.join(' '),
            /Additional browser failures/);
    }
    const unresolved = { ...report, rules: [{ id: flags, status: 'unknown' }] };
    assert.deepEqual(comparePdfAFailures(row, reference, unresolved, manifest).openFontRules, unresolved.rules);
});

test('only the complete reserved flags suite can pin its viewer-only rejections', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-reserved-flags.json', import.meta.url)));
    const entry = manifest.cases.find(row => row.file === 'reserved-5.pdf');
    const reference = { compliant: true, failures: [] };
    const report = { status: 'invalid', rules: failures([reserved]) };
    assert.deepEqual(comparePdfAFailures(entry, reference, report, manifest).errors, []);
    assert.throws(() => checkFailureExpectations(entry), /Unexpected viewer-only/);
    for (const change of [
        m => { m.suite = 'pdfa-no-program'; }, m => { m.profile = '3b'; }, m => { m.veraPdfVersion = '1.30.3'; },
        m => m.cases.pop(), m => { m.cases[0].sha256 = 'f'.repeat(64); },
        m => { m.cases[0].rules[reserved] = 'fail'; },
    ]) {
        const copy = structuredClone(manifest);
        change(copy);
        const probe = copy.cases.find(row => row.file === entry.file);
        assert.throws(() => checkFailureExpectations(probe, copy), /complete pinned/);
    }
    for (const rules of [[], failures([flags]), failures([reserved, flags])]) {
        assert.match(comparePdfAFailures(entry, reference, { ...report, rules }, manifest).errors.join(' '),
            /Additional browser failures/);
    }
    const open = { id: reserved, status: 'unknown' };
    const result = comparePdfAFailures(entry, reference, { ...report, rules: [open] }, manifest);
    assert.deepEqual(result.openFontRules, [open]);
    assert.ok(result.errors.includes('Unexpected open font rule: ' + reserved));
});

test('only the exact no-program suite can pin its five viewer-only rejections', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-no-program.json', import.meta.url), 'utf8'));
    const entry = manifest.cases.find(item => item.file === 'mode3-diffUniA.pdf');
    const reference = { compliant: true, failures: [] };
    const report = { status: 'invalid', rules: failures([encoding]) };
    assert.throws(() => checkFailureExpectations(entry), /Unexpected viewer-only/);
    assert.match(comparePdfAFailures(entry, reference, report).errors.join(' '), /Browser rejected/);
    for (const change of [
        m => { m.suite = 'other'; }, m => { m.profile = '3b'; }, m => { m.veraPdfVersion = '1.30.3'; },
        m => m.cases.pop(), m => m.cases.push(m.cases[0]), m => { m.cases[0].sha256 = 'a'.repeat(64); },
        m => { m.cases[0].file = 'other.pdf'; }, m => { m.cases[1].expectedAdditionalFailures = [encoding]; },
    ]) {
        const copy = structuredClone(manifest);
        change(copy);
        const probe = copy.cases.find(item => item.file === entry.file);
        assert.throws(() => checkFailureExpectations(probe, copy), /complete pinned/);
        assert.throws(() => comparePdfAFailures(probe, reference, report, copy), /complete pinned/);
    }
    assert.throws(() => checkFailureExpectations({ ...entry, file: 'copy.pdf' }, manifest), /complete pinned/);
    const errors = (browser, vera = reference) => comparePdfAFailures(entry, vera, browser, manifest).errors.join(' ');
    assert.equal(errors(report), '');
    assert.match(errors({ ...report, status: 'partial' }), /Expected browser status invalid/);
    assert.match(errors({ ...report, rules: [] }), /Additional browser failures/);
    assert.match(errors({ ...report, rules: failures([encoding, glyph]) }), /Additional browser failures/);
    assert.match(errors(report, { compliant: false, failures: failures([encoding]) }), /Unexpected veraPDF compliance/);
    const control = manifest.cases.find(item => item.file === 'mode3-diffListed.pdf');
    assert.match(comparePdfAFailures(control, reference, { status: 'valid', rules: [] }, manifest)
        .errors.join(' '), /Expected browser status partial/);
});

test('open font findings include unselected rules with evidence and exclude other statuses and clauses', () => {
    const open = { id: glyph, status: 'unknown', location: '/Page[1]', evidence: 'unreadable cmap' };
    const report = { status: 'partial', rules: [
        open, { id: '6.2.110.1-1', status: 'unknown' }, { id: '6.1.2-1', status: 'unknown' },
        { id: notdef, status: 'not-applicable' }, { id: encoding, status: 'pass' },
    ] };
    const reference = { compliant: true, failures: [] };
    const result = comparePdfAFailures({ ...clean, rules: { [encoding]: 'pass' } }, reference, report);
    assert.deepEqual(result.openFontRules, [open]);
    assert.deepEqual(result.errors, ['Unexpected open font rule: ' + glyph]);
    assert.deepEqual(comparePdfAFailures({ ...clean, rules: { [glyph]: 'unknown' } }, reference, report).errors, []);
});

test('a second outcome for the same browser rule must never hide behind the first one', () => {
    const reference = { compliant: false, failures: failures(fixture.referenceFailures) };
    const pass = { id: glyph, status: 'pass' };
    const failed = failures(fixture.referenceFailures);
    for (const rules of [[...failed, pass], [pass, ...failed]]) {
        const { errors } = comparePdfAFailures(fixture, reference, { status: 'invalid', rules });
        assert.match(errors.join(' '), /Duplicate browser rule ID/);
    }
});

test('unexpected rejection, absent rejection and rejection solely for another reason fail', () => {
    for (const result of [compare(clean, [notdef]), compare(clean, [], 'invalid')]) {
        assert.match(result.errors.join(' '), /Browser rejected/);
    }
    for (const result of [compare(gap, []), compare(gap, [encoding], 'partial'),
        compare(gap, [], 'invalid'), compare(gap, [notdef])]) {
        assert.match(result.errors.join(' '), /Browser must reject/);
    }
});

test('a change in veraPDF itself cannot silently update the baseline', () => {
    const changed = compare(fixture, [glyph], 'invalid', [glyph]);
    assert.deepEqual(changed.missingFailures, []);
    assert.match(changed.errors.join(' '), /Unexpected veraPDF failing rules/);
    assert.match(compare(fixture, [], 'partial', []).errors.join(' '), /Unexpected veraPDF compliance/);
});

test('exceptions must be unique, explicit, and leave at least one shared failure', () => {
    for (const expectedMissingFailures of [null, glyph, [glyph, glyph], [notdef], [glyph, encoding]]) {
        assert.throws(() => checkFailureExpectations({ ...fixture, expectedMissingFailures }), assert.AssertionError);
    }
    assert.throws(() => checkFailureExpectations({ ...fixture, referenceFailures: [glyph, glyph] }), /Duplicate/);
    assert.throws(() => checkFailureExpectations({ ...fixture, compliant: true }), /Inconsistent/);
});
