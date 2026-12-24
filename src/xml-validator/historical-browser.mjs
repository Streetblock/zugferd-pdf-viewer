import { assetHashes, historicalArchives, historicalAssets } from './historical-profiles.mjs';

// The catalogue is only a list of names. Neither filenames, release identifiers
// nor integrity checks used for validation are supplied by the catalogue.
function completeReleases(names) {
    return Object.keys(historicalArchives).filter(release =>
        historicalAssets(release).every(name => names.has(name)));
}

// An EXTENDED plan can exceed 17 MiB. Bound decoded HTTP bodies too, even
// without Content-Length or when the web server compresses the response.
const maxRuleBytes = 32 * 1024 * 1024;
async function boundedText(response, limit) {
    if (!response.ok || !response.body) throw new Error('Regeldatei nicht verfügbar.');
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '', size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return text + decoder.decode();
            size += value.byteLength;
            if (size > limit) throw new Error('Regeldatei zu groß.');
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
}

export async function discoverHistoricalReleases(baseUrl) {
    try {
        const response = await fetch(new URL('historical/manifest.json', baseUrl), {
            mode: 'same-origin', redirect: 'error', cache: 'no-cache', signal: AbortSignal.timeout(5000),
        });
        if (response.status === 404) return [];
        const manifest = JSON.parse(await boundedText(response, 16 * 1024));
        if (manifest?.version === 1 && Array.isArray(manifest.assets) &&
            manifest.assets.every(name => typeof name === 'string')) {
            return completeReleases(new Set(manifest.assets));
        }
    } catch { /* Optional on static deployments. The local picker remains available. */ }
    throw new Error('Verzeichnis der historischen Regeldateien nicht lesbar.');
}

export function selectHistoricalFiles(selection) {
    const files = new Map();
    for (const file of selection) {
        const name = 'historical/' + file.name;
        if (!Object.hasOwn(assetHashes, name)) continue;
        if (files.has(name)) throw new Error('Eine Regeldatei wurde mehrfach ausgewählt.');
        if (!file.size || file.size > maxRuleBytes) throw new Error('Eine Regeldatei ist leer oder zu groß.');
        files.set(name, file);
    }
    const releases = completeReleases(files);
    if (!releases.length) throw new Error('Keine vollständige Ausgabe gefunden. Bitte alle zugehörigen JSON-Dateien auswählen.');
    return { files, releases };
}

// Read only the requested profile. A local selection replaces hosted historical
// files entirely, so a missing file can never silently switch the source.
export async function readHistoricalAsset(name, files, baseUrl) {
    if (!Object.hasOwn(assetHashes, name)) throw new Error('Unbekannte historische Regeldatei.');
    if (files) {
        const file = files.get(name);
        if (!file || !file.size || file.size > maxRuleBytes) throw new Error('Lokale Regeldatei nicht verfügbar.');
        return boundedText(new Response(file), maxRuleBytes);
    }
    return boundedText(await fetch(new URL(name, baseUrl), {
        mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(15000),
    }), maxRuleBytes);
}
