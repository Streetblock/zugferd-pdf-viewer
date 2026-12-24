import { compressedStylesheet } from './compressed-stylesheet.mjs';
import { XR_MANIFEST_HASHES } from './xrechnung-manifests.mjs';

const encode = text => new TextEncoder().encode(text);

export async function loadArchivedXr(pack, loadAsset, hash) {
    const { archive, assetKey, syntax } = pack;
    const asset = name => loadAsset(assetKey + '/' + name);
    const text = await asset('manifest.json');
    if (await hash(encode(text)) !== XR_MANIFEST_HASHES[archive.version]) {
        throw new Error('Unbekannter historischer XRechnung-Regelstand.');
    }
    const manifest = JSON.parse(text);
    const scenario = manifest.scenarios[syntax];
    if (manifest.version !== archive.version || manifest.sourceArchiveSha256 !== archive.sha256
        || scenario.name !== pack.scenario || scenario.schema !== pack.schema
        || scenario.stages.length !== pack.stages.length || pack.stages.some((s, i) => s.sef !== scenario.stages[i])) {
        throw new Error('Historisches KoSIT-Szenario passt nicht zur Rechnung.');
    }
    const schemaText = await loadAsset(pack.schemaKey + '/schemas.json');
    if (await hash(encode(schemaText)) !== scenario.schemaHash) throw new Error('Historisches XRechnung-Schema beschädigt.');
    const stages = [];
    for (const stage of pack.stages) {
        const meta = manifest.stages[stage.sef];
        const sef = await compressedStylesheet(await asset(stage.sef), meta, hash);
        stages.push({ key: stage.key, sefName: stage.sef, sef, sha256: meta.sha256, documentPool: {} });
    }
    const adaptations = pack.stages.flatMap(stage => manifest.stages[stage.sef].adaptations);
    return {
        schemas: JSON.parse(schemaText), stages, customLevels: scenario.customLevels,
        manifest: { ...manifest, files: { 'schemas.json': scenario.schemaHash }, compilerInputAdaptations: [...new Set(adaptations)] }
    };
}
