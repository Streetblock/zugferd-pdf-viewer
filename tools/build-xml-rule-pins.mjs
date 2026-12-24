// One read-only catalogue used by the rule loader and the synchronous report
// consumer. Store identities and digests only, never historical rule contents.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import SaxonJS from 'saxon-js';
import { PROFILE_ID, PROFILE_PACKS, ruleStages } from '../src/xml-validator/profiles.mjs';
import { UBL_CONFIG_HASH, UBL_PACKS, UBL_PROFILE } from '../src/xml-validator/ubl-profiles.mjs';
import { XR_PACKS } from '../src/xml-validator/xrechnung-archives.mjs';
import { XR_VARIANTS } from '../src/xml-validator/xrechnung-variants.mjs';
import { loadArchivedXr } from '../src/xml-validator/xrechnung-historical.mjs';
import { DEFAULT_CEN, enPack, loadEn16931 } from '../src/xml-validator/en16931.mjs';
import { historicalArchives } from '../src/xml-validator/historical-profiles.mjs';
import { historicalPack, loadHistorical } from '../src/xml-validator/historical.mjs';

const output = new URL('../src/xml-rule-pins.js', import.meta.url);
const asset = name => readFile(new URL('../rules/' + name, import.meta.url), name.endsWith('.gz') ? undefined : 'utf8');
const hash = data => createHash('sha256').update(data).digest('hex');
const rows = [];

function register(pack, ids, fields, stages, customLevels = {}, manifestSha256) {
    const digests = stages.map(s => s.sha256);
    const rulesetSha256 = digests.length === 1 ? digests[0] : hash(digests.join('\n'));
    for (const digest of [...digests, fields.schemaSha256, fields.sourceArchiveSha256]) assert.match(digest, /^[a-f0-9]{64}$/);
    const common = { ruleSyntax: pack.syntax || 'cii', schemaEntry: pack.schema, profile: pack.label, ...fields, rulesetSha256 };
    rows.push({ key: pack.key, ids, fields: common, stages, customLevels, manifestSha256 });
}

function ferd(pack, ids, manifest, stages, manifestSha256) {
    const { release, label } = pack;
    const { ruleset, sourceArchiveSha256, files } = manifest;
    const codeListSha256 = manifest.codeListSha256 || files['source/' + ruleStages(pack)[0].codes];
    assert.match(codeListSha256, /^[a-f0-9]{64}$/);
    register(pack, ids, {
        ruleSource: 'FeRD', ruleVersion: release, release, scenario: 'ZUGFeRD ' + release + ' · ' + label,
        scope: pack.scope || 'ZUGFeRD/Factur-X ' + label + ' XML', ruleset, sourceArchiveSha256,
        schemaSha256: files['schemas.json'], codeListSha256
    }, stages, {}, manifestSha256);
}

function xr(pack, manifest, stages, levels, manifestSha256) {
    const syntax = pack.syntax || 'cii';
    const root = syntax === 'cii' ? 'CII' : 'UBL ' + pack.root;
    const archive = pack.archive || { version: '3.0', release: '3.0.2', date: '2026-08-31', ids: [UBL_PROFILE] };
    const sourceArchiveSha256 = manifest.sourceArchiveSha256 || UBL_CONFIG_HASH;
    const scenariosSha256 = manifest.scenariosSha256 || manifest.sourceFiles?.['scenarios.xml'] || manifest.files['source/scenarios.xml'];
    assert.match(scenariosSha256, /^[a-f0-9]{64}$/);
    const base = {
        ruleSource: 'KoSIT', ruleVersion: archive.release, xrechnungVersion: archive.version,
        xrechnungRelease: archive.release, configurationDate: archive.date, ...(pack.archive ? { historical: true } : {}),
        sourceArchiveSha256, scenariosSha256, schemaSha256: manifest.files['schemas.json'],
        scenario: pack.scenario || 'EN16931 XRechnung (' + root + ')', ruleset: manifest.ruleset, scope: pack.scope
    };
    register(pack, archive.ids, base, stages, levels, manifestSha256);
    for (const v of XR_VARIANTS.filter(v => v.version === archive.version && v.syntax === syntax)) {
        assert.equal(v.scenariosSha256, scenariosSha256);
        assert.equal(v.sourceArchiveSha256, sourceArchiveSha256);
        register(pack, [v.profileId], {
            ...base, scenario: v.scenario, xrechnungVariant: v.variant,
            profile: 'XRechnung ' + v.version + ' ' + v.label + (syntax === 'cii' ? ' (CII)' : ' (UBL)'),
            scope: pack.scope.replace(' CIUS ', ' ' + v.label + ' '),
            ruleset: manifest.ruleset.replace(' CIUS', ' ' + v.label)
        }, stages, v.customLevels, manifestSha256);
    }
}

