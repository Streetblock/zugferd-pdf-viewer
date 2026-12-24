// Independent comparisons with the original KoSIT configuration ZIPs.
// The Java runtime and unmodified test suites are development inputs only.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator } from '../src/xml-validator/node.mjs';
import { assertXRechnungAssessment } from './kosit-assessment.mjs';
import { UBL_CONFIG_HASH } from '../src/xml-validator/ubl-profiles.mjs';
import { XR_ARCHIVES } from '../src/xml-validator/xrechnung-archives.mjs';
import { bundleHash, defaultBundle } from '../tools/kosit-bundle.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { inspectReport, jar, runKosit, severity, syntaxNames } from './kosit-oracle.mjs';
import { loadVariantSamples, sublineControls } from './kosit-variant-samples.mjs';
import { XR_ID } from './xrechnung-cases.mjs';
import { cvdFixture } from './xrechnung-cvd-cases.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function currentArchive() {
    const file = 'xrechnung-3.0.2-validator-configuration-2026-08-31.zip';
    const bundle = await readPinnedZip(await readFile(process.env.KOSIT_BUNDLE_ZIP ?? defaultBundle),
        bundleHash, name => name === file);
    assert.ok(bundle.has(file));
    return { version: '3.0', release: '3.0.2', date: '2026-08-31', profileId: XR_ID,
        sha256: UBL_CONFIG_HASH, bytes: bundle.get(file) };
}

async function extensionControls({ version, profileId }) {
    const prefix = version === '3.0' ? 'xeinkauf.de' : 'xoev-de';
    const id = profileId + '#conformant#urn:' + prefix + ':kosit:extension:xrechnung_' + version;
    const cases = [];
    const early = ['2.0', '2.1'].includes(version);
    for (const syntax of early ? ['ubl-invoice'] : ['ubl-invoice', 'cii']) {
        const cii = syntax === 'cii';
        const fixture = cii ? 'invoice-xrechnung.xml' : 'invoice-xrechnung-ubl.xml';
        const xml = (await readFile(join(root, 'tests/fixtures', fixture), 'utf8')).replace(XR_ID, id);
        const add = (name, value, status, findings) => cases.push({
            name: syntax + ' ' + name, bytes: Buffer.from(value), syntax, status, findings
        });
        add('valid', xml, 'valid');
        add('missing BT-10', xml.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, ''), 'invalid');
        const payable = cii ? '<ram:DuePayableAmount>' : '<cbc:PayableAmount currencyID="EUR">';
        add('XSD decimal', xml.replace(payable + '119.00', payable + 'abc'), 'invalid');
        add('unknown unit', xml.replace('unitCode="C62"', 'unitCode="INVALID"'), 'valid', { 'BR-CL-23': 'warning' });
        // Extension overrides differ both by edition (BR-CL-21) and by syntax (BR-CO-16).
        add('unknown item scheme', cii
            ? xml.replace('<ram:Name>Testleistung', '<ram:GlobalID schemeID="INVALID">1</ram:GlobalID><ram:Name>Testleistung')
            : xml.replace('<cac:ClassifiedTaxCategory>', '<cac:StandardItemIdentification><cbc:ID schemeID="INVALID">1</cbc:ID>'
                + '</cac:StandardItemIdentification><cac:ClassifiedTaxCategory>'),
            early ? 'valid' : 'invalid', early ? { 'BR-CL-21': 'warning' } : { 'BR-CL-21': 'info', 'BR-DEX-06': 'error' });
        const advisory = !cii && ['2.3', '3.0'].includes(version);
        add('wrong payable', xml.replace(payable + '119.00', payable + '120.00'), 'invalid',
            advisory ? { 'BR-CO-16': 'info', 'BR-DEX-09': 'error' } : { 'BR-CO-16': 'error' });
        if (!cii && version === '3.0') {
            const { subline, taxed } = sublineControls(xml);
            add('subline without tax category', subline, 'invalid', { 'UBL-CR-646': 'info', 'BR-DEX-03': 'error' });
            add('subline with tax category', taxed, 'valid', { 'UBL-CR-646': 'info' });
        }
    }
    return cases;
}

