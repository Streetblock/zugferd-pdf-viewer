import { compressedStylesheet } from './compressed-stylesheet.mjs';
import { EN_SOURCES } from './en16931-data.mjs';
import { cenContent } from './historical-profiles.mjs';
import { UBL_CONFIG_HASH, UBL_PACKS } from './ubl-profiles.mjs';

export const EN_ASSET_PATHS = Object.freeze(['en16931-eu/cii.sef.gz', 'en16931-eu/ubl.sef.gz']);
export const DEFAULT_CEN = '1.3.17';
const encode = text => new TextEncoder().encode(text);

// Reuse only the CEN executable shipped with KoSIT for an explicit 1.3.16
// comparison. Pin the executable independently of the xslt3 build timestamp.
const kosit = {
    cii: { source: '0911e927f13f9ae2cdc7f973643f27bf0ad3c5da02483c04a5b8a47eb4822199',
        executable: '43fcc70a9b4ffda9ac97e248f78e08e4ad602f81c3aacca13aec4d5d99e81207' },
    ubl: { source: '759f2d2e830c7fd1d5a6e8b4f61e5dbafc7a7805862c4ae1c749eeac6adde698',
        executable: '50d8bf39e71ce15fb75897a69cc4c32b15ea3692b56ff6dffa3a095366fb722a' }
};

export function enPack(ubl, cenVersion = DEFAULT_CEN) {
    if (cenVersion !== DEFAULT_CEN && cenVersion !== '1.3.16') throw new Error('Unbekannter EN-16931-Regelstand.');
    const syntax = ubl?.syntax || 'cii';
    const root = ubl ? 'UBL ' + ubl.root : 'CII';
    const label = 'EN 16931 (' + root + ')';
    const prefix = 'en16931-eu/' + cenVersion + '/';
    return {
        key: prefix + syntax, syntax, cenVersion, kind: ubl ? 'ubl' : 'cii',
        label, scope: label + ' XML', scenario: 'EN16931 (' + root + ')',
        schema: ubl?.schema || 'CrossIndustryInvoice_100pD16B.xsd',
        schemaKey: ubl ? 'xrechnung-ubl' : 'xrechnung',
        sharedKeys: ubl ? UBL_PACKS.map(p => prefix + p.syntax) : [prefix + syntax]
    };
}

export async function loadEn16931(pack, loadAsset, hash) {
    const { kind, schemaKey, cenVersion } = pack;
    const source = EN_SOURCES[kind];
    const raw = await loadAsset(schemaKey + '/schemas.json');
    if (await hash(encode(raw)) !== source.schemaSha256) throw new Error('EN-16931-Schemabündel beschädigt.');
    const eu = cenVersion === DEFAULT_CEN;
    let sef, sha256;
    if (eu) {
        sef = await compressedStylesheet(await loadAsset('en16931-eu/' + kind + '.sef.gz'), source, hash);
        sha256 = source.sha256;
    } else {
        const text = await loadAsset(schemaKey + '/cen.sef.json');
        sef = JSON.parse(text);
        if (await hash(encode(cenContent(sef))) !== kosit[kind].executable) {
            throw new Error('Die CEN-Stufe passt nicht zur KoSIT-Konfiguration.');
        }
        sha256 = await hash(encode(text));
    }
    const manifest = {
        ruleset: 'EN 16931 · ' + (kind === 'cii' ? 'CII D16B' : 'UBL 2.1') + ' · CEN ' + cenVersion,
        sourceArchiveSha256: eu ? source.sourceArchiveSha256 : UBL_CONFIG_HASH,
        stylesheetSha256: eu ? source.sourceSha256 : kosit[kind].source,
        compilerInputAdaptations: [...source.adaptations], files: { 'schemas.json': source.schemaSha256 }
    };
    return { schemas: JSON.parse(raw), manifest,
        stages: [{ key: 'cen', sef, sefName: 'cen.sef.json', sha256, documentPool: {} }] };
}
