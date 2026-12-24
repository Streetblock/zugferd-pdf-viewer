import { createValidator as createCore } from './core.mjs';
import { completeReleases } from './historical-profiles.mjs';
import { discoverHistoricalReleases, readHistoricalAsset } from './historical-browser.mjs';
export { assessGermanVat, assessPlausibility, PROFILE_ID, SUPPORTED_PROFILES, MAX_XML_BYTES } from './core.mjs';
export async function createValidator({ assetBaseUrl = new URL('../rules/', import.meta.url), historicalFiles, SaxonJS = globalThis.SaxonJS } = {}) {
    let files = historicalFiles && new Map(historicalFiles);
    const validator = await createCore({ SaxonJS,
        discoverHistory: () => files ? completeReleases(files) : discoverHistoricalReleases(assetBaseUrl),
        loadAsset: async name => {
            if (name.startsWith('historical/')) return readHistoricalAsset(name, files, assetBaseUrl);
            const response = await fetch(new URL(name, assetBaseUrl), { signal: AbortSignal.timeout(15000) });
            if (!response.ok) throw new Error('Regeldateien konnten nicht geladen werden.');
            return name.endsWith('.sef.gz') ? new Uint8Array(await response.arrayBuffer()) : response.text();
        }
    });
    // The local selection wholly replaces the host's catalogue and files.
    validator.setHistoricalFiles = selection => {
        validator.clearHistoricalCache();
        files = selection && new Map(selection);
    };
    return validator;
}
