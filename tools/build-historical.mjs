// Local build only. Do not copy the archives or derived assets into Git.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';
import { JSDOM } from 'jsdom';
import { facturXStylesheet } from './compile-facturx-schematron.mjs';
import { compilerInput } from './compiler-input.mjs';
import { historicalManifest } from './historical-manifest.mjs';
import { readPinnedZip, sha256 } from './pinned-zip.mjs';
import { assetHashes, cenAsset, cenContent, historicalArchives, historicalAssets,
    planAsset, planContent, profileFiles } from '../src/xml-validator/historical-profiles.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = process.env.FERD_HISTORICAL_DIR ?? join(root, '..', 'Referenzen', 'FeRD');
const decoder = new TextDecoder('utf-8', { fatal: true });
const ns = 'http://purl.oclc.org/dsdl/schematron';
const attr = (node, key) => {
    assert.ok(node.getAttribute(key), node.localName + ' requires ' + key);
    return node.getAttribute(key);
};

function readXml(bytes, process) {
    const dom = new JSDOM(decoder.decode(bytes), { contentType: 'application/xml' });
    try { return process(dom.window.document.documentElement); }
    finally { dom.window.close(); }
}

function listsFrom(xml) {
    assert.equal(xml.tagName, 'codedb');
    const lists = {};
    for (const list of xml.children) {
        const id = attr(list, 'id');
        assert.equal(list.tagName, 'cl');
        assert.match(id, /^[1-9]\d*$/);
        assert.ok(!Object.hasOwn(lists, id));
        lists[id] = [...list.children].map(element => {
            assert.equal(element.tagName, 'enumeration');
            assert.ok(element.hasAttribute('value'));
            return element.getAttribute('value');
        });
        assert.ok(lists[id].length);
    }
    return lists;
}

// The pinned ISO schemas use one rule per pattern, absolute XPath
// contexts and only one form of external lookup. Reject unexpected syntax
// rather than ignoring rules, reordering tests or resolving arbitrary URLs.
function readSchematron(xml, codeFile, lists) {
    assert.equal(xml.namespaceURI, ns);
    assert.equal(xml.localName, 'schema');
    const namespaces = {}, patterns = [];
    for (const node of xml.children) {
        assert.equal(node.namespaceURI, ns);
        if (node.localName === 'title') continue;
        if (node.localName === 'ns') {
            namespaces[attr(node, 'prefix')] = attr(node, 'uri');
            continue;
        }
        assert.equal(node.localName, 'pattern');
        assert.equal(node.children.length, 1);
        const rule = node.firstElementChild;
        assert.equal(rule.namespaceURI, ns);
        assert.equal(rule.localName, 'rule');
        const context = attr(rule, 'context');
        assert.ok(context.startsWith('/'));
        const checks = [];
        let binding;
        for (const item of rule.children) {
            assert.equal(item.namespaceURI, ns);
            assert.equal(item.children.length, 0);
            const kind = item.localName;
            if (kind === 'let') {
                assert.ok(!binding && !checks.length);
                binding = { name: attr(item, 'name'), value: attr(item, 'value') };
                assert.match(binding.value, /^(?:\.|@[a-zA-Z]+)$/);
                continue;
            }
            assert.ok(kind === 'assert' || kind === 'report');
            const test = attr(item, 'test');
            const check = { kind, test, message: item.textContent.trim() };
            // Two EXTENDED assertions in 2.2 require XPath 2.0 despite the
            // schema's implicit XPath 1.0 binding. Retain the exact source.
            if (test.includes('xs:decimal(')) check.xpath2 = true;
            if (test.includes('document(') || test.includes('$')) {
                const match = /^document\('([^']+)'\)\/\/cl\[@id=(\d+)\]\/enumeration\[@value=\$(\w+)\]$/.exec(test);
                assert.ok(match && binding && kind === 'assert', test);
                assert.equal(match[1], codeFile);
                assert.equal(match[3], binding.name);
                assert.ok(lists[match[2]]);
                check.list = match[2];
                check.value = binding.value;
                binding = undefined;
            }
            checks.push(check);
        }
        assert.ok(!binding && checks.length);
        patterns.push({ context, checks });
    }
    assert.ok(patterns.length);
    return { namespaces, patterns };
}

async function compileStylesheet(fileName, source) {
    const dir = await mkdtemp(join(tmpdir(), 'ferd-xslt-'));
    try {
        const file = join(dir, fileName);
        await writeFile(file, source);
        await promisify(execFile)(process.execPath, [join(root, 'node_modules/xslt3/xslt3.js'), '-xsl:' + file,
            '-export:' + file + '.json', '-nogo', '-relocate:on']);
        return await readFile(file + '.json', 'utf8');
    } finally { await rm(dir, { recursive: true, force: true }); }
}

