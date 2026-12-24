// Rebuild the retired CIUS scenarios offline. No external document retrieval.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzipSync, gunzipSync } from 'node:zlib';
import { XmlDocument } from 'libxml2-wasm';
import { XR_ARCHIVES, XR_PACKS } from '../src/xml-validator/xrechnung-archives.mjs';
import { cenContent } from '../src/xml-validator/historical-profiles.mjs';
import { compilerInput } from './compiler-input.mjs';
import { readPinnedZip, sha256 } from './pinned-zip.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = process.argv[2] || process.env.KOSIT_HISTORICAL_DIR || join(root, '../Referenzen/KoSIT');
const ns = { s: 'http://www.xoev.de/de/validator/framework/1/scenarios',
    xsl: 'http://www.w3.org/1999/XSL/Transform', svrl: 'http://purl.oclc.org/dsdl/svrl' };
const lock = JSON.parse(await readFile(join(root, 'rules/xrechnung/source-lock.json')));
assert.equal(sha256(await readFile(join(root, 'vendor/SaxonJS2.rt.js'))), lock.saxonBrowserSha256);
await mkdir(join(root, '.test-artifacts'), { recursive: true });
const scratch = await mkdtemp(join(root, '.test-artifacts/xr-compile-'));

// Legacy stylesheets omit SVRL execution markers. Insert one at the entry
// of each assertion template only. Never count patterns or assume success.
function instrument(source) {
    if (source.includes('<svrl:fired-rule')) return { source, count: 0 };
    const doc = XmlDocument.fromString(source);
    try {
        const templates = doc.find('//xsl:template[.//svrl:failed-assert or .//svrl:successful-report]', ns);
        assert.ok(templates.length > 0);
        const matches = [];
        const output = source.replace(/(<xsl:template\b[^>]*>)([\s\S]*?)<\/xsl:template>/g, (template, opening, body) => {
            if (!/<svrl:(failed-assert|successful-report)\b/.test(body)) return template;
            const context = opening.match(/\bmatch="([^"]+)"/)?.[1];
            assert.ok(context && !/[{}]/.test(context) && !body.includes('<xsl:param'));
            matches.push(context);
            return opening + '<svrl:fired-rule xmlns:svrl="' + ns.svrl + '" context="' + context + '"/>' + body + '</xsl:template>';
        });
        assert.equal(matches.length, templates.length);
        return { source: output, count: matches.length };
    } finally { doc.dispose(); }
}

