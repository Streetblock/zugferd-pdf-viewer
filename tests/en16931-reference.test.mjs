// Two independent development references. KoSIT supplies XSD and its
// general EN 1.3.16 scenarios. SaxonJ runs the unmodified EU 1.3.17 XSLTs.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator } from '../src/xml-validator/node.mjs';
import { UBL_CONFIG_HASH } from '../src/xml-validator/ubl-profiles.mjs';
import { bundleHash, defaultBundle } from '../tools/kosit-bundle.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { referenceRunner } from './cen-reference.mjs';
import { enId, en16931Controls, loadEn16931Samples } from './en16931-samples.mjs';
import { inspectReport, jar, runKosit, severity, syntaxNames } from './kosit-oracle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function kositReports(t, cases) {
    const lock = JSON.parse(await readFile(join(root, 'rules/xrechnung/reference-lock.json')));
    assert.equal(sha256(await readFile(join(root, jar))), lock.files[jar]);
    const file = 'xrechnung-3.0.2-validator-configuration-2026-08-31.zip';
    const bundle = await readPinnedZip(await readFile(process.env.KOSIT_BUNDLE_ZIP ?? defaultBundle),
        bundleHash, name => name === file);
    const archive = { version: '3.0', sha256: UBL_CONFIG_HASH, bytes: bundle.get(file) };
    const artifacts = join(root, '.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    const dir = await mkdtemp(join(artifacts, 'en-kosit-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const exit = await runKosit(dir, archive, cases);
    const reports = new Map();
    for (const [i, sample] of cases.entries()) {
        const doc = XmlDocument.fromBuffer(await readFile(join(dir, i + '-report.xml')));
        try { reports.set(sample.id, inspectReport(doc, sample, archive)); }
        finally { doc.dispose(); }
    }
    assert.equal(exit, [...reports.values()].filter(r => !r.accepted).length, 'KoSIT CLI rejection count');
    return reports;
}

async function euReports(t, cases) {
    const reports = new Map();
    for (const cii of [true, false]) {
        // XSD-invalid decimal strings would cause an XSLT cast exception.
        // Include all 32 originals, even those with foreign BT-24 values.
        const inputs = cases.filter(s => !s.xsdError && (s.syntax === 'cii') === cii);
        const run = await referenceRunner(t, inputs);
        const batch = await run({ xslt: inputs.find(s => s.xslt).xslt });
        for (const [id, report] of batch) reports.set(id, report);
    }
    assert.equal(reports.size, cases.length - 3);
    return reports;
}

function checkEnvelope(report, sample, version, status) {
    assert.equal(report.sourceSha256, sha256(sample.bytes));
    assert.equal(report.profileId, sample.profileId);
    assert.equal(report.status, status, JSON.stringify(report.issues));
    if (status === 'unsupported') {
        assert.equal(report.xsd.status, 'not-checked');
        assert.equal(report.schematron.fired, 0);
        return;
    }
    assert.equal(report.cenVersion, version);
    assert.equal(report.syntax, sample.syntax);
    assert.equal(report.scenario, sample.scenario);
    assert.equal(report.xsd.status, sample.xsdError ? 'invalid' : 'valid');
    if (sample.xsdError) {
        assert.equal(report.schematron.fired, 0);
        assert.equal(report.schematron.status, 'not-checked');
        assert.ok(report.issues.some(i => i.rule === 'XSD'));
        return;
    }
    assert.deepEqual(report.customLevels, {});
    assert.deepEqual(report.schematron.stages.map(s => s.key), ['cen']);
    assert.equal(report.schematron.status, status);
    assert.equal(report.schematron.stages[0].status, status);
    assert.equal(report.schematron.stages[0].fired, report.schematron.fired);
    assert.ok(report.schematron.fired > 0);
    if (sample.warning) assert.ok(report.issues.some(i => i.rule === sample.warning && i.severity === 'warning'));
}