const selected = process.argv.slice(2);
const manifestOnly = selected.length === 1 && selected[0] === '--manifest-only';
const releases = manifestOnly ? [] : selected.length ? [...new Set(selected)] : Object.keys(historicalArchives);
for (const release of releases) assert.ok(Object.hasOwn(historicalArchives, release), 'Unknown release: ' + release);
const assets = new Map();
for (const release of releases) {
    const { file, base, hash, profiles, cen: cenSource, schematron } = historicalArchives[release];
    const files = await readPinnedZip(await readFile(join(directory, file)), hash, n => n.startsWith(base + 'Schema/'));
    for (const label of Object.keys(profiles)) {
        const { group, prefix, schema, folder, ruleFile, codeFile, codeUri = codeFile } = profileFiles(release, label);
        const name = planAsset(release, label);
        if (release === '2.0.1' && assets.has(name)) continue;
        const schemas = Object.fromEntries([...files].filter(([name]) => name.startsWith(prefix) && name.endsWith('.xsd'))
            .map(([name, bytes]) => [name.slice(prefix.length), decoder.decode(bytes)]).sort(([a], [b]) => a < b ? -1 : 1));
        assert.equal(Object.keys(schemas).length, 4);
        assert.ok(schemas[schema]);
        const source = files.get(folder + ruleFile);
        const codes = files.get(folder + codeFile);
        if (historicalArchives[release].facturX) {
            // The 2.5/2.5.1 XSLTs are identical despite a corrected .sch.
            // Never mix the source code lists with those next to the XSLT.
            const sourceHash = schematron ? { schematronSha256: sha256(source) } : { xsltSha256: sha256(source) };
            const codeListSha256 = sha256(codes);
            const xslt = schematron ? readXml(source, facturXStylesheet) : decoder.decode(source);
            const codeList = decoder.decode(codes);
            const dependencies = [...xslt.matchAll(/document\('([^']+)'\)/g)].map(match => match[1]);
            assert.deepEqual([...new Set(dependencies)], [codeUri]);
            const prepared = compilerInput(xslt, { release, stem: 'FACTUR-X_' + label }, sha256(JSON.stringify(schemas)));
            if (codeUri !== codeFile) prepared.adaptations.push('Local document URI ' + codeUri + ' resolves to ' + codeFile + ' in the archive.');
            if (schematron) prepared.adaptations.unshift('Compiled original ISO Schematron (.sch) with its own code list. The bundled XSLT does not include the 11 June correction.');
            const sef = JSON.parse(await compileStylesheet(ruleFile, prepared.output));
            assets.set(name, JSON.stringify({ label, schemas, sef, codeList, ...sourceHash,
                codeListSha256, adaptations: prepared.adaptations }));
            continue;
        }
        const lists = readXml(codes, listsFrom);
        const { namespaces, patterns } = readXml(source, xml => readSchematron(xml, codeFile, lists));
        const xpath2 = patterns.flatMap(({ checks }, i) => checks.flatMap((check, j) =>
            check.xpath2 ? [[i + 1, j + 1]] : []));
        assert.deepEqual(xpath2, release === '2.2' && label === 'EXTENDED' ? [[2, 6], [36, 6]] : []);
        const plan = JSON.stringify({ label: group, schemas, namespaces, patterns, lists,
            schematronSha256: sha256(source), codeListSha256: sha256(codes) });
        if (assets.has(name)) assert.equal(sha256(plan), sha256(assets.get(name)));
        assets.set(name, plan);
        if (label === 'EN16931' && cenSource) {
            const cen = files.get(folder + 'EN16931-CII-validation.xslt');
            assert.equal(sha256(cen), cenSource.hash);
            const target = cenAsset(release);
            if (!assets.has(target)) {
                const xslt = decoder.decode(cen).replace('<xsl:stylesheet ',
                    '<xsl:stylesheet xml:base="https://zugferd-rules.invalid/historical/" ');
                assets.set(target, await compileStylesheet('EN16931-CII-validation.xslt', xslt));
            }
        }
    }
}

assert.deepEqual([...assets.keys()].sort(), [...new Set(releases.flatMap(historicalAssets))].sort());
for (const [name, text] of assets) {
    const asset = JSON.parse(text);
    const hash = sha256(name.endsWith('.sef.json') ? cenContent(asset) : asset.sef ? planContent(asset) : text);
    assert.equal(hash, assetHashes[name], name + ' differs from the reviewed build');
    console.log(name, hash);
}
// Install only verified assets. Never expose a partially written plan to
// a running viewer, even if a build is interrupted.
const target = join(root, 'rules/historical');
await mkdir(target, { recursive: true });
const staging = await mkdtemp(join(target, '.build-'));
try {
    for (const [name, text] of assets) {
        const path = join(staging, basename(name));
        await writeFile(path, text);
        await rename(path, join(root, 'rules', name));
    }
    // Include previous installations. If two partial builds overlap, a
    // writer with a stale snapshot refreshes it after publishing.
    const path = join(staging, 'manifest.json');
    let snapshot;
    do {
        snapshot = historicalManifest(target);
        await writeFile(path, JSON.stringify(snapshot) + '\n');
        await rename(path, join(target, 'manifest.json'));
    } while (!isDeepStrictEqual(snapshot, historicalManifest(target)));
    console.log('historical/manifest.json', snapshot.assets.length, 'assets');
} finally { await rm(staging, { recursive: true, force: true }); }
