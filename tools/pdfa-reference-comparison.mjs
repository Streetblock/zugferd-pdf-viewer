import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import main from '../tests/fixtures/pdfa-3u-reference.json' with { type: 'json' };
import noProgram from '../tests/fixtures/pdfa-no-program.json' with { type: 'json' };
import repertoire from '../tests/fixtures/pdfa-repertoire.json' with { type: 'json' };
import reservedFlags from '../tests/fixtures/pdfa-reserved-flags.json' with { type: 'json' };
import trueType from '../tests/fixtures/pdfa-truetype-reference.json' with { type: 'json' };

// Match the origin of the same exception in veraPDF 1.30.2. Two unrelated
// warnings in one report must not explain away a changed diagnostic.
export function hasTrueTypeEncodingError(stderr) {
    const lines = stderr.split(/\r?\n/);
    return lines.some((line, i) => line.startsWith('java.io.IOException: Error in reading /Encoding entry in font dictionary')
        && lines[i + 1]?.trimStart().startsWith('at org.verapdf.pd.font.truetype.TrueTypeFontProgram.createCIDToNameTable('));
}

// veraPDF 1.30.2 omits the descriptor checks and adds .notdef to its
// glyph list. Match only reviewed rows, including their hash and all rules.
const flagRules = new Set(['PDF-FONT-FLAGS', 'PDF-FONT-FLAGS-RESERVED', 'PDF-FONT-REPERTOIRE']);
const pinnedSuites = new Map([noProgram, reservedFlags, repertoire].map(suite => [suite.suite, suite]));
const reviewedRows = new Map();
// The Type 1 program still defines /PrivateGlyph after remapping code 65.
// The eight symbolic TrueType programs contain only .notdef, A and space.
for (const file of [
    'native-type1-custom-last-wins.pdf',
    ...['f0', 'f1', 'f2', 'page-zero', 'code-zero-maps-to-space', 'mac-roman', 'empty-outline',
        'ignores-pdf-encoding'].map(name => `glyph-symbolic-ttf-${name}.pdf`),
]) {
    reviewedRows.set(file, main.cases.find(entry => entry.file === file));
}
for (const name of ['default', 'mode3']) {
    const file = `more/${name}-notdefUnused.pdf`;
    reviewedRows.set(file, trueType.cases.find(entry => entry.file === file));
}
for (const key of ['win', 'mac', 'diffA', 'diffAbsent', 'diffEmpty', 'diffNoNum', 'diffIllegalNum', 'notdefUnused']) {
    const file = `more/nonsymFlag0-${key}.pdf`;
    const entry = trueType.cases.find(row => row.file === file);
    reviewedRows.set(file, entry);
    reviewedRows.set(`ttf-zero-flags-${key}.pdf`, entry);
}

function reviewedBrowserStatus(testCase, manifest) {
    if (manifest?.suite !== undefined) {
        const pinned = pinnedSuites.get(manifest.suite);
        assert.ok(pinned && isDeepStrictEqual(manifest, pinned) && manifest.cases.includes(testCase),
            'Expected the complete pinned comparison suite');
        return testCase.compliant && !testCase.expectedAdditionalFailures?.length ? 'partial' : 'invalid';
    }
    if (manifest?.profile !== trueType.profile || manifest.veraPdfVersion !== trueType.veraPdfVersion) return null;
    const pinned = reviewedRows.get(testCase.file);
    if (!pinned || !manifest.cases?.includes(testCase)
        || !isDeepStrictEqual({ ...testCase, file: pinned.file }, pinned)) return null;
    return 'invalid';
}

export function checkFailureExpectations(testCase, manifest) {
    const {
        file, compliant, referenceFailures, rules, expectedMissingFailures = [], expectedAdditionalFailures = [],
        expectedTrueTypeEncodingError = false,
    } = testCase;
    const status = reviewedBrowserStatus(testCase, manifest);
    assert.equal(typeof expectedTrueTypeEncodingError, 'boolean', `Expected a boolean TrueType diagnostic for ${file}`);
    assert.ok(Array.isArray(referenceFailures), `Expected reference failures for ${file}`);
    const pinned = new Set(referenceFailures);
    assert.equal(pinned.size, referenceFailures.length, `Duplicate reference failure for ${file}`);
    assert.equal(compliant, pinned.size === 0, `Inconsistent reference compliance for ${file}`);
    assert.ok(Array.isArray(expectedMissingFailures), `Expected missing failures must be an array for ${file}`);
    assert.equal(new Set(expectedMissingFailures).size, expectedMissingFailures.length,
        `Duplicate expected missing failure for ${file}`);
    for (const id of expectedMissingFailures) {
        assert.ok(pinned.has(id), `Expected missing failure ${id} is not a reference failure for ${file}`);
        assert.ok(['pass', 'unknown', 'not-applicable'].includes(rules?.[id]),
            `Pin the browser status of each expected missing failure: ${file} ${id}`);
    }
    assert.ok(compliant || expectedMissingFailures.length < pinned.size,
        `Cannot exempt every reference failure for ${file}`);
    assert.ok(Array.isArray(expectedAdditionalFailures), `Expected additional failures must be an array for ${file}`);
    assert.equal(new Set(expectedAdditionalFailures).size, expectedAdditionalFailures.length,
        `Duplicate expected additional failure for ${file}`);
    for (const id of expectedAdditionalFailures) {
        const reviewedRejection = status === 'invalid' && (id === '6.2.11.6-2' || flagRules.has(id));
        assert.ok((!compliant || reviewedRejection) && !pinned.has(id) && rules?.[id] === 'fail',
            `Unexpected viewer-only failure for ${file} ${id}`);
    }
}