test('Standalone CII and UBL EN 16931 vs. KoSIT 1.3.16 and EU 1.3.17 in SaxonJ', { timeout: 420000 }, async t => {
    const cases = [...await loadEn16931Samples(), ...await en16931Controls()].map(s => ({
        ...s, scenario: s.profileId === enId ? 'EN16931 (' + syntaxNames[s.syntax] + ')' : null
    }));
    assert.equal(cases.length, 95);
    assert.equal(new Set(cases.map(s => s.id)).size, cases.length);
    const kosit = await kositReports(t, cases);
    const eu = await euReports(t, cases);
    const validator = await createValidator();
    t.after(() => validator.dispose());
    for (const sample of cases) await t.test(sample.id, async () => {
        const old = kosit.get(sample.id), current = eu.get(sample.id);
        const previous = await validator.validateEn16931(sample.bytes, { cenVersion: '1.3.16' });
        const latest = await validator.validateEn16931(sample.bytes);
        // Keep the European decision independent of FeRD and of whichever
        // optional historical archives the developer has locally installed.
        const invoice = await validator.validateInvoice(sample.bytes, { history: 'off' });
        const european = invoice.assessment.layers.find(layer => layer.id === 'en16931');
        assert.equal(invoice.xmlSha256, sha256(sample.bytes));
        assert.equal(invoice.germanVat.sourceSha256, invoice.xmlSha256);
        assert.equal(invoice.summary.status, invoice.assessment.status);
        if (!sample.scenario) {
            assert.equal(european, undefined);
            assert.notEqual(invoice.summary.status, 'pass');
            // SaxonJ checks business rules without enforcing the dispatch
            // policy. Its silence cannot confirm a Peppol or ZUGFeRD 1 profile.
            assert.equal(old.matched, false);
            assert.deepEqual(current.issues, []);
            checkEnvelope(previous, sample, '1.3.16', 'unsupported');
            checkEnvelope(latest, sample, '1.3.17', 'unsupported');
            return;
        }

        const expectedStatus = latest.status === 'valid' ? 'pass' : 'fail';
        assert.equal(european.status, expectedStatus);
        assert.equal(invoice.summary.status, expectedStatus);
        assert.equal(old.xsd, sample.xsdError ? 'false' : 'true');
        assert.equal(old.accepted, !sample.xsdError && !(sample.previousFatal ?? sample.fatal)?.length);
        checkEnvelope(previous, sample, '1.3.16', old.accepted ? 'valid' : 'invalid');
        if (sample.xsdError) {
            checkEnvelope(latest, sample, '1.3.17', 'invalid');
            return;
        }
        assert.deepEqual(old.levels, {});
        assert.deepEqual(previous.issues.map(i => [i.layer, i.rule, severity(i.originalFlag), i.severity, i.location]).sort(),
            old.findings);
        const errors = items => [...new Set(items.filter(i => i.severity === 'error').map(i => i.rule))].sort();
        assert.deepEqual(errors(previous.issues), [...(sample.previousFatal ?? sample.fatal ?? [])].sort());

        const expected = current.issues.map(i => ['cen', i.id, i.flag, severity(i.flag), i.location, i.message]);
        const accepted = !expected.some(i => i[3] === 'error');
        checkEnvelope(latest, sample, '1.3.17', accepted ? 'valid' : 'invalid');
        assert.equal(latest.schematron.fired, current.fired);
        assert.deepEqual(latest.issues.map(i => [i.layer, i.rule, i.originalFlag, i.severity, i.location, i.message]), expected);
        assert.deepEqual(errors(latest.issues), [...(sample.fatal ?? [])].sort());
        assert.equal(accepted !== old.accepted, !!sample.previousFatal, 'Unexpected change between CEN releases');
    });
    t.diagnostic('32 EU originals and 63 controls. 90 EN scenarios, 5 unrelated identifiers and 6 expected code-list changes.');
});
