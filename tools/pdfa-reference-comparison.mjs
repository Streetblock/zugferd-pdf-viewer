import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

export function checkFailureExpectations({ file, compliant, referenceFailures, rules, expectedMissingFailures = [] }) {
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
}

export function expectedReferenceStatus(testCase, id) {
    if (testCase.expectedMissingFailures?.includes(id)) return 'fail';
    const expected = testCase.rules[id];
    return expected === 'pass' || expected === 'fail' ? expected : null;
}

// Compare all rule failures, even those outside the selected per-rule assertions.
// A documented gap must disappear from the manifest as soon as the viewer closes it.
export function comparePdfAFailures(testCase, reference, report) {
    const errors = [];
    const browserFailures = report.rules.filter(rule => rule.status === 'fail');
    const browserIds = new Set(browserFailures.map(rule => rule.id));
    const referenceIds = new Set(reference.failures.map(rule => rule.id));
    const missingFailures = [...referenceIds].filter(id => !browserIds.has(id)).sort();
    const additionalFailures = [...browserIds].filter(id => !referenceIds.has(id)).sort();
    const expectedMissing = [...(testCase.expectedMissingFailures ?? [])].sort();

    if (reference.compliant !== testCase.compliant) errors.push('Unexpected veraPDF compliance result');
    if (!isDeepStrictEqual([...referenceIds].sort(), [...testCase.referenceFailures].sort())) {
        errors.push('Unexpected veraPDF failing rules');
    }
    if (browserIds.size !== browserFailures.length) errors.push('Duplicate browser failure ID');
    if (reference.compliant && (report.status === 'invalid' || browserIds.size)) {
        errors.push('Browser rejected a veraPDF-compliant fixture');
    }
    if (!reference.compliant && (report.status !== 'invalid' || missingFailures.length === referenceIds.size)) {
        errors.push('Browser must reject this fixture for at least one veraPDF failure');
    }
    if (!isDeepStrictEqual(missingFailures, expectedMissing)) {
        errors.push(`Missing browser failures: expected [${expectedMissing}], got [${missingFailures}]`);
    }
    if (additionalFailures.length) errors.push(`Additional browser failures: ${additionalFailures.join(', ')}`);
    return { browserFailures, missingFailures, additionalFailures, errors };
}
