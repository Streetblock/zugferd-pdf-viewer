import assert from 'node:assert/strict';
import { assessPdfAFile as assessPartial, validatePdfA } from '../src/pdfa-validation.mjs';
import { PDF_A_RULESET } from '../src/pdfa-profiles.mjs';
import { makeHybridPdf, xmpFor } from './pdf-fixtures.mjs';

// Start from real findings, including the profile-specific Unicode rows.
// Only tests may simulate a future full engine on these synthetic bytes.
const samples = new Map();
for (const profile of ['3b', '3u', '3a']) {
    const xmp = xmpFor().replace('conformance="B"', 'conformance="' + profile[1].toUpperCase() + '"');
    const pdf = await validatePdfA(makeHybridPdf('<Invoice/>', { xmp }), { profile });
    assert.equal(pdf.status, 'partial');
    assert.ok(pdf.rules.every(r => r.status === 'pass' || r.status === 'not-applicable'));
    samples.set(profile, pdf);
}

export function completeFixture(profile, sourceSha256) {
    assert.ok(samples.has(profile));
    return { ...structuredClone(samples.get(profile)), sourceSha256, ruleset: PDF_A_RULESET,
        coverage: 'complete', status: 'valid' };
}

const simulated = new WeakSet();
export function simulateLocalReport(report) {
    simulated.add(report);
    return report;
}
export function isLocalPdfReport(report) {
    return simulated.has(report);
}
export { completePdfA, declaredPdfAProfile, nationalContext } from '../src/hybrid-validation.mjs';

// For the issuer test, replace only the engine's declared coverage. Retain
// the actual worker findings, metadata, PDF bytes and receipt implementation.
export { loadPdfRuntime, openPdfDocument, sha256 } from '../src/pdfa-validation.mjs';
export function assessPdfAFile(...args) {
    const report = assessPartial(...args);
    assert.ok(report.rules.every(r => ['pass', 'not-applicable'].includes(r.status)));
    return { ...report, status: 'valid', coverage: 'complete' };
}
