// Developer-only PDF/A-3b comparison. Keep the upstream PDFs outside Git.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inspectPdfAInventory } from '../src/pdfa-profiles.mjs';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import corpus from '../tests/fixtures/pdfa-embedded-files.json' with { type: 'json' };
import { comparePdfARulePairs } from './compare-pdfa-subset.mjs';

const [directory, veraPdf, generated, ...rest] = process.argv.slice(2);
if (!directory || !veraPdf || (generated !== undefined && generated !== '--generated') || rest.length) {
    throw new Error('Usage: node tools/compare-embedded-files.mjs CORPUS_DIR VERAPDF [--generated]');
}
const { profile, veraPdfVersion } = corpus;
assert.equal(profile, '3b');
assert.equal(corpus.cases.length, 12);
assert.equal(corpus.cases.filter(c => c.rules['6.8-4'] === 'fail').length, 4);
assert.equal(corpus.cases.filter(c => c.rules['6.8-3'] === 'fail').length, 1);
const inputs = [];
for (const { file: name, sha256, rules } of corpus.cases) {
    const bytes = new Uint8Array(await readFile(path.join(directory, name)));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, name);
    // Both the name-tree entry and the indirect object are checked by veraPDF.
    const referenceCounts = Object.fromEntries(Object.keys(rules).map(id => [id, 2]));
    inputs.push({ name, bytes, expect: rules, reference: rules, referenceCounts, sha256 });
}
const localOnly = [];
if (generated) {
    const { makePdfaAssociatedFilesCases } = await import('../tests/pdfa-associated-files-cases.mjs');
    const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
    for (const { name, bytes, expect, vera } of makePdfaAssociatedFilesCases(xml)) {
        if (vera === undefined || vera === 'skip') {
            localOnly.push(name);
            continue;
        }
        assert.ok(['pass', 'fail', 'not-applicable'].includes(vera), name);
        inputs.push({ name, bytes, expect: { '6.8-4': expect['6.8-4'] }, reference: { '6.8-4': vera } });
    }
    assert.ok(inputs.length > corpus.cases.length, 'No generated association controls selected');
}
assert.equal(new Set(inputs.map(c => c.name)).size, inputs.length, 'Unique fixture names');

async function writeSnapshot(snapshot) {
    const out = await open(snapshot, 'wx');
    // Keep PDF.js diagnostics out of the JSON result on stdout.
    const log = console.log;
    try {
        console.log = console.error;
        for (const { name, bytes } of inputs) {
            const report = await validatePdfA(bytes, { profile });
            assert.ok(inspectPdfAInventory(report, profile, report.sourceSha256), name);
            await out.writeFile(JSON.stringify({ name, report }) + '\n');
        }
    } finally {
        console.log = log;
        await out.close();
    }
}

const dir = await mkdtemp(path.join(tmpdir(), 'viewer-pdfa-embedded-'));
try {
    const snapshot = path.join(dir, 'node.jsonl');
    await writeSnapshot(snapshot);
    const cases = [], differences = [];
    let comparedRules = 0;
    // Keep the relationship control separate. All other tests isolate the
    // association itself, including cases with unrelated rendering errors.
    for (const ids of [['6.8-3', '6.8-4'], ['6.8-4']]) {
        const batch = inputs.filter(c => Object.hasOwn(c.expect, '6.8-3') === ids.includes('6.8-3'));
        const result = await comparePdfARulePairs({ inputs: batch, snapshot, veraPdf, profile, ids });
        assert.equal(result.veraPdfVersion, veraPdfVersion);
        for (const [i, item] of result.cases.entries()) {
            const { name, sha256, expect } = batch[i];
            if (sha256) {
                const failed = ids.filter(id => expect[id] === 'fail');
                assert.equal(item.sha256, sha256, name);
                assert.deepEqual(item.veraPdf.failed, failed, name);
                assert.deepEqual(item.viewer.findings.filter(r => r.status === 'fail').map(r => r.id).sort(), failed, name);
                assert.equal(item.viewer.status, failed.length ? 'invalid' : 'partial', name);
            }
                // In the calibrated controls the AF traversal is the only
                // variable that can cause a reference failure.
                if (name.startsWith('af-mask-calibrated') || /^af-thumbnail(-alias)?\.pdf$/.test(name)) {
                    assert.deepEqual(item.veraPdf.failed, batch[i].reference['6.8-4'] === 'fail' ? ['6.8-4'] : [], name);
                    assert.deepEqual(item.viewer.findings.filter(r => r.status === 'fail'), [], name);
                }
            cases.push(item);
        }
        comparedRules += result.comparedRules;
        differences.push(...result.differences);
    }
    assert.equal(cases.length, inputs.length);
    console.log(JSON.stringify({ compared: cases.length, comparedRules, originals: corpus.cases.length,
        generated: cases.length - corpus.cases.length, profile, veraPdfVersion, localOnly, differences, cases }, null, 2));
} finally {
    await rm(dir, { recursive: true, force: true });
}
