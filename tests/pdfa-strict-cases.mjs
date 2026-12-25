import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { inspectPdfAInventory } from '../src/pdfa-profiles.mjs';
import corpus from './fixtures/pdfa-strict.json' with { type: 'json' };
import { makePdfaCidLimitCases, makePdfaCidLimitExceptionCases } from './pdfa-cid-limit-cases.mjs';
import { makePdfaCmapApplicabilityCases } from './pdfa-cmap-applicability-cases.mjs';
import { makePdfaColorApplicabilityCases } from './pdfa-color-applicability-cases.mjs';
import { makePdfaColorRulesCases } from './pdfa-color-rules-cases.mjs';
import {
    makePdfaMissingProgramCases, makePdfaNativeFontReferenceCases, makePdfaOriginalGlyphReferenceCases,
    makePdfaRepertoireCases, makePdfaReservedFlagCases, makePdfaTrueTypeBoundaryCases, makePdfaTrueTypeComparisonCases,
} from './pdfa-font-cases.mjs';
import { makePdfaFontCmapCases } from './pdfa-font-cmap-cases.mjs';
import { makePdfaFontDictionaryCases } from './pdfa-font-dictionary-cases.mjs';
import { makePdfaFontSubsetCases } from './pdfa-font-subset-cases.mjs';
import { makePdfaJpxReferenceCases } from './pdfa-jpx-reference-cases.mjs';
import { makePdfaPermissionsGraphicsCases } from './pdfa-permissions-graphics-cases.mjs';
import { makePdfaSignatureRulesCases, makePdfaSignatureExceptionCases } from './pdfa-signature-rules-cases.mjs';
import { makePdfaXObjectCases } from './pdfa-xobject-cases.mjs';

// Different suites can describe the same input under different names. The
// frozen review cohort is independent of the current generator expectations.
export async function makeStrictCases() {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const byHash = new Map();
    for (const generate of [
        makePdfaCidLimitCases, makePdfaCidLimitExceptionCases, makePdfaCmapApplicabilityCases,
        makePdfaColorApplicabilityCases, makePdfaColorRulesCases, makePdfaMissingProgramCases,
        makePdfaNativeFontReferenceCases, makePdfaOriginalGlyphReferenceCases, makePdfaRepertoireCases,
        makePdfaReservedFlagCases, makePdfaTrueTypeBoundaryCases, makePdfaTrueTypeComparisonCases,
        makePdfaFontCmapCases, makePdfaFontDictionaryCases, makePdfaFontSubsetCases,
        makePdfaJpxReferenceCases, makePdfaPermissionsGraphicsCases, makePdfaSignatureRulesCases,
        makePdfaSignatureExceptionCases, makePdfaXObjectCases,
    ]) {
        for (const { bytes } of generate(xml)) {
            byHash.set(createHash('sha256').update(bytes).digest('hex'), bytes);
        }
    }
    assert.equal(corpus.veraPdfVersion, '1.30.2');
    assert.equal(corpus.cases.length, 157);
    assert.equal(new Set(corpus.cases.map(item => item.sha256)).size, 157);
    assert.equal(new Set(corpus.cases.map(item => item.name)).size, 157);
    return corpus.cases.map(entry => {
        const bytes = byHash.get(entry.sha256);
        assert.ok(bytes, 'Missing original bytes for ' + entry.name);
        assert.ok(entry.failures.length, entry.name);
        const expect = Object.fromEntries(entry.failures.map(id => [id, 'fail']));
        return { ...entry, bytes, expect };
    });
}

export function checkStrictReport({ name, profile, sha256, failures }, report) {
    assert.ok(inspectPdfAInventory(report, profile, sha256), name);
    assert.equal(report.status, 'invalid', name);
    const failed = report.rules.filter(rule => rule.status === 'fail');
    assert.deepEqual(failed.map(rule => rule.id).sort(), failures, name);
    for (const rule of failed) {
        assert.ok(rule.location && rule.evidence, name + ' ' + rule.id);
    }
}