async function compile(files, source, target, schemaHash, existing, version) {
    const raw = files.get(source);
    const marked = instrument(raw.toString('utf8'));
    const prepared = compilerInput(marked.source, {}, schemaHash);
    // Older KoSIT releases inline the two IBAN checks (BR-DE-19/20).
    // Only the executable cast of an integral digit string changes. Do not
    // rewrite the predicate displayed in SVRL or any monetary arithmetic.
    if (source.startsWith('resources/xrechnung/') && version !== '1.1') {
        const codes = [];
        prepared.output = prepared.output.replace(/<xsl:when test="([^"]*)"/g, (tag, test) => {
            const code = test.match(/^\s*not\((?:ram:TypeCode|cbc:PaymentMeansCode) = '(58|59)'\)/)?.[1];
            if (!code || !/xs:integer\(\s*(?:replace|string-join)\(/.test(test) || !/mod 97 = 1\s*$/.test(test)) return tag;
            codes.push(code);
            return tag.replace('xs:integer(', 'xs:decimal(');
        });
        assert.deepEqual(codes.sort(), ['2.2', '2.3'].includes(version) ? ['58'] : ['58', '59']);
        prepared.adaptations.push('SaxonJS 2.7 precision workaround for IBAN mod 97 using xs:decimal instead of xs:integer for payment codes ' + codes.join(', ') + '.');
    }
    if (marked.count) prepared.adaptations.push('SVRL fired-rule markers added to ' + marked.count + ' assertion templates in the compiler input.');
    const input = join(scratch, target + '.xsl'), result = join(scratch, target + '.json');
    await writeFile(input, prepared.output);
    await promisify(execFile)(process.execPath, [join(root, 'node_modules/xslt3/xslt3.js'), '-xsl:' + input,
        '-export:' + result, '-nogo', '-relocate:on'], { maxBuffer: 1024 * 1024 });
    let bytes = await readFile(result);
    let compressed;
    // Keep an identical executable despite the volatile Saxon build timestamp.
    if (existing) {
        try {
            const previous = await readFile(existing.path);
            if (sha256(previous) === existing.gzipSha256) {
                const original = gunzipSync(previous);
                if (sha256(original) === existing.sha256 && cenContent(JSON.parse(original)) === cenContent(JSON.parse(bytes))) {
                    bytes = original;
                    compressed = previous;
                }
            }
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    compressed ??= gzipSync(bytes, { level: 9 });
    return { compressed, meta: { source, sourceSha256: sha256(raw), compilerInputSha256: sha256(prepared.output),
        adaptations: prepared.adaptations, sha256: sha256(bytes), gzipSha256: sha256(compressed) } };
}

async function build(archive) {
    const files = await readPinnedZip(await readFile(join(directory, archive.file)), archive.sha256,
        n => n === 'scenarios.xml' || n.endsWith('.xsl') || n.endsWith('.xsd'));
    const packs = XR_PACKS.filter(p => p.archive === archive);
    const dir = join(root, 'rules', packs[0].assetKey);
    await mkdir(dir, { recursive: true });
    const manifestFile = join(dir, 'manifest.json');
    let previous;
    try { previous = JSON.parse(await readFile(manifestFile)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const manifest = { version: archive.version, ruleset: 'XRechnung ' + archive.release + ' CIUS · KoSIT ' + archive.date,
        source: archive.url, sourceArchiveSha256: archive.sha256, scenariosSha256: sha256(files.get('scenarios.xml')),
        compiler: 'xslt3 2.7.0', scenarios: {}, stages: {} };
    const doc = XmlDocument.fromBuffer(files.get('scenarios.xml'));
    const inputs = new Map();
    try {
        for (const pack of packs) {
            const prefix = pack.syntax === 'cii' ? 'resources/cii/16b/xsd/' : 'resources/ubl/2.1/xsd/';
            const schemaFile = await readFile(join(root, 'rules', pack.schemaKey, 'schemas.json'));
            // Reuse the shipped XSD texts only after byte comparisons against this ZIP.
            const schemas = JSON.parse(schemaFile);
            assert.ok(Object.hasOwn(schemas, pack.schema));
            for (const [name, text] of Object.entries(schemas)) assert.ok(files.get(prefix + name)?.equals(Buffer.from(text)), name);
            const scenarios = doc.find('//s:scenario[s:name="' + pack.scenario + '"]', ns);
            assert.equal(scenarios.length, 1);
            const s = scenarios[0], match = s.get('s:match', ns).content;
            assert.ok(match.includes(':' + pack.root));
            if (archive.version === '1.1') assert.ok(match.includes('urn:ce.eu:en16931:2017') && match.includes('urn:cen.eu:en16931:2017'));
            else assert.ok(match.includes(archive.profileId));
            assert.equal(s.get('s:validateWithXmlSchema/s:resource/s:location', ns).content, prefix + pack.schema);
            const stages = s.find('s:validateWithSchematron/s:resource/s:location', ns).map(n => n.content);
            assert.equal(stages.length, 2);
            const kind = pack.syntax === 'cii' ? 'CII' : 'UBL';
            assert.equal(stages[0], prefix.replace('/xsd/', '/xsl/') + 'EN16931-' + kind + '-validation.xsl');
            const suffix = kind === 'UBL' && archive.version !== '2.3' ? '-' + pack.root : '';
            assert.equal(stages[1], 'resources/xrechnung/' + archive.release + '/xsl/XRechnung-' + kind + '-validation' + suffix + '.xsl');
            const customLevels = Object.fromEntries(s.find('s:createReport/s:customLevel', ns)
                .map(n => [n.content.trim(), n.get('@level').content.replace('information', 'info')]));
            assert.ok(Object.values(customLevels).every(level => ['error', 'info', 'warning'].includes(level)));
            const schemaHash = sha256(schemaFile);
            manifest.scenarios[pack.syntax] = { name: pack.scenario, schema: pack.schema, schemaHash, customLevels,
                stages: pack.stages.map(stage => stage.sef) };
            for (const [i, stage] of pack.stages.entries()) {
                const spec = { source: stages[i], schemaHash };
                if (inputs.has(stage.sef)) assert.deepEqual(inputs.get(stage.sef), spec);
                inputs.set(stage.sef, spec);
            }
        }
    } finally { doc.dispose(); }
    const outputs = await Promise.all([...inputs].map(async ([name, { source, schemaHash }]) => {
        const path = join(dir, name);
        const existing = previous?.stages?.[name];
        const { compressed, meta } = await compile(files, source, name, schemaHash, existing && { ...existing, path }, archive.version);
        return { name, path, compressed, meta };
    }));
    for (const { name, path, compressed, meta } of outputs) {
        await writeFile(path, compressed);
        manifest.stages[name] = meta;
    }
    const text = JSON.stringify(manifest, null, 2) + '\n';
    await writeFile(manifestFile, text);
    console.log(manifest.ruleset, outputs.length, 'compiled stylesheets');
    return sha256(text);
}

try {
    const hashes = {};
    for (const archive of Object.values(XR_ARCHIVES)) hashes[archive.version] = await build(archive);
    await writeFile(join(root, 'src/xml-validator/xrechnung-manifests.mjs'),
        '// Generated by tools/build-xrechnung-historical.mjs from the pinned KoSIT archives.\n' +
        'export const XR_MANIFEST_HASHES = Object.freeze(' + JSON.stringify(hashes, null, 4) + ');\n');
} finally { await rm(scratch, { recursive: true, force: true }); }
