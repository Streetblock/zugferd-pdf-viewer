// Compare each JPEG 2000 rule with the successful and failed checks of the
// pinned veraPDF PDF/A-3b profile. Zero checks do not constitute a pass.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { jpxIds, makePdfaJpxReferenceCases } from '../tests/pdfa-jpx-reference-cases.mjs';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-jpx-rules.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const inputs = makePdfaJpxReferenceCases(xml);
assert.equal(new Set(inputs.map(input => input.name)).size, inputs.length, 'Unique JPEG 2000 fixtures');
const cases = [];
const differences = [];
let comparedRules = 0;
// --success includes every other PDF/A rule in the XML as well. Split the
// inputs so each individual report fits the comparison tool's output limit.
const batchSize = 35;
for (let start = 0; start < inputs.length; start += batchSize) {
    const batch = inputs.slice(start, start + batchSize);
    const report = await comparePdfASubset({ inputs: batch, snapshot, veraPdf, profile: '3b',
        countChecks: true, includeRule: id => jpxIds.includes(id) });
    for (const [index, item] of report.cases.entries()) {
        const { name, expect, reference, referenceCounts } = batch[index];
        assert.equal(item.name, name);
        assert.deepEqual(Object.keys(item.veraPdf.checks).sort(), jpxIds, name);
        for (const id of jpxIds) {
            const label = name + ' ' + id;
            const found = item.viewer.findings.filter(rule => rule.id === id);
            assert.equal(found.length, 1, label);
            const viewer = found[0].status;
            assert.equal(viewer, expect[id], label);
            const count = item.veraPdf.checks[id];
            if (referenceCounts) assert.equal(count, referenceCounts[id], label);
            const failed = item.veraPdf.failed.includes(id);
            if (failed) assert.ok(count > 0, label);
            const result = failed ? 'fail' : count > 0 ? 'pass' : 'not-applicable';
            assert.equal(result, reference[id], label);
            if (viewer !== result) differences.push({ name, id, viewer, veraPdf: result });
            comparedRules++;
        }
        cases.push(item);
    }
}
assert.equal(comparedRules, inputs.length * jpxIds.length);
console.log(JSON.stringify({ compared: cases.length, comparedRules, differingRules: differences.length,
    differingFiles: new Set(differences.map(entry => entry.name)).size,
    profile: '3b', veraPdfVersion: '1.30.2', differences, cases }, null, 2));
