import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inspectPdfAInventory } from '../src/pdfa-profiles.mjs';
import corpus from './fixtures/pdfa-critical.json' with { type: 'json' };
import { makePdfaColorApplicabilityCases } from './pdfa-color-applicability-cases.mjs';
import { makePdfaColorRulesCases } from './pdfa-color-rules-cases.mjs';
import { makePdfaFontCmapCases } from './pdfa-font-cmap-cases.mjs';
import { makePdfaJpxReferenceCases } from './pdfa-jpx-reference-cases.mjs';
import { makePdfaSignatureRulesCases } from './pdfa-signature-rules-cases.mjs';

// The original review selected distinct PDFs with no open or failed viewer
// checks despite a negative reference result. Keep membership independent of
// today's decisions and regenerate the bytes from the original fixtures.
export async function makeCriticalCases() {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const sources = [
        ...makePdfaSignatureRulesCases(xml), ...makePdfaColorApplicabilityCases(xml),
        ...makePdfaColorRulesCases(xml), ...makePdfaJpxReferenceCases(xml), ...makePdfaFontCmapCases(xml),
    ];
    const byName = new Map(sources.map(input => [input.name, input]));
    assert.equal(byName.size, sources.length);
    assert.equal(corpus.veraPdfVersion, '1.30.2');
    assert.equal(corpus.cases.length, 34);
    assert.equal(new Set(corpus.cases.map(item => item.sha256)).size, 34);
    return corpus.cases.map(entry => {
        const { name, profile, sha256, expect, veraFails } = entry;
        const input = byName.get(name);
        assert.ok(input, name);
        assert.equal(input.profile ?? '3b', profile, name);
        assert.equal(createHash('sha256').update(input.bytes).digest('hex'), sha256, name);
        assert.ok(veraFails.length, name);
        assert.deepEqual(Object.keys(expect).sort(), veraFails, name);
        return { ...entry, bytes: input.bytes };
    });
}

export function checkCriticalReport({ name, profile, sha256, expect }, report) {
    assert.equal(report.sourceSha256, sha256, name);
    assert.ok(inspectPdfAInventory(report, profile, sha256), name);
    const failed = Object.keys(expect).filter(id => expect[id] === 'fail').sort();
    assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id).sort(), failed, name);
    assert.equal(report.status, failed.length ? 'invalid' : 'partial', name);
    for (const [id, status] of Object.entries(expect)) {
        assert.equal(report.rules.find(r => r.id === id)?.status, status, name + ' ' + id);
    }
}
