import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { makePdfaTrueTypeComparisonCases } from './pdfa-font-cases.mjs';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { checkFailureExpectations, comparePdfAFailures, expectedReferenceStatus } from '../tools/pdfa-reference-comparison.mjs';

const glyph = '6.2.11.4.1-2', encoding = '6.2.11.6-2', notdef = '6.2.11.8-1';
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
        const reference = { compliant: entry.compliant, failures: failures(entry.referenceFailures) };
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
