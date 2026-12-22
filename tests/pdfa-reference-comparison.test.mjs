import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
import { makePdfaTrueTypeComparisonCases } from './pdfa-font-cases.mjs';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import {
    checkFailureExpectations, comparePdfAFailures, expectedReferenceStatus, hasTrueTypeEncodingError,
} from '../tools/pdfa-reference-comparison.mjs';

const embedding = '6.2.11.4.1-1', glyph = '6.2.11.4.1-2', encoding = '6.2.11.6-2', notdef = '6.2.11.8-1';
const unicode = '6.2.11.7.2-1';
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
        checkFailureExpectations(entry);
        assert.deepEqual(entry.expectedAdditionalFailures ?? [], [], entry.file);
    }
});

test('StandardEncoding isolates the veraPDF read error from embedding, glyph selection and Unicode', async () => {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url), 'utf8'));
    const byName = new Map(manifest.cases.map(entry => [entry.file, entry]));
    const main = JSON.parse(await readFile(new URL('fixtures/pdfa-3u-reference.json', import.meta.url), 'utf8'));
    const flagged = cases => cases.filter(entry => entry.expectedTrueTypeEncodingError);
    const reviewed = flagged(manifest.cases);
    assert.equal(reviewed.length, 12);
    assert.deepEqual(flagged(main.cases).map(entry => entry.sha256), [byName.get('more/nonsymFlag0-std.pdf').sha256]);

    // These synthetic PDFs append one revision. The following xref offsets
    // shift by one byte because the two encoding names have different lengths.
    const bodies = new Map();
    for (const { file, bytes } of makePdfaTrueTypeComparisonCases(xml)) {
        if (!/-(std|win)\.pdf$/.test(file)) continue;
        const xref = bytes.lastIndexOf('\nxref\n');
        assert.ok(xref > bytes.lastIndexOf('\nendobj\n'), file);
        bodies.set(file, bytes.toString('latin1', 0, xref));
    }
    // The generator always uses direct lengths and Flate streams here.
    function probeStream(body, number) {
        const object = body.slice(body.lastIndexOf(`\n${number} 0 obj\n`));
        const header = /^\n\d+ 0 obj\n<< \/Length (\d+) [^\n]*\/Filter \/FlateDecode >>\nstream\n/.exec(object);
        assert.ok(header, `Missing probe stream ${number}`);
        const start = header[0].length;
        const compressed = Buffer.from(object.slice(start, start + Number(header[1])), 'latin1');
        return inflateSync(compressed, { maxOutputLength: 4096 });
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
        const directory = font.subarray(12, 12 + 16 * font.readUInt16BE(4));
        const maxp = directory.indexOf('maxp');
        assert.ok(maxp >= 0 && maxp % 16 === 0, file);
        assert.equal(font.readUInt16BE(directory.readUInt32BE(maxp + 8) + 4), 3, file);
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

test('all extended TrueType probes retain their exact bytes, rule outcomes and rejection decisions', async () => {
    const manifest = JSON.parse(await readFile(new URL('fixtures/pdfa-truetype-reference.json', import.meta.url), 'utf8'));
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const fixtures = makePdfaTrueTypeComparisonCases(xml);
    const pinned = new Map(manifest.cases.map(entry => [entry.file, entry]));
    assert.equal(manifest.profile, '3u');
    assert.equal(fixtures.length, 246);
    assert.equal(pinned.size, manifest.cases.length);
    for (const { file, bytes } of fixtures) {
        const entry = pinned.get(file);
        assert.ok(entry, file);
        pinned.delete(file);
        checkFailureExpectations(entry);
        const report = await validatePdfA(bytes, { profile: manifest.profile });
        assert.equal(report.sourceSha256, entry.sha256, file);
        const reference = {
            compliant: entry.compliant, failures: failures(entry.referenceFailures),
            trueTypeEncodingError: entry.expectedTrueTypeEncodingError ?? false,
        };
        assert.deepEqual(comparePdfAFailures(entry, reference, report).errors, [], file);
        for (const [id, status] of Object.entries(entry.rules)) {
            assert.equal(report.rules.find(rule => rule.id === id)?.status, status, file + ' ' + id);
        }
    }
    assert.equal(pinned.size, 0);
});

test('the full comparison ignores order and successful rules', () => {
    assert.deepEqual(compare(clean, []).errors, []);
    assert.deepEqual(compare(fixture, [glyph, encoding], 'invalid', [glyph, encoding]), {
        browserFailures: failures([glyph, encoding]), missingFailures: [], additionalFailures: [], errors: [],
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
