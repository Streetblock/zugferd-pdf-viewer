// Rebuild the two UBL CIUS scenarios from the same pinned KoSIT bundle as CII.
// Never fetch invoice-supplied URLs or install the archive in the served tree.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { XmlDocument } from 'libxml2-wasm';
import { UBL_ASSETS, UBL_BASIC, UBL_CONFIG_HASH, UBL_PACKS, UBL_PROFILE } from '../src/xml-validator/ubl-profiles.mjs';
import { cenContent } from '../src/xml-validator/historical-profiles.mjs';
import { bundleHash, defaultBundle } from './kosit-bundle.mjs';
import { readPinnedZip, sha256 } from './pinned-zip.mjs';
import { compilerInput } from './compiler-input.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = root + 'rules/' + UBL_ASSETS + '/';
const config = 'xrechnung-3.0.2-validator-configuration-2026-08-31.zip';
const bundle = await readPinnedZip(await readFile(process.argv[2] || defaultBundle), bundleHash, n => n === config);
const prefix = 'resources/ubl/2.1/xsd/';
const { stages } = UBL_PACKS[0];
const files = await readPinnedZip(bundle.get(config), UBL_CONFIG_HASH, n =>
    n === 'scenarios.xml' || stages.some(s => s.source === n) ||
    UBL_PACKS.some(p => prefix + p.schema === n) || (n.startsWith(prefix + 'common/') && n.endsWith('.xsd')));
const sourceFiles = Object.fromEntries([...files.keys()].sort().map(n => [n, sha256(files.get(n))]));
const ns = { s: 'http://www.xoev.de/de/validator/framework/1/scenarios' };
const scenarios = XmlDocument.fromBuffer(files.get('scenarios.xml'));
try {
    for (const pack of UBL_PACKS) {
        const scenario = scenarios.get('//s:scenario[s:name="EN16931 XRechnung (UBL ' + pack.root + ')"]', ns);
        const match = scenario.get('s:match', ns).content;
        assert.ok(match.includes(UBL_PROFILE) && match.includes('cbc:CustomizationID') && match.includes(':' + pack.root));
        for (const uri of [UBL_BASIC, pack.namespace]) assert.ok(scenario.find('s:namespace', ns).some(n => n.content.trim() === uri));
        assert.equal(scenario.get('s:validateWithXmlSchema/s:resource/s:location', ns).content, prefix + pack.schema);
        assert.deepEqual(scenario.find('s:validateWithSchematron/s:resource/s:location', ns).map(n => n.content), stages.map(s => s.source));
        assert.deepEqual(Object.fromEntries(scenario.find('s:createReport/s:customLevel', ns)
            .map(n => [n.content.trim(), n.get('@level').content])), pack.customLevels);
    }
} finally { scenarios.dispose(); }

const schemas = Object.fromEntries(Object.keys(sourceFiles).filter(n => n.startsWith(prefix))
    .map(n => [n.slice(prefix.length), files.get(n).toString('utf8')]));
assert.equal(Object.keys(schemas).length, 16);
const outputs = { 'schemas.json': JSON.stringify(schemas) };
const compilerInputs = {}, adaptations = new Set();
const lock = JSON.parse(await readFile(root + 'rules/xrechnung/source-lock.json'));
assert.equal(sha256(await readFile(root + 'vendor/SaxonJS2.rt.js')), lock.saxonBrowserSha256);
await mkdir(root + '.test-artifacts/', { recursive: true });
const scratch = await mkdtemp(root + '.test-artifacts/ubl-build-');
try {
    for (const stage of stages) {
        const prepared = compilerInput(files.get(stage.source).toString('utf8'), UBL_PACKS[0], sha256(outputs['schemas.json']));
        compilerInputs[stage.key] = sha256(prepared.output);
        for (const note of prepared.adaptations) adaptations.add(note);
        const input = scratch + '/' + stage.key + '.xsl';
        const output = scratch + '/' + stage.sef;
        await writeFile(input, prepared.output);
        await promisify(execFile)(process.execPath, [root + 'node_modules/xslt3/xslt3.js', '-xsl:' + input,
            '-export:' + output, '-nogo', '-relocate:on'], { maxBuffer: 1024 * 1024 });
        let compiled = await readFile(output, 'utf8');
        // xslt3 adds a timestamp and checksum. Retain the checked-in bytes
        // only if their full hash and their freshly compiled code both match.
        try {
            const previous = JSON.parse(await readFile(dir + 'manifest.json'));
            const existing = await readFile(dir + stage.sef, 'utf8');
            if (sha256(existing) === previous.files[stage.sef] &&
                cenContent(JSON.parse(existing)) === cenContent(JSON.parse(compiled))) compiled = existing;
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
        outputs[stage.sef] = compiled;
    }
} finally { await rm(scratch, { recursive: true, force: true }); }
const manifest = {
    profileKey: UBL_ASSETS, ruleset: 'XRechnung 3.0.2 CIUS UBL 2.1 · KoSIT 2026-08-31 · CEN 1.3.16',
    source: lock.source, sourceArchiveSha256: UBL_CONFIG_HASH, sourceFiles,
    compiler: 'xslt3 2.7.0', compilerInputAdaptations: [...adaptations], compilerInputHashes: compilerInputs,
    scenarios: Object.fromEntries(UBL_PACKS.map(p => [p.syntax, { schema: p.schema, customLevels: p.customLevels }])),
    files: Object.fromEntries(Object.entries(outputs).map(([name, text]) => [name, sha256(text)]))
};
await mkdir(dir, { recursive: true });
for (const [name, data] of Object.entries(outputs)) await writeFile(dir + name, data);
await writeFile(dir + 'manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log('KoSIT UBL 2.1 · Invoice and CreditNote · 16 XSD files, 2 Schematron stages');