function cvdControls() {
    const cases = [];
    for (const syntax of Object.keys(syntaxNames)) {
        const cii = syntax === 'cii';
        const xml = cvdFixture(syntax);
        const block = (ram, cac) => {
            const tag = cii ? 'ram:' + ram : 'cac:' + cac;
            return xml.match(new RegExp('<' + tag + '>[\\s\\S]*?</' + tag + '>'))[0];
        };
        const category = block('DesignatedProductClassification', 'CommodityClassification');
        const attribute = block('ApplicableProductCharacteristic', 'AdditionalItemProperty');
        const add = (name, value, status, findings) => cases.push({
            name: syntax + ' ' + name, bytes: Buffer.from(value), syntax, status, findings
        });
        add('valid', xml, 'valid', { 'BR-CL-13': 'info' });
        add('missing contract', xml.replace(block('ContractReferencedDocument', 'ContractDocumentReference'), ''),
            'invalid', { 'BR-DE-CVD-01': 'error' });
        add('missing tender', xml.replace(block('AdditionalReferencedDocument', 'OriginatorDocumentReference'), ''),
            'invalid', { 'BR-DE-CVD-02': 'error' });
        add('no CVD item', xml.replace(category, '').replace(attribute, ''), 'invalid', { 'BR-DE-CVD-03': 'error' });
        add('unknown vehicle', xml.replace('>M2<', '>M4<'), 'invalid', { 'BR-DE-CVD-04': 'error' });
        add('unknown attribute value', xml.replace('>clean<', '>CLEAN<'), 'invalid', { 'BR-DE-CVD-05': 'error' });
        add('duplicate attribute', xml.replace(attribute, '$&$&'), 'invalid', { 'BR-DE-CVD-06-a': 'error' });
        add('duplicate category', xml.replace(category, '$&$&'), 'invalid', { 'BR-DE-CVD-06-b': 'error' });
        add('unknown additional list', xml.replace(category, category + category.replace('listID="CVD"', 'listID="UNKNOWN"')),
            'invalid', { 'BR-TMP-CVD-01': 'error', 'BR-CL-13': 'info' });
        // Keep the totals intact. Attributes on two different lines cannot
        // form one CVD pair, whereas a single complete pair suffices.
        const first = block('IncludedSupplyChainTradeLineItem', syntax === 'ubl-invoice' ? 'InvoiceLine' : 'CreditNoteLine');
        const second = first.replace(cii ? '<ram:LineID>1<' : '<cbc:ID>1<', cii ? '<ram:LineID>2<' : '<cbc:ID>2<')
            .replaceAll('>100.00<', '>0.00<');
        add('pair on one of two lines', xml.replace(first, first + second.replace(category, '').replace(attribute, '')),
            'valid', { 'BR-CL-13': 'info' });
        add('pair split across two lines', xml.replace(first, first.replace(category, '') + second.replace(attribute, '')),
            'invalid', { 'BR-DE-CVD-03': 'error', 'BR-DE-CVD-06-a': 'error', 'BR-DE-CVD-06-b': 'error' });
        add('missing BT-10', xml.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, ''),
            'invalid', { 'BR-DE-15': 'error' });
        add('XSD decimal', xml.replace('>119.00<', '>abc<'), 'invalid');
        if (syntax === 'ubl-invoice') {
            add('taxed subline', sublineControls(xml).taxed, 'invalid', { 'UBL-CR-646': 'error' });
        }
    }
    return cases;
}

async function compareVariant(t, title, versions, controls) {
    const variant = title.toLowerCase();
    const lock = JSON.parse(await readFile(join(root, 'rules/xrechnung/reference-lock.json')));
    assert.equal(sha256(await readFile(join(root, jar))), lock.files[jar]);
    const artifacts = join(root, '.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const archives = versions.map(version => XR_ARCHIVES[version]);
    archives.push(await currentArchive());
    for (const archive of archives) await t.test(archive.release + ' · ' + archive.date, async t => {
        const dir = await mkdtemp(join(artifacts, 'kosit-variant-'));
        t.after(() => rm(dir, { recursive: true, force: true }));
        const originals = await loadVariantSamples(archive.version, variant);
        assert.ok(originals, 'Missing KoSIT test suite for ' + archive.release);
        const cases = [...originals, ...await controls(archive)];
        assert.equal(new Set(cases.map(c => sha256(c.bytes))).size, cases.length, 'Unchanged control');
        const exit = await runKosit(dir, archive, cases);
        let rejected = 0;
        for (const [n, sample] of cases.entries()) await t.test(sample.name, async () => {
            const scenario = 'EN16931 XRechnung ' + title + ' (' + syntaxNames[sample.syntax] + ')';
            const doc = XmlDocument.fromBuffer(await readFile(join(dir, n + '-report.xml')));
            let expected;
            try { expected = inspectReport(doc, { ...sample, scenario }, archive); }
            finally { doc.dispose(); }
            if (!expected.accepted) rejected++;
            const invoiceReport = await validator.validateInvoice(sample.bytes);
            assertXRechnungAssessment(invoiceReport, expected.accepted, archive.version);
            const result = invoiceReport.xmlValidation;
            assert.equal(result.sourceSha256, sha256(sample.bytes));
            assert.equal(result.sourceArchiveSha256, archive.sha256);
            assert.equal(result.xrechnungVersion, archive.version);
            assert.equal(result.xrechnungRelease, archive.release);
            assert.equal(result.configurationDate, archive.date);
            assert.equal(result.xrechnungVariant, variant);
            assert.equal(result.scenario, scenario);
            assert.equal(result.syntax ?? 'cii', sample.syntax);
            assert.equal(result.status, expected.accepted ? 'valid' : 'invalid');
            assert.equal(result.status, sample.status ?? 'valid');
            for (const [rule, level] of Object.entries(sample.findings ?? {})) {
                assert.equal(result.issues.find(i => i.rule === rule)?.severity, level, rule);
            }
            assert.equal(result.xsd.status, expected.xsd === 'true' ? 'valid' : 'invalid');
            if (expected.xsd === 'true') {
                assert.deepEqual(result.customLevels, expected.levels);
                assert.deepEqual(result.schematron.stages.map(s => s.key), ['cen', 'xrechnung']);
                assert.deepEqual(result.issues.map(i => [i.layer, i.rule, severity(i.originalFlag), i.severity, i.location]).sort(),
                    expected.findings);
            }
        });
        assert.equal(exit, rejected, 'Unexpected KoSIT CLI exit code');
        t.diagnostic('Compared ' + cases.length + ' reports including ' + originals.length
            + ' KoSIT originals. Rejected by assessment: ' + rejected + '.');
    });
}

test('XRechnung Extension vs. independent KoSIT XML reports', { timeout: 600000 }, t =>
    compareVariant(t, 'Extension', ['2.0', '2.1', '2.2', '2.3'], extensionControls));

test('XRechnung CVD vs. independent KoSIT XML reports', { timeout: 180000 }, t =>
    compareVariant(t, 'CVD', [], cvdControls));
