import assert from 'node:assert/strict';
import { checkCriticalReport, makeCriticalCases } from '../tests/pdfa-critical-cases.mjs';
import { comparePdfAReview } from './compare-pdfa-review.mjs';

const [veraPdf, ...rest] = process.argv.slice(2);
if (!veraPdf || rest.length) throw new Error('Usage: node tools/compare-pdfa-critical.mjs VERAPDF');
const inputs = await makeCriticalCases();

const cases = [];
for (const { input, item } of await comparePdfAReview(inputs, veraPdf, checkCriticalReport)) {
    const { name, profile, expect, veraFails } = input;
    // Compare the entire set of failures, including unrelated rules.
    assert.deepEqual(item.veraPdf.failed, veraFails, name);
    const differences = veraFails.filter(id => expect[id] !== 'fail');
    cases.push({ name, profile, sha256: item.sha256, status: item.viewer.status,
        viewer: expect, veraFails, differences });
}
const invalid = cases.filter(item => item.status === 'invalid').length;
const differences = cases.reduce((total, item) => total + item.differences.length, 0);
assert.equal(cases.length, 34);
assert.equal(invalid, 25);
assert.equal(differences, 16);
console.log(JSON.stringify({ veraPdfVersion: '1.30.2', compared: cases.length, invalid,
    partial: cases.length - invalid, differingRuleResults: differences, cases }, null, 2));
