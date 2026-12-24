// Opt-in development test only: never imported by the viewer or npm test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { installedKosit } from './kosit-oracle.mjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { JSDOM } from 'jsdom';
import { assessGermanVat, assessPlausibility, createValidator } from '../src/xml-validator/node.mjs';
import { assertXRechnungAssessment, kositMetadata } from './kosit-assessment.mjs';
import { ublKositCases } from './kosit-ubl-cases.mjs';
import { xrechnungCases } from './xrechnung-cases.mjs';
import { loadKositSamples, loadKositUblSamples } from './kosit-samples.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

const scenarios = {
    cii: 'EN16931 XRechnung (CII)',
    'ubl-invoice': 'EN16931 XRechnung (UBL Invoice)',
    'ubl-creditnote': 'EN16931 XRechnung (UBL CreditNote)',
};

test('XRechnung CII and UBL results, rule IDs, levels and locations match pinned KoSIT', { timeout: 180000 }, async t => {
    const artifacts = path.join(root, '.test-artifacts');
    const { config, archive, run } = await installedKosit();
    const checkMetadata = await kositMetadata(config, archive);
    await mkdir(artifacts, { recursive: true });
    const dir = await mkdtemp(path.join(artifacts, 'kosit-test-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const xml = await readFile(new URL('fixtures/invoice-xrechnung.xml', import.meta.url), 'utf8');
    const cases = xrechnungCases.filter(c => c.status !== 'unsupported')
        .map(c => ({ name: c.name, status: c.status, bytes: Buffer.from(c.edit(xml)), syntax: 'cii' }));
    for (const kind of ['invoice', 'creditnote']) {
        const fixture = await readFile(new URL('fixtures/' + kind + '-xrechnung-ubl.xml', import.meta.url), 'utf8');
        cases.push(...ublKositCases(fixture, 'ubl-' + kind));
    }
    const originals = { cii: await loadKositSamples(), 'ubl-invoice': await loadKositUblSamples() };
    for (const [syntax, samples] of Object.entries(originals)) {
        if (samples) cases.push(...samples.map(c => ({ ...c, syntax })));
        else await t.test('Official XRechnung CIUS samples: ' + syntax, {
            skip: 'Bundle not found. Set KOSIT_TESTSUITE_ZIP to the XRechnung 3.0.2 bundle or test suite from 2026-08-31.',
        }, () => {});
    }
    if (originals.cii && originals['ubl-invoice']) await t.test('German VAT evidence agrees across all 39 CII/UBL pairs', async () => {
        // This is a viewer consistency check. KoSIT does not certify VAT compliance.
        const paired = new Map(originals['ubl-invoice'].map(c => [c.name, c.bytes]));
        for (const { name, bytes } of originals.cii) {
            const peer = name.replace(/_uncefact\.xml$/, '_ubl.xml');
            assert.ok(paired.has(peer), 'Missing UBL counterpart: ' + peer);
            const cii = await assessGermanVat(bytes);
            const ubl = await assessGermanVat(paired.get(peer));
            assert.equal(cii.scope, 'domestic', name);
            assert.equal(ubl.scope, cii.scope, name);
            assert.ok(cii.checks.length > 0, name);
            assert.equal(ubl.status, cii.status, name);
            assert.deepEqual(ubl.checks, cii.checks, name);
            paired.delete(peer);
        }
        assert.equal(paired.size, 0);
    });
    if (originals.cii && originals['ubl-invoice']) await t.test('Commercial findings agree across all 39 CII/UBL pairs', async () => {
        const paired = new Map(originals['ubl-invoice'].map(c => [c.name, c.bytes]));
        const expected = {
            '03.01a-INVOICE': [['line-amount', '-0.01']],
            '03.04a-INVOICE': [['line-amount', '0.01'], ['line-amount', '0.01']],
            '03.05a-INVOICE': [['line-amount', '0.01']],
            '01.06_minimal_test': [['vat-amount', '0.01']]
        };
        for (const { name, bytes } of originals.cii) {
            const peer = name.replace(/_uncefact\.xml$/, '_ubl.xml');
            const cii = await assessPlausibility(bytes);
            const ubl = await assessPlausibility(paired.get(peer));
            assert.ok(cii.checked && ubl.checked, name);
            assert.deepEqual(cii.findings, ubl.findings, name);
            const key = path.basename(name, '_uncefact.xml');
            assert.deepEqual(cii.findings.map(f => [f.id, f.difference]), expected[key] ?? [], key);
        }
    });
    const exitCode = await run(dir, cases);
    const validator = await createValidator(); t.after(() => validator.dispose());
    const ns = 'http://www.xoev.de/de/validator/varl/1';
    const scenarioNS = 'http://www.xoev.de/de/validator/framework/1/scenarios';
    const severity = node => node.getAttribute('level').replace('information', 'info');
    let rejected = 0;
    const rejectedSamples = { cii: 0, 'ubl-invoice': 0 };
    for (const [n, c] of cases.entries()) await t.test(c.name, async () => {
        const bytes = c.bytes;
        const invoice = await validator.validateInvoice(bytes);
        const r = invoice.xmlValidation;
        assert.equal(r.sourceSha256, digest(bytes));
        if (c.syntax !== 'cii') {
            assert.equal(r.syntax, c.syntax);
            assert.equal(r.profile, 'XRechnung 3.0 (UBL)');
        }
        const dom = new JSDOM(await readFile(path.join(dir, n + '-report.xml'), 'utf8'), { contentType: 'application/xml' });
        try {
            const d = dom.window.document;
            const nodes = name => [...d.getElementsByTagNameNS(ns, name)];
            assert.equal(nodes('hashValue')[0].textContent, createHash('sha256').update(bytes).digest('base64'));
            // KoSIT has distinct CIUS overrides even for the two UBL syntaxes.
            const matched = d.getElementsByTagNameNS(scenarioNS, 'scenario');
            assert.equal(matched.length, 1);
            assert.equal(matched[0].getElementsByTagNameNS(scenarioNS, 'name')[0].textContent, scenarios[c.syntax]);
            await checkMetadata(r, c.syntax, scenarios[c.syntax]);
            const levels = Object.fromEntries([...matched[0].getElementsByTagNameNS(scenarioNS, 'customLevel')]
                .map(item => [item.textContent, severity(item)]));
            const accepted = nodes('accept').length;
            assert.equal(accepted + nodes('reject').length, 1, 'Expected exactly one KoSIT decision');
            assertXRechnungAssessment(invoice, accepted === 1, '3.0');
            if (!accepted) rejected++;
            if (!accepted && !c.status) rejectedSamples[c.syntax]++;
            if (c.status) assert.equal(r.status, c.status);
            if (c.rule) assert.ok(r.issues.some(i => i.rule === c.rule && i.severity === (c.severity || 'error')),
                'Expected finding ' + c.rule);
            assert.equal(r.status, accepted ? 'valid' : 'invalid');
            const steps = nodes('validationStepResult');
            const schemaValid = steps.find(s => s.getAttribute('id') === 'val-xsd').getAttribute('valid');
            assert.ok(['true', 'false'].includes(schemaValid));
            assert.equal(r.xsd.status, schemaValid === 'true' ? 'valid' : 'invalid');
            if (r.xsd.status === 'valid') {
                assert.deepEqual(r.customLevels, levels);
                assert.deepEqual(r.schematron.stages.map(s => s.key), ['cen', 'xrechnung']);
                // KoSIT reports the original flag as a level, then applies the
                // scenario's custom levels to decide whether to accept the file.
                const original = flag => ({ fatal: 'error', information: 'info' })[flag] ?? flag;
                const actual = r.issues.map(i => [i.layer, i.rule, original(i.originalFlag), i.severity, i.location]).sort();
                const schematron = steps.filter(s => s.getAttribute('id').startsWith('val-sch.'));
                assert.deepEqual(schematron.map(s => s.getAttribute('id')).sort(), ['val-sch.1', 'val-sch.2']);
                const expected = schematron.flatMap(s =>
                    [...s.getElementsByTagNameNS(ns, 'message')].map(m => [s.getAttribute('id') === 'val-sch.1' ? 'cen' : 'xrechnung',
                        m.getAttribute('code'), severity(m), levels[m.getAttribute('code')] || severity(m),
                        m.getAttribute('xpathLocation')])).sort();
                assert.deepEqual(actual, expected);
            }
        } finally { dom.window.close(); }
    });
    assert.equal(exitCode, rejected, 'KoSIT process exit code must match the number of rejected documents');
    t.diagnostic(`KoSIT rejected ${rejected} of ${cases.length} documents.`);
    for (const [syntax, samples] of Object.entries(originals)) {
        if (samples) t.diagnostic(`Official ${syntax} CIUS samples: ${samples.length - rejectedSamples[syntax]} accepted, ${rejectedSamples[syntax]} rejected.`);
    }
});
