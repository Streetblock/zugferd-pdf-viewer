import assert from 'node:assert/strict';
import { pdfAProfile } from '../src/pdfa-profiles.mjs';
import { checkStrictReport, makeStrictCases } from '../tests/pdfa-strict-cases.mjs';
import { comparePdfAReview } from './compare-pdfa-review.mjs';

const [veraPdf, ...rest] = process.argv.slice(2);
if (!veraPdf || rest.length) throw new Error('Usage: node tools/compare-pdfa-strict.mjs VERAPDF');
const inputs = await makeStrictCases();

const cases = [];
const counts = { pdfOnly: 0, profileOnly: 0, both: 0 };
for (const { input, item } of await comparePdfAReview(inputs, veraPdf, checkStrictReport)) {
    const { name, profile, sha256, failures } = input;
    assert.deepEqual(item.veraPdf, { compliant: true, failed: [] }, name);
    const { additional } = pdfAProfile(profile);
    const pdf = failures.filter(id => additional.includes(id)).length;
    const source = pdf === 0 ? 'profileOnly' : pdf === failures.length ? 'pdfOnly' : 'both';
    counts[source]++;
    cases.push({ name, profile, sha256, source, failures, status: item.viewer.status, veraPdf: item.veraPdf });
}
assert.deepEqual(counts, { pdfOnly: 119, profileOnly: 35, both: 3 });
console.log(JSON.stringify({ veraPdfVersion: '1.30.2', compared: cases.length, ...counts, cases }, null, 2));
