// Optional development corpus. The publishing archive and the XML's CIUS
// identifier are independent. Compare the extracted and detached bytes as-is.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { historicalArchives } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip } from '../tools/pinned-zip.mjs';
import { loadFerd252Samples } from './ferd-samples.mjs';
import { createHarness } from './ferd-test-harness.mjs';

const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));

export async function loadFerdXRechnungen(t, version) {
    const releases = version === '1.2' ? ['2.1', '2.1.1']
        : version === '2.1' ? ['2.2', '2.3.3', '2.4', '2.5', '2.5.1', '2.5.2'] : [];
    const cases = [];
    let harness;
    for (const release of releases) {
        const detached = release === '2.5.2';
        let entries;
        try {
            if (detached) {
                const { pdfs, xmls } = await loadFerd252Samples(process.env.FERD_SAMPLES_252_ZIP
                    ?? join(directory, 'Beispiele-ZUGFeRD-2.5.2-FNFE.zip'));
                entries = [...pdfs, ...xmls].filter(f => f.name.includes('/XRECHNUNG_Betriebskostenabrechnung/'));
            } else {
                const { file, hash, base } = historicalArchives[release];
                const all = ['2.1', '2.1.1', '2.2'].includes(release);
                const files = await readPinnedZip(await readFile(join(directory, file)), hash, n =>
                    n.startsWith(base + 'Beispiele/') && /xrechnung/i.test(n) && /\.(pdf|xml)$/i.test(n)
                    && (all || /\/XRECHNUNG_Betriebskostenabrechnung(?:_fx)?\.(?:pdf|xml)$/.test(n)));
                entries = [...files].map(([name, bytes]) => ({ name, bytes }));
            }
        } catch (error) {
            if ((error.cause ?? error).code !== 'ENOENT' || process.env.FERD_HISTORICAL_DIR !== undefined
                || (detached && process.env.FERD_SAMPLES_252_ZIP !== undefined)) throw error;
            await t.test('FeRD ' + release, { skip: 'Optional local FeRD archive unavailable.' }, () => {});
            continue;
        }
        assert.equal(entries.length, { '2.1': 5, '2.1.1': 4, '2.2': 4 }[release] ?? 2, release);
        harness ??= await createHarness(t);
        for (const { name, bytes } of entries) {
            const xml = name.endsWith('.pdf') ? (await harness.extract(bytes)).bytes : bytes;
            const electronic = name.endsWith('XRECHNUNG_Elektron.pdf');
            const status = release === '2.1.1' && electronic ? 'invalid' : 'valid';
            cases.push({ name: 'FeRD ' + release + ' · ' + name, bytes: xml, syntax: 'cii', status,
                typeLevel: electronic ? (release === '2.1.1' ? 'error' : 'info') : undefined });
        }
    }
    return cases;
}
