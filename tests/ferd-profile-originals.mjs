// Development reference only. Read the publisher's XML artefacts from the
// pinned German packages, never a compiled plan, browser SEF or adapted XSLT.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { historicalArchives, profileFiles } from '../src/xml-validator/historical-profiles.mjs';
import { PROFILE_PACKS } from '../src/xml-validator/profiles.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = process.env.FERD_HISTORICAL_DIR ?? join(root, '..', 'Referenzen', 'FeRD');

async function originalFiles(release, profile) {
    if (Object.hasOwn(historicalArchives, release)) {
        const { file, hash } = historicalArchives[release];
        // 2.0.1 BASIC shares EN16931's directory. In 2.5/2.5.1 use the
        // actual .sch and its adjacent code list, not the stale XSLT.
        return { archive: join(directory, file), hash, ...profileFiles(release, profile) };
    }
    const pack = PROFILE_PACKS.find(p => p.release === release && p.label === profile);
    assert.ok(pack, 'Unknown FeRD release ' + release);
    const lock = JSON.parse(await readFile(join(root, 'rules', pack.key, 'source-lock.json')));
    assert.equal(lock.release, release);
    const index = profile === 'BASIC' ? '2' : '4';
    const current = release === '2.6.0';
    const archive = current
        ? process.env.FERD_SAMPLES_260_ZIP ?? join(directory, 'ZUGFeRD_2.6.0_DE.zip')
        : join(directory, 'Factur-X-1.09.2-Zugferd-2.5.2-2026-08-04-FINAL-DE.zip');
    const base = current ? 'Schema/' + index + '_'
        : '_Factur-X 1.09.2 Zugferd 2.5.2 - 2026 08 04 - FINAL DE/4. FACTUR-X_1.09.2_XSD_SCHEMATRON/' + index + '. ';
    const prefix = base + pack.schema.slice(0, -4) + '/';
    return { archive, hash: lock.archiveSha256, hashes: lock.sourceFiles, schema: pack.schema,
        prefix, folder: prefix + '_XSLT_' + profile + '/', ruleFile: pack.stem + '.xslt', codeFile: pack.stem + '_codedb.xml' };
}

export async function originalProfileStage(release, profile) {
    assert.ok(['BASIC', 'EXTENDED'].includes(profile), 'Unsupported FeRD reference profile ' + profile);
    const { archive, hash, hashes, prefix, schema, folder, ruleFile, codeFile, codeUri = codeFile } =
        await originalFiles(release, profile);
    const files = await readPinnedZip(await readFile(archive), hash, name => name.startsWith(prefix));
    const original = (path, name) => {
        const bytes = files.get(path + name);
        assert.ok(bytes?.length, 'Missing original ' + path + name);
        if (hashes) assert.equal(sha256(bytes), hashes['source/' + name], name);
        return bytes;
    };
    const schemas = {};
    for (const path of files.keys()) {
        if (!path.endsWith('.xsd')) continue;
        const name = path.slice(prefix.length);
        assert.match(name, /^[\w.-]+\.xsd$/);
        schemas[name] = original(prefix, name);
    }
    assert.equal(Object.keys(schemas).length, 4);
    assert.ok(schemas[schema], 'Missing entry schema ' + schema);
    const source = original(folder, ruleFile);
    const codes = original(folder, codeFile);
    // 2.3's XSLT requests an unversioned relative URI even though the
    // file in the ZIP is versioned. Bind the URI without editing the source.
    assert.match(codeUri, /^[\w.-]+_codedb\.xml$/);
    const stage = ruleFile.endsWith('.xslt') ? { kind: 'xslt', xslt: source } : { kind: 'schematron', sch: source };
    return { ...stage, schema, schemas, codes, codeUri, sourceSha256: sha256(source),
        codeListSha256: sha256(codes), sourceArchiveSha256: hash };
}