for (const pack of [...PROFILE_PACKS, ...UBL_PACKS]) {
    const key = pack.assetKey || pack.key;
    const raw = await asset(key + '/manifest.json');
    const manifest = JSON.parse(raw);
    assert.equal(manifest.profileKey, key);
    assert.equal(manifest.release, pack.release);
    if (!pack.syntax) {
        const lock = JSON.parse(await asset(key + '/source-lock.json'));
        assert.equal(lock.archiveSha256, pack.release ? manifest.sourceArchiveSha256 : UBL_CONFIG_HASH);
        assert.equal(lock.ruleset, manifest.ruleset);
        for (const [file, digest] of Object.entries(lock.sourceFiles)) assert.equal(manifest.files[file], digest);
    } else assert.equal(manifest.sourceArchiveSha256, UBL_CONFIG_HASH);
    for (const [file, digest] of Object.entries(manifest.files)) assert.equal(hash(await asset(key + '/' + file)), digest);
    const stages = ruleStages(pack).map(s => ({ key: s.key, sha256: manifest.files[s.sef] }));
    if (pack.release) ferd(pack, pack.ids, manifest, stages, hash(raw));
    else xr(pack, manifest, stages, pack.customLevels, hash(raw));
}
for (const pack of XR_PACKS) {
    const { manifest, stages, customLevels } = await loadArchivedXr(pack, asset, hash);
    xr(pack, manifest, stages.map(({ key, sha256 }) => ({ key, sha256 })), customLevels);
}
for (const cenVersion of [DEFAULT_CEN, '1.3.16']) for (const ubl of [undefined, ...UBL_PACKS]) {
    const pack = enPack(ubl, cenVersion);
    const { manifest, stages } = await loadEn16931(pack, asset, hash);
    register(pack, [PROFILE_ID], {
        ruleSource: cenVersion === DEFAULT_CEN ? 'CEN' : 'KoSIT', ruleVersion: cenVersion, cenVersion,
        scenario: pack.scenario, scope: pack.scope, ruleset: manifest.ruleset,
        schemaSha256: manifest.files['schemas.json'], sourceArchiveSha256: manifest.sourceArchiveSha256,
        stylesheetSha256: manifest.stylesheetSha256
    }, stages.map(({ key, sha256 }) => ({ key, sha256 })));
}
// A normal build must also work in a clean clone without the FeRD archives.
const previous = process.argv.includes('--historical') ? null : (await import(output.href)).default;
for (const [release, archive] of Object.entries(historicalArchives)) {
    for (const ids of Object.values(archive.profiles)) {
        const pack = historicalPack(release, ids[0]);
        if (previous) {
            const row = previous.find(row => row.key === pack.key);
            assert.equal(row?.fields.sourceArchiveSha256, archive.hash, 'Refresh pins with --historical');
            assert.deepEqual(row.ids, ids);
            rows.push(row);
        } else {
            const { manifest, stages } = await loadHistorical(pack, asset, hash, SaxonJS);
            ferd(pack, ids, manifest, stages.map(({ key, sha256 }) => ({ key, sha256 })));
        }
    }
}
const source = `// Generated by tools/build-xml-rule-pins.mjs. No rule sources or invoice data.
(() => {
    const freeze = value => {
        if (value && typeof value === 'object') {
            for (const part of Object.values(value)) freeze(part);
            Object.freeze(value);
        }
        return value;
    };
    const pins = freeze([
        ${rows.map(row => JSON.stringify(row)).join(',\n        ')}
    ]);
    if (typeof module !== 'undefined') module.exports = pins;
    else window.XmlRulePins = pins;
})();
`;
if (process.argv.includes('--check')) {
    if (source !== await readFile(output, 'utf8')) throw new Error('Veraltete XML-Regelstände. Bitte den Katalog neu erstellen.');
} else await writeFile(output, source);
console.log('XML-Regelstände:', rows.length);
