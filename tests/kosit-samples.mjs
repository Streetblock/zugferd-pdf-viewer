import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bundleHash, defaultBundle } from '../tools/kosit-bundle.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';

const suiteName = 'xrechnung-3.0.2-testsuite-2026-08-31.zip';
const suiteHash = '7af6425617fffde28e2f479f332224350c270570c23a11e2d0d4ca8621a14257';

// Keep the original ZIPs outside git. Verify the pinned archive before
// opening it and never use ZIP entry names as local paths or CLI arguments.
export async function loadCurrentFiles(include) {
    const explicit = process.env.KOSIT_TESTSUITE_ZIP ?? process.env.KOSIT_BUNDLE_ZIP;
    let bytes;
    try {
        bytes = await readFile(explicit ?? defaultBundle);
    } catch (error) {
        if (error.code === 'ENOENT' && explicit === undefined) return null;
        throw error;
    }
    if (sha256(bytes) !== suiteHash) {
        const outer = await readPinnedZip(bytes, bundleHash, name => name === suiteName);
        bytes = outer.get(suiteName);
    }
    return readPinnedZip(bytes, suiteHash, include);
}

async function loadCiusSamples(include, syntax) {
    const samples = await loadCurrentFiles(include);
    if (!samples) return null;
    assert.equal(samples.size, 39, 'Expected 33 business and 6 technical ' + syntax + ' CIUS samples');
    return [...samples].map(([name, bytes]) => ({ name, bytes }));
}

// Explicit directory selection excludes the separate CVD and Extension scenarios.
export function loadKositSamples() {
    return loadCiusSamples(name => /^instances\/(standard|technical-cases\/cius)\/[^/]+_uncefact\.xml$/.test(name), 'CII');
}

// The pinned suite has UBL Invoice only. CreditNotes are independent project fixtures.
export function loadKositUblSamples() {
    return loadCiusSamples(name => /^instances\/(standard|technical-cases\/cius)\/[^/]+_ubl\.xml$/.test(name), 'UBL');
}
