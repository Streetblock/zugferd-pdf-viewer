// A successful verdict alone cannot distinguish a passed check from zero
// objects. Compare the sum of successful and failed checks in --success XML.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applicabilityIds, makePdfaApplicabilityCases } from '../tests/pdfa-applicability-cases.mjs';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-pdfa-applicability.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const cases = makePdfaApplicabilityCases(xml);
// The two Encoding objects abort veraPDF validation. The recovered xref
// has no parser result. These are mandatory browser/Node regression cases.
const localOnly = cases.filter(c => c.referenceCounts === null).map(c => c.name).sort();
assert.deepEqual(localOnly, [
    'cmap-applicability-invalid-encoding.pdf', 'cmap-applicability-unresolved.pdf',
    'signature-applicability-recovered-xref.pdf',
]);
const reports = [];
let comparedCounts = 0;
for (const profile of ['3b', '3u']) {
    const inputs = cases.filter(c => c.profile === profile && !localOnly.includes(c.name));
    const report = await comparePdfASubset({ inputs, snapshot, veraPdf, profile, countChecks: true,
        includeRule: id => applicabilityIds.includes(id) });
    for (const [index, item] of report.cases.entries()) {
        const { name, applicability, referenceCounts } = inputs[index];
        assert.deepEqual(Object.keys(referenceCounts).sort(), Object.keys(applicability).sort(), name);
        assert.deepEqual(Object.keys(item.veraPdf.checks).sort(), [...applicabilityIds].sort(), name);
        for (const id of applicabilityIds) {
            const found = item.viewer.findings.filter(r => r.id === id);
            assert.equal(found.length, 1, name + ' ' + id);
            const [rule] = found;
            const count = item.veraPdf.checks[id];
            // Each fixture isolates one group. All other reference rules
            // must have explicit zero counts, including in rejected files.
            assert.equal(count, referenceCounts[id] ?? 0, name + ' ' + id);
            if (count > 0) assert.notEqual(rule.applicability, 'not-applicable', name + ' ' + id);
            if (Object.hasOwn(applicability, id)) {
                assert.equal(rule.applicability, applicability[id], name + ' ' + id);
            } else {
                assert.ok(['unknown', 'not-applicable'].includes(rule.applicability), name + ' ' + id);
            }
            comparedCounts++;
        }
    }
    reports.push(report);
}
const compared = reports.reduce((n, r) => n + r.cases.length, 0);
assert.equal(compared + localOnly.length, cases.length);
console.log(JSON.stringify({ compared, comparedCounts, localOnly, reports }, null, 2));
