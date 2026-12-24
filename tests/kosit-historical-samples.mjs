// Development-only, opt-in. The original archives stay outside the served tree.
// Download each archive from the corresponding official URL in historicalSampleSources.
// KOSIT_HISTORICAL_SAMPLES_DIR can override the default ../Referenzen/KoSIT directory.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPinnedZip } from '../tools/pinned-zip.mjs';

const defaultDirectory = fileURLToPath(new URL('../../Referenzen/KoSIT/', import.meta.url));

function suite(version, date, hash, directory, cii, ubl) {
    const name = 'xrechnung-' + version + '-testsuite-' + date + '.zip';
    const url = 'https://github.com/itplr-kosit/xrechnung-testsuite/releases/download/release-' + date + '/' + name;
    return Object.freeze({ name, version, date, url, hash, directory, cii, ubl });
}

// Last published test suite for each historical BT-24 identifier. KoSIT moved
// the business cases twice. Exclude Extension, mutation templates, generated
// documents and the 2.0 technical CII files with deliberately absent/invalid BT-24.
export const historicalSampleSources = Object.freeze({
    '1.2': suite('1.2.2', '2019-12-30', 'e11c524b02b9a7c36fd8e4db57ade3c70df716a294757e682a4244ce1c0306cd',
        'instances/', 19, 19),
    '2.0': suite('2.0.1', '2020-12-31', '03088e1855576ba72cfee1ee30add201f4b8e228f53f08d3cb9309ff07935f36',
        'instances/business-cases/standard/', 26, 19),
    '2.1': suite('2.1.1', '2021-11-15', 'f916668d9e6044aa81fe5606c4d57a4e59d48ddb232daab823cddf2a950a6e9e',
        'instances/standard/', 33, 26),
    '2.2': suite('2.2.0', '2022-11-15', 'f2e0e96a5db0c2da54f1b549e2f2fac299772ac358c4c957ef3ef6156f0668ea',
        'instances/standard/', 32, 32),
    '2.3': suite('2.3.1', '2023-05-12', 'f0a87b9364eeca069dbf23b72368c8c91c2a20edad283766382cdd44477b846c',
        'instances/standard/', 32, 32),
});

export async function loadHistoricalFiles(source, include) {
    const explicit = process.env.KOSIT_HISTORICAL_SAMPLES_DIR;
    let bytes;
    try {
        bytes = await readFile(join(explicit ?? defaultDirectory, source.name));
    } catch (error) {
        if (error.code === 'ENOENT' && explicit === undefined) return null;
        throw error;
    }
    return readPinnedZip(bytes, source.hash, include);
}

export async function loadHistoricalSamples(release) {
    if (release === '1.1') return null; // No dedicated 1.1 test suite was published.
    const source = Object.hasOwn(historicalSampleSources, release) ? historicalSampleSources[release]
        : Object.values(historicalSampleSources).find(s => s.version === release);
    assert.ok(source, 'Unknown XRechnung test suite: ' + release);
    const files = await loadHistoricalFiles(source, name => name.startsWith(source.directory)
        && /^[^/]+_(?:uncefact|ubl)\.xml$/.test(name.slice(source.directory.length)));
    if (!files) return null;
    const cases = [...files].map(([name, bytes]) => ({
        name, bytes, syntax: name.endsWith('_uncefact.xml') ? 'cii' : 'ubl-invoice',
    }));
    assert.equal(cases.filter(c => c.syntax === 'cii').length, source.cii);
    assert.equal(cases.filter(c => c.syntax === 'ubl-invoice').length, source.ubl);
    return cases;
}

// The 1.1 configuration repository contains test instances with plain
// urn:cen.eu:en16931:2017. They cannot establish an XRechnung version.
// Expose them separately so they never count as identified CIUS examples.
export const legacyEnSource = Object.freeze({
    name: 'validator-configuration-xrechnung-release-2018-08-31.zip',
    url: 'https://codeload.github.com/itplr-kosit/validator-configuration-xrechnung/zip/refs/tags/release-2018-08-31',
    hash: '3feb5feb36bd411946e7dffd4f0766ce61dd3bbe54ee3fcdd0edbdccd0ff0878',
});

export async function loadLegacyEnSamples() {
    const dir = 'validator-configuration-xrechnung-release-2018-08-31/src/test/instances/';
    const files = await loadHistoricalFiles(legacyEnSource, name => name.startsWith(dir)
        && /^(?:cii001|ubl00[1-58])\.xml$/.test(name.slice(dir.length)));
    if (!files) return null;
    assert.equal(files.size, 7);
    return [...files].map(([name, bytes]) => ({
        name, bytes, syntax: name.endsWith('cii001.xml') ? 'cii'
            : name.endsWith('ubl008.xml') ? 'ubl-creditnote' : 'ubl-invoice',
    }));
}
