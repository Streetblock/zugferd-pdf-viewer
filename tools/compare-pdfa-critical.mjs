// Reproduce both sides of the review, including justified differences.
import assert from 'node:assert/strict';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { checkCriticalReport, makeCriticalCases } from '../tests/pdfa-critical-cases.mjs';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';

const [veraPdf, ...rest] = process.argv.slice(2);
if (!veraPdf || rest.length) throw new Error('Usage: node tools/compare-pdfa-critical.mjs VERAPDF');
const inputs = await makeCriticalCases();

async function writeSnapshot(snapshot) {
    const out = await open(snapshot, 'wx');
    const log = console.log;
    try {
        console.log = console.error;
        for (const input of inputs) {
            const report = await validatePdfA(input.bytes, { profile: input.profile });
            checkCriticalReport(input, report);
            await out.writeFile(JSON.stringify({ name: input.name, report }) + '\n');
        }
    } finally {
        console.log = log;
        await out.close();
    }
}

const dir = await mkdtemp(path.join(tmpdir(), 'viewer-pdfa-critical-'));
try {
    const snapshot = path.join(dir, 'node.jsonl');
    await writeSnapshot(snapshot);
    const cases = [];
    for (const profile of ['3b', '3u']) {
        const batch = inputs.filter(input => input.profile === profile);
        const ids = new Set(batch.flatMap(input => input.veraFails));
        const result = await comparePdfASubset({
            inputs: batch, snapshot, profile, veraPdf, includeRule: id => ids.has(id),
        });
        for (const [i, item] of result.cases.entries()) {
            const { name, expect, veraFails } = batch[i];
            assert.equal(item.name, name);
            // Compare the entire set of failures, including unrelated rules.
            assert.deepEqual(item.veraPdf.failed, veraFails, name);
            const differences = veraFails.filter(id => expect[id] !== 'fail');
            cases.push({ name, profile, sha256: item.sha256, status: item.viewer.status,
                viewer: expect, veraFails, differences });
        }
    }
    const invalid = cases.filter(item => item.status === 'invalid').length;
    const differences = cases.reduce((total, item) => total + item.differences.length, 0);
    assert.equal(cases.length, 34);
    assert.equal(invalid, 25);
    assert.equal(differences, 16);
    console.log(JSON.stringify({ veraPdfVersion: '1.30.2', compared: cases.length, invalid,
        partial: cases.length - invalid, differingRuleResults: differences, cases }, null, 2));
} finally {
    await rm(dir, { recursive: true, force: true });
}
