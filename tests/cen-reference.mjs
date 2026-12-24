// Development reference only. Run original stylesheets with SaxonJ from the
// pinned standalone KoSIT JAR, without its scenarios, SEFs or severity overrides.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';
import { historicalArchives, profileFiles } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archiveDir = process.env.FERD_HISTORICAL_DIR ?? join(root, '..', 'Referenzen', 'FeRD');
const euZip = process.env.CEN_CII_ZIP ?? join(root, '..', 'Referenzen', 'EU', 'en16931-cii-1.3.17.zip');
const euHash = 'e5f3235824b6b38454b1d54cf3f14e01efb5b33971fbefc4e64997d0ef619e89';
const stylesheet = 'EN16931-CII-validation.xslt';
const svrl = 'http://purl.oclc.org/dsdl/svrl';

export async function euPackage() {
    const files = await readPinnedZip(await readFile(euZip), euHash);
    const xslt = files.get('xslt/' + stylesheet);
    assert.equal(sha256(xslt), '0757f07909938b1b297b8356ab7b66406c89f1b342325385d6a2def998c817f0');
    const examples = new Map([...files].filter(([name]) => /^examples\/[^/]+\.xml$/.test(name))
        .map(([name, bytes]) => [name.slice('examples/'.length, -4), bytes]));
    assert.equal(examples.size, 15);
    return { xslt, examples };
}

// Read the *original* CEN stage for 2.1 / 2.1.1 / 2.2, or the original FeRD
// profile XSLT for editions shipped as XSLT. Never substitute the uncorrected
// 2.5/2.5.1 XSLT for the .sch used in those editions.
export async function originalStage(release) {
    const archive = historicalArchives[release];
    if (archive) {
        const { folder, ruleFile, codeFile, codeUri = codeFile } = profileFiles(release, 'EN16931');
        const files = await readPinnedZip(await readFile(join(archiveDir, archive.file)), archive.hash,
            name => name.startsWith(folder));
        if (archive.cen) {
            const xslt = files.get(folder + stylesheet);
            assert.equal(sha256(xslt), archive.cen.hash);
            return { xslt };
        }
        assert.ok(archive.facturX && !archive.schematron);
        // 2.3 references an unversioned URI for its versioned code list.
        return { xslt: files.get(folder + ruleFile), codeUri, codes: files.get(folder + codeFile) };
    }
    const dir = join(root, 'rules', release === '2.5.2' ? 'en16931' : 'en16931-260');
    const lock = JSON.parse(await readFile(join(dir, 'source-lock.json')));
    assert.equal(lock.release, release);
    const original = async name => {
        const bytes = await readFile(join(dir, 'source', name));
        assert.equal(sha256(bytes), lock.sourceFiles['source/' + name]);
        return bytes;
    };
    const codeUri = 'FACTUR-X_EN16931_codedb.xml';
    return { xslt: await original('FACTUR-X_EN16931.xslt'), codeUri, codes: await original(codeUri) };
}

function findings(bytes) {
    const dom = new JSDOM(bytes, { contentType: 'application/xml' });
    try {
        const root = dom.window.document.documentElement;
        assert.equal(root.namespaceURI, svrl);
        assert.equal(root.localName, 'schematron-output');
        const fired = root.getElementsByTagNameNS(svrl, 'fired-rule').length;
        assert.ok(fired > 0, 'Empty reference report');
        const issues = [];
        for (const node of root.getElementsByTagNameNS(svrl, '*')) {
            if (!['failed-assert', 'successful-report'].includes(node.localName)) continue;
            const id = node.getAttribute('id');
            const flag = node.getAttribute('flag') || node.getAttribute('role') || '';
            const location = node.getAttribute('location');
            const message = node.getElementsByTagNameNS(svrl, 'text')[0]?.textContent.trim();
            assert.ok(location && message);
            assert.ok(['fatal', 'warning', ''].includes(flag), 'Unexpected reference severity ' + flag);
            issues.push({ id, flag, location, message });
        }
        return { fired, issues };
    } finally { dom.window.close(); }
}

export async function referenceRunner(t, cases) {
    const jar = 'tools/kosit-validator-1.6.3.jar';
    const lock = JSON.parse(await readFile(join(root, 'rules/xrechnung/reference-lock.json')));
    assert.equal(sha256(await readFile(join(root, jar))), lock.files[jar]);
    const artifacts = join(root, '.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    const dir = await mkdtemp(join(artifacts, 'cen-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const input = join(dir, 'input');
    await mkdir(input);
    // Only pinned EU examples and generated test data. Invoice names never
    // become paths. Every processor sees exactly the same bytes.
    for (const [i, { bytes }] of cases.entries()) {
        assert.doesNotMatch(bytes.toString('utf8'), /<!DOCTYPE|<!ENTITY/i);
        await writeFile(join(input, i + '.xml'), bytes);
    }
    return async ({ xslt, codeUri, codes }) => {
        const folder = await mkdtemp(join(dir, 'stage-'));
        const output = join(folder, 'output');
        await mkdir(output);
        const style = join(folder, 'validation.xslt');
        await writeFile(style, xslt);
        if (codeUri) {
            assert.match(codeUri, /^[\w.-]+_codedb\.xml$/);
            await writeFile(join(folder, codeUri), codes);
        }
        await promisify(execFile)('java', ['-Xmx512m', '-Djavax.xml.accessExternalDTD=',
            '-Djavax.xml.accessExternalSchema=', '-Djavax.xml.accessExternalStylesheet=' + (codeUri ? 'file' : ''),
            '-cp', join(root, jar), 'net.sf.saxon.Transform', '-ext:off', '-dtd:off', '-xi:off',
            '-s:' + input, '-xsl:' + style, '-o:' + output], { cwd: folder, timeout: 90000 });
        const reports = new Map();
        for (const [i, { id }] of cases.entries()) {
            reports.set(id, findings(await readFile(join(output, i + '.xml'))));
        }
        return reports;
    };
}
