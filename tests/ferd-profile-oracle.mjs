// Offline development oracle. Do not feed user documents into this runner.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { XmlDocument } from 'libxml2-wasm';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { JAR_HASH, VERSION } from '../tools/mustang.mjs';
import { originalProfileStage } from './ferd-profile-originals.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const ns = { svrl: 'http://purl.oclc.org/dsdl/svrl' };
const xslt2 = 'external/schematron/20100710-xslt2/';

function inspect(bytes) {
    if (bytes.toString() === 'XSD') return { status: 'xsd' };
    const doc = XmlDocument.fromBuffer(bytes);
    try {
        assert.ok(!doc.dtd && doc.get('/svrl:schematron-output', ns));
        const entries = doc.find('//svrl:fired-rule | //svrl:failed-assert | //svrl:successful-report', ns);
        let fired = 0, context;
        const issues = [];
        for (const node of entries) {
            const field = name => node.get('@' + name)?.content.trim() ?? '';
            if (node.name === 'fired-rule') {
                fired++;
                context = field('context');
                continue;
            }
            const kind = node.name === 'failed-assert' ? 'assert' : 'report';
            const flag = (field('flag') || field('role')).toLowerCase();
            const location = field('location');
            const message = node.get('svrl:text', ns)?.content.trim();
            assert.ok(location && message !== undefined && field('test'));
            assert.ok(['fatal', 'warning', ''].includes(flag), 'Unexpected reference severity ' + flag);
            issues.push({ kind, context, flag, location, message, test: field('test'), id: field('id') });
        }
        assert.ok(fired > 0, 'Empty reference report');
        return { status: issues.some(i => i.flag !== 'warning') ? 'invalid' : 'valid', fired, issues };
    } finally { doc.dispose(); }
}

export async function profileOracle(t, batches) {
    const jar = 'tools/kosit-validator-1.6.3.jar';
    const lock = JSON.parse(await readFile(join(root, 'rules/xrechnung/reference-lock.json')));
    assert.equal(sha256(await readFile(join(root, jar))), lock.files[jar]);
    const skeleton = await readPinnedZip(await readFile(join(root, 'tools/Mustang-CLI-' + VERSION + '.jar')),
        JAR_HASH, name => /(^|\/)iso_(svrl_for_xslt[12]|schematron_skeleton_for_(saxon|xslt1))\.xsl$/.test(name));
    const artifacts = join(root, '.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    const temp = await mkdtemp(join(artifacts, 'ferd-profiles-'));
    t.after(() => rm(temp, { recursive: true, force: true }));
    const folders = [], sources = [];
    for (const { profile, release, cases } of batches) {
        const original = await originalProfileStage(release, profile);
        const { kind, schema, sourceSha256, codeListSha256, sourceArchiveSha256 } = original;
        // Recreate only the schema index hash from the four original files.
        // Historical imports strip a BOM, the current bundle preserves it.
        const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: ['2.5.2', '2.6.0'].includes(release) });
        const schemas = Object.keys(original.schemas).sort().map(key => [key, decoder.decode(original.schemas[key])]);
        const schemaSha256 = sha256(JSON.stringify(Object.fromEntries(schemas)));
        sources.push({ kind, schema, schemaSha256, sourceSha256, codeListSha256, sourceArchiveSha256 });
        const dir = join(temp, profile + '-' + release);
        folders.push(dir);
        await mkdir(join(dir, 'inputs'), { recursive: true });
        await mkdir(join(dir, 'output'));
        const put = async (name, bytes) => {
            assert.match(name, /^[\w.-]+$/);
            assert.ok(bytes?.length);
            await writeFile(join(dir, name), bytes, { flag: 'wx' });
        };
        await put('entry', original.schema);
        for (const [file, bytes] of Object.entries(original.schemas)) await put(file, bytes);
        await put(original.codeUri, original.codes);
        if (original.kind === 'xslt') await put('rules.xsl', original.xslt);
        else {
            const modern = ['2.5', '2.5.1'].includes(release);
            const prefix = modern ? xslt2 : '';
            const imported = 'iso_schematron_skeleton_for_' + (modern ? 'saxon' : 'xslt1') + '.xsl';
            await put(imported, skeleton.get(prefix + imported));
            await put('iso.xsl', skeleton.get(prefix + 'iso_svrl_for_xslt' + (modern ? 2 : 1) + '.xsl'));
            await put('rules.sch', original.sch);
        }
        for (const [i, { bytes }] of cases.entries()) {
            assert.doesNotMatch(bytes.toString('utf8'), /<!DOCTYPE|<!ENTITY/i);
            await writeFile(join(dir, 'inputs', i + '.xml'), bytes);
        }
    }
    await promisify(execFile)('java', ['-Xmx1024m', '-Djavax.xml.accessExternalDTD=', '-Duser.language=en',
        '-cp', join(root, jar), join(root, 'tests/FerdProfileReference.java'), ...folders],
        { cwd: temp, timeout: 420000, maxBuffer: 8 * 1024 * 1024 });
    return async (batch, index) => ({
        ...sources[batch], ...inspect(await readFile(join(folders[batch], 'output', index + '.xml')))
    });
}