export function expectedReferenceStatus(testCase, id) {
    // These ISO 32000-1 checks have no equivalent rule in veraPDF 1.30.2.
    if (flagRules.has(id)) return 'absent';
    if (testCase.expectedMissingFailures?.includes(id)) return 'fail';
    if (testCase.expectedAdditionalFailures?.includes(id)) return 'pass';
    const expected = testCase.rules[id];
    return expected === 'pass' || expected === 'fail' ? expected : null;
}

// Compare all rule failures, even those outside the selected per-rule assertions.
// A documented gap must disappear from the manifest as soon as the viewer closes it.
export function comparePdfAFailures(testCase, reference, report, manifest) {
    const errors = [];
    const status = reviewedBrowserStatus(testCase, manifest);
    const browserFailures = report.rules.filter(rule => rule.status === 'fail');
    const openFontRules = report.rules.filter(rule =>
        (flagRules.has(rule.id) || rule.id.startsWith('6.2.11.')) && rule.status === 'unknown');
    const browserIds = new Set(browserFailures.map(rule => rule.id));
    const referenceIds = new Set(reference.failures.map(rule => rule.id));
    const missingFailures = [...referenceIds].filter(id => !browserIds.has(id)).sort();
    const additionalFailures = [...browserIds].filter(id => !referenceIds.has(id)).sort();
    const expectedMissing = [...(testCase.expectedMissingFailures ?? [])].sort();
    const expectedAdditional = [...(testCase.expectedAdditionalFailures ?? [])].sort();

    // A changed parser diagnostic needs review even if the same rules fail.
    // It never exempts a failure or changes either validator's decision.
    if ((reference.trueTypeEncodingError ?? false) !== (testCase.expectedTrueTypeEncodingError ?? false)) {
        errors.push('Unexpected veraPDF TrueType encoding diagnostic');
    }
    if (reference.compliant !== testCase.compliant) errors.push('Unexpected veraPDF compliance result');
    if (!isDeepStrictEqual([...referenceIds].sort(), [...testCase.referenceFailures].sort())) {
        errors.push('Unexpected veraPDF failing rules');
    }
    if (new Set(report.rules.map(rule => rule.id)).size !== report.rules.length) {
        errors.push('Duplicate browser rule ID');
    }
    if (status && report.status !== status) {
        errors.push(`Expected browser status ${status}, got ${report.status}`);
    }
    if (reference.compliant && status !== 'invalid' && (report.status === 'invalid' || browserIds.size)) {
        errors.push('Browser rejected a veraPDF-compliant fixture');
    }
    if (!reference.compliant && (report.status !== 'invalid' || missingFailures.length === referenceIds.size)) {
        errors.push('Browser must reject this fixture for at least one veraPDF failure');
    }
    if (!isDeepStrictEqual(missingFailures, expectedMissing)) {
        errors.push(`Missing browser failures: expected [${expectedMissing}], got [${missingFailures}]`);
    }
    if (!isDeepStrictEqual(additionalFailures, expectedAdditional)) {
        errors.push(`Additional browser failures: expected [${expectedAdditional}], got [${additionalFailures}]`);
    }
    // The per-rule comparison also checks the reverse direction, including
    // a formerly open rule that is now resolved or missing from the report.
    for (const { id } of openFontRules) {
        if (testCase.rules?.[id] !== 'unknown') errors.push(`Unexpected open font rule: ${id}`);
    }
    return { browserFailures, openFontRules, missingFailures, additionalFailures, errors };
}

export function summarizeReferenceCases(cases) {
    function count(group) {
        const byRule = {};
        let withOpenFontRules = 0;
        for (const { browser } of group) {
            const ids = new Set(browser.openFontRules.map(rule => rule.id));
            if (ids.size) withOpenFontRules++;
            for (const id of ids) byRule[id] = (byRule[id] ?? 0) + 1;
        }
        return { cases: group.length, withOpenFontRules, byRule };
    }
    return {
        all: count(cases),
        referenceCompliant: count(cases.filter(row => row.reference.compliant)),
        browserPartial: count(cases.filter(row => row.browser.status === 'partial')),
        differentFailureLists: cases.filter(row => row.missingFailures.length || row.additionalFailures.length).length,
        differentDecisions: cases.filter(row => row.reference.compliant === (row.browser.status === 'invalid'))
            .map(row => row.file),
    };
}
