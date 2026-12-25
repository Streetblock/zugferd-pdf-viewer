// Reproduce both sides of the review, including justified differences.
import assert from 'node:assert/strict';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';

async function writeSnapshot(snapshot, inputs, checkReport) {
    const out = await open(snapshot, 'wx');
    const log = console.log;
    try {
        console.log = console.error;
        for (const input of inputs) {
            const report = await validatePdfA(input.bytes, { profile: input.profile });
            checkReport(input, report);
            await out.writeFile(JSON.stringify({ name: input.name, report }) + '\n');
        }
    } finally {
        console.log = log;
        await out.close();
    }
}

// Check the complete local result before comparing the same bytes under
// their original reference profile. Inputs from different profiles may mix.
export async function comparePdfAReview(inputs, veraPdf, checkReport) {
    const dir = await mkdtemp(path.join(tmpdir(), 'viewer-pdfa-review-'));
    try {
        const snapshot = path.join(dir, 'node.jsonl');
        await writeSnapshot(snapshot, inputs, checkReport);
        const cases = [];
        for (const profile of ['3b', '3u']) {
            const batch = inputs.filter(input => input.profile === profile);
            if (!batch.length) continue;
            const ids = new Set(batch.flatMap(input => Object.keys(input.expect)));
            const result = await comparePdfASubset({
                inputs: batch, snapshot, profile, veraPdf, includeRule: id => ids.has(id),
            });
            for (const [i, item] of result.cases.entries()) {
                const input = batch[i];
                assert.equal(item.name, input.name);
                assert.equal(item.sha256, input.sha256);
                cases.push({ input, item });
            }
        }
        assert.equal(cases.length, inputs.length);
        return cases;
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}
