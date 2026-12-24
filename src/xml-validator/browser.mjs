import { createValidator as createCore } from './core.mjs';
import { readHistoricalAsset } from './historical-browser.mjs';
export { assessGermanVat, PROFILE_ID, SUPPORTED_PROFILES, MAX_XML_BYTES } from './core.mjs';
export function createValidator({ assetBaseUrl = new URL('../rules/', import.meta.url), historicalFiles, SaxonJS = globalThis.SaxonJS } = {}) {
    const files = historicalFiles && new Map(historicalFiles);
    return createCore({ SaxonJS, loadAsset: async name => {
        if (name.startsWith('historical/')) return readHistoricalAsset(name, files, assetBaseUrl);
        const response = await fetch(new URL(name, assetBaseUrl), { signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error('Regeldateien konnten nicht geladen werden.');
        return name.endsWith('.sef.gz') ? new Uint8Array(await response.arrayBuffer()) : response.text();
    } });
}
