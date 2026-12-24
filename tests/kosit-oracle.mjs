// Offline development oracle. Run only on pinned archives and project fixtures.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archives = process.env.KOSIT_HISTORICAL_DIR ?? join(root, '../Referenzen/KoSIT');
export const jar = 'tools/kosit-validator-1.6.3.jar';
const ns = { r: 'http://www.xoev.de/de/validator/varl/1', s: 'http://www.xoev.de/de/validator/framework/1/scenarios' };
export const syntaxNames = { cii: 'CII', 'ubl-invoice': 'UBL Invoice', 'ubl-creditnote': 'UBL CreditNote' };
export const severity = level => ({ information: 'info', fatal: 'error' })[level] ?? level;

export async function runKosit(dir, archive, cases) {
    // The pinned ZIP supplies the original, unmodified report and validation XSLTs.
    const files = await readPinnedZip(archive.bytes ?? await readFile(join(archives, archive.file)), archive.sha256,
        name => name === 'scenarios.xml' || name.startsWith('resources/'));
    for (const [name, data] of files) {
        assert.ok(name.split('/').every(part => /^[\w.-]+$/.test(part) && !['.', '..'].includes(part)));
        await mkdir(dirname(join(dir, name)), { recursive: true });
        await writeFile(join(dir, name), data, { flag: 'wx' });
    }
    return runConfiguredKosit(dir, cases, dir);
}

// Reuse the pinned offline installation. A separate copy of the large
// original bundle is optional for the CIUS and identifier controls.
export async function installedKosit() {
    const config = join(root, '.test-artifacts/kosit-config');
    const lock = JSON.parse(await readFile(join(root, 'rules/xrechnung/reference-lock.json')));
    for (const [name, hash] of Object.entries(lock.files)) {
        assert.equal(sha256(await readFile(join(root, name))), hash, 'Reference file changed: ' + name);
    }
    const { sourceFiles } = JSON.parse(await readFile(join(root, 'rules/xrechnung-ubl/manifest.json')));
    assert.equal(Object.keys(sourceFiles).length, 19, 'Expected 16 UBL schemas, two stylesheets and the scenario file');
    for (const [name, hash] of Object.entries(sourceFiles)) {
        assert.equal(sha256(await readFile(join(config, name))), hash, 'UBL reference file changed: ' + name);
    }
    const { archiveSha256 } = JSON.parse(await readFile(join(root, 'rules/xrechnung/source-lock.json')));
    const archive = { version: '3.0', release: '3.0.2', date: lock.configuration.slice(1), sha256: archiveSha256 };
    return { config, archive, run: (dir, cases) => runConfiguredKosit(dir, cases, config) };
}

async function runConfiguredKosit(dir, cases, config) {
    const inputs = [];
    for (const [n, { bytes }] of cases.entries()) {
        const file = join(dir, n + '.xml');
        await writeFile(file, bytes, { flag: 'wx' });
        inputs.push(file);
    }
    try {
        await promisify(execFile)('java', ['-Xmx512m', '-jar', join(root, jar), '-s', join(config, 'scenarios.xml'),
            '-r', config, '-o', dir, ...inputs], { cwd: dir, timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
        return 0;
    } catch (error) {
        if (!Number.isInteger(error.code) || error.code < 1 || error.code > cases.length) throw error;
        return error.code;
    }
}

export function inspectReport(doc, sample, archive) {
    const hash = doc.get('/r:report/r:documentIdentification/r:documentHash', ns);
    assert.equal(hash.get('r:hashAlgorithm', ns).content, 'SHA-256');
    assert.equal(hash.get('r:hashValue', ns).content, Buffer.from(sha256(sample.bytes), 'hex').toString('base64'));
    const matches = doc.find('/r:report/r:scenarioMatched/s:scenario', ns);
    if (sample.scenario === null) {
        assert.equal(matches.length, 0);
        assert.equal(doc.find('/r:report/r:assessment/r:reject', ns).length, 1);
        assert.equal(doc.find('/r:report/r:assessment/r:accept', ns).length, 0);
        return { accepted: false, matched: false };
    }
    assert.equal(matches.length, 1);
    const scenario = matches[0];
    const legacy = archive.version.startsWith('1.');
    const scenarioName = sample.scenario ?? (legacy ? 'EN16931 CIUS' : 'EN16931') + ' XRechnung (' + syntaxNames[sample.syntax] + ')';
    assert.equal(scenario.get('s:name', ns).content, scenarioName);
    const decision = doc.find('/r:report/r:assessment/r:accept | /r:report/r:assessment/r:reject', ns);
    assert.equal(decision.length, 1);
    const accepted = !!doc.get('/r:report/r:assessment/r:accept', ns);
    // In 1.1 and 1.2 there is no acceptMatch. KoSIT CLI counts the raw
    // report validity (including warnings) even when the XML assessment
    // accepts the invoice. Preserve and test both independent signals.
    const raw = doc.get('/r:report/@valid', ns).content;
    assert.ok(['true', 'false'].includes(raw));
    assert.equal(scenario.get('s:acceptMatch', ns)?.content, legacy ? undefined : '/rep:report/rep:assessment[1]/rep:accept[1]');
    const levels = Object.fromEntries(scenario.find('s:createReport/s:customLevel', ns)
        .map(n => [n.content, severity(n.get('@level').content)]));
    const steps = doc.find('/r:report/r:scenarioMatched/r:validationStepResult', ns);
    const xsd = steps.find(s => s.get('@id').content === 'val-xsd').get('@valid').content;
    assert.ok(['true', 'false'].includes(xsd));
    const stages = steps.filter(s => s.get('@id').content.startsWith('val-sch.'));
    const stageIds = scenarioName.startsWith('EN16931 (') ? ['val-sch.1'] : ['val-sch.1', 'val-sch.2'];
    assert.deepEqual(stages.map(s => s.get('@id').content), xsd === 'true' ? stageIds : []);
    const findings = stages.flatMap((stage, i) => stage.find('r:message', ns).map(m => {
        const rule = m.get('@code').content;
        const level = severity(m.get('@level').content);
        return [i ? 'xrechnung' : 'cen', rule, level, levels[rule] ?? level, m.get('@xpathLocation').content];
    })).sort();
    return { accepted, cliAccepted: legacy ? raw === 'true' : accepted, xsd, levels, findings };
}
