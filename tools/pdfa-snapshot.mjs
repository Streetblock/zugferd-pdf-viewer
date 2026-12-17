// Optional refactoring baseline. Keep raw documents out of the snapshot.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { loadFerd252Samples, loadFerdSamples } from '../tests/ferd-samples.mjs';

const root = new URL('../', import.meta.url);
const samples = new URL('../Referenzen/FeRD/', root);

export async function* snapshotInputs() {
    const manifest = JSON.parse(await readFile(new URL('tests/fixtures/pdfa-3u-reference.json', root)));
    const fixtures = new URL('.test-artifacts/pdfa-3u-reference/', root);
    for (const { file, sha256 } of manifest.cases) {
        assert.match(file, /^[\w.-]+\.pdf$/);
        const bytes = await readFile(new URL(file, fixtures));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256, file);
        yield { name: 'reference/' + file, bytes, comparisonProfile: manifest.profile };
    }

    const source252 = process.env.FERD_SAMPLES_252_ZIP || new URL('Beispiele-ZUGFeRD-2.5.2-FNFE.zip', samples);
    const source260 = process.env.FERD_SAMPLES_ZIP || new URL('Beispiele-ZUGFeRD-2.6.0-2026-12-02.zip', samples);
    for (const { name, bytes, profile } of (await loadFerd252Samples(source252)).pdfs) {
        // Pinned originals: the four MINIMUM/BASIC-WL and four XRechnung PDFs declare 3b.
        const comparisonProfile = ['MINIMUM', 'BASIC-WL', 'XRECHNUNG'].includes(profile) ? '3b' : '3u';
        yield { name: '252/' + name, bytes, comparisonProfile };
    }
    for (const { name, bytes } of (await loadFerdSamples(source260)).pdfs) {
        yield { name: '260/' + name, bytes, comparisonProfile: '3u' };
    }
}
