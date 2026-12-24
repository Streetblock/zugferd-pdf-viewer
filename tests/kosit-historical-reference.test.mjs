// Offline development oracle. Run only on pinned archives and project fixtures.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator } from '../src/xml-validator/node.mjs';
import { assertXRechnungAssessment, kositMetadata } from './kosit-assessment.mjs';
import { XR_ARCHIVES } from '../src/xml-validator/xrechnung-archives.mjs';
import { sha256 } from '../tools/pinned-zip.mjs';
import { loadHistoricalSamples, loadLegacyEnSamples } from './kosit-historical-samples.mjs';
import { loadFerdXRechnungen } from './kosit-ferd-samples.mjs';
import { XR_ID } from './xrechnung-cases.mjs';
import { inspectReport, jar, runKosit, severity, syntaxNames } from './kosit-oracle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function controls({ version, profileId }) {
    const cases = [];
    for (const syntax of Object.keys(syntaxNames)) {
        const fixture = { cii: 'invoice-xrechnung', 'ubl-invoice': 'invoice-xrechnung-ubl',
            'ubl-creditnote': 'creditnote-xrechnung-ubl' }[syntax];
        const xml = (await readFile(join(root, 'tests/fixtures', fixture + '.xml'), 'utf8')).replace(XR_ID, profileId);
        const add = (name, value, status) => cases.push({ name: syntax + ' ' + name, bytes: Buffer.from(value), syntax, status });
        add('valid', xml, 'valid');
        add('missing BT-10', xml.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, ''), 'invalid');
        const total = syntax === 'cii' ? '<ram:GrandTotalAmount>' : '<cbc:TaxInclusiveAmount currencyID="EUR">';
        add('wrong total', xml.replace(total + '119.00', total + '120.00'), 'invalid');
        add('XSD decimal', xml.replace(total + '119.00', total + 'abc'), 'invalid');
        // BR-CL-23 is absent for some 1.x syntaxes and downgraded in others.
        add('unit code', xml.replace('unitCode="C62"', 'unitCode="INVALID"'), 'valid');
        // A lossy integer cast in SaxonJS can turn a valid IBAN into a
        // BR-DE-19 warning. Compare the actual warning, not just acceptance.
        add('invalid IBAN checksum', xml.replace('DE02100100100006820101', 'DE03100100100006820101'), 'valid');
        add('long IBAN with letters', xml.replace('DE02100100100006820101', 'MT84MALT011000012345MTLCAST001S'), 'valid');
        if (version === '1.1') {
            add('explicit 1.1 cen.eu', xml.replace(profileId, 'urn:cen.eu:en16931:2017:xoev-de:kosit:standard:xrechnung_1.1'), 'valid');
            add('explicit 1.1 compliant', xml.replace(profileId,
                'urn:cen.eu:en16931:2017#compliant#urn:xoev-de:kosit:standard:xrechnung_1.1'), 'valid');
        }
    }
    assert.equal(new Set(cases.map(c => sha256(c.bytes))).size, cases.length, 'Unchanged control');
    return cases;
}

test('Historical XRechnung CIUS vs. original KoSIT XML reports', { timeout: 900000 }, async t => {
    const lock = JSON.parse(await readFile(join(root, 'rules/xrechnung/reference-lock.json')));
    assert.equal(sha256(await readFile(join(root, jar))), lock.files[jar]);
    const artifacts = join(root, '.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    assert.deepEqual(Object.keys(XR_ARCHIVES).sort(), ['1.1', '1.2', '2.0', '2.1', '2.2', '2.3']);
    for (const archive of Object.values(XR_ARCHIVES)) await t.test(archive.release + ' · ' + archive.date, async t => {
        const dir = await mkdtemp(join(artifacts, 'kosit-history-'));
        t.after(() => rm(dir, { recursive: true, force: true }));
        const originals = await loadHistoricalSamples(archive.version);
        if (!originals && archive.version !== '1.1') await t.test('Official CIUS examples', {
            skip: 'Set KOSIT_HISTORICAL_SAMPLES_DIR to the directory containing the historical test suites.'
        }, () => {});
        const ferd = await loadFerdXRechnungen(t, archive.version);
        const cases = [...await controls(archive), ...(originals ?? []), ...ferd];
        const exit = await runKosit(dir, archive, cases);
        const checkMetadata = await kositMetadata(dir, archive);
        const validator = await createValidator();
        t.after(() => validator.dispose());
        let rejected = 0, cliRejected = 0;
        for (const [n, sample] of cases.entries()) await t.test(sample.name, async () => {
            const doc = XmlDocument.fromBuffer(await readFile(join(dir, n + '-report.xml')));
            let expected, scenario;
            try {
                expected = inspectReport(doc, sample, archive);
                scenario = doc.get('//s:scenario/s:name', { s: 'http://www.xoev.de/de/validator/framework/1/scenarios' }).content;
            }
            finally { doc.dispose(); }
            if (!expected.accepted) rejected++;
            if (!expected.cliAccepted) cliRejected++;
            const invoiceReport = await validator.validateInvoice(sample.bytes);
            assertXRechnungAssessment(invoiceReport, expected.accepted, archive.version);
            const result = invoiceReport.xmlValidation;
            assert.equal(result.sourceSha256, sha256(sample.bytes));
            await checkMetadata(result, sample.syntax, scenario);
            assert.equal(result.historical, true);
            assert.equal(result.syntax ?? 'cii', sample.syntax);
            assert.equal(result.status, expected.accepted ? 'valid' : 'invalid');
            assert.equal(result.status, sample.status ?? 'valid');
            if (sample.typeLevel) {
                const invoice = XmlDocument.fromBuffer(sample.bytes);
                try {
                    const bt3 = invoice.get('/rsm:CrossIndustryInvoice/rsm:ExchangedDocument/ram:TypeCode', {
                        rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
                        ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100'
                    });
                    assert.equal(bt3.content, '877');
                } finally { invoice.dispose(); }
                assert.equal(result.issues.find(i => i.rule === 'BR-CL-01').severity, sample.typeLevel);
            }
            assert.equal(result.xsd.status, expected.xsd === 'true' ? 'valid' : 'invalid');
            if (expected.xsd === 'true') {
                assert.deepEqual(result.customLevels, expected.levels);
                assert.deepEqual(result.schematron.stages.map(s => s.key), ['cen', 'xrechnung']);
                assert.deepEqual(result.issues.map(i => [i.layer, i.rule, severity(i.originalFlag), i.severity, i.location]).sort(),
                    expected.findings);
            }
        });
        assert.equal(exit, cliRejected, 'Unexpected KoSIT CLI exit code');
        t.diagnostic('Compared ' + cases.length + ' reports including ' + (originals?.length ?? 0)
            + ' KoSIT and ' + ferd.length + ' FeRD originals. Rejected by assessment: ' + rejected + ', by CLI: ' + cliRejected + '.');
    });
});

// These are generic EN 16931 controls from the 2018 configuration repository.
// Their BT-24 has no CIUS version. Never feed them to a guessed 1.1 scenario.
test('The seven generic EN samples in the KoSIT 1.1 sources do not identify XRechnung', async t => {
    const samples = await loadLegacyEnSamples();
    if (!samples) return t.skip('Optional 2018 KoSIT configuration source ZIP unavailable');
    const validator = await createValidator();
    t.after(() => validator.dispose());
    // These are generic EN inputs from 2018, not XRechnung 1.1 scenarios.
    // Two pass today's EN rules, the others fail in XSD or Schematron.
    const expected = { cii001: 'BR-S-08', ubl001: null, ubl002: 'BR-06', ubl003: 'BR-09',
        ubl004: null, ubl005: 'XSD', ubl008: 'BR-S-01' };
    for (const sample of samples) {
        const report = await validator.validateXml(sample.bytes, { release: 'both', includeEn16931: true });
        assert.equal(report.profileId, 'urn:cen.eu:en16931:2017');
        assert.equal(report.xrechnungVersion, undefined);
        assert.equal(report.historical, undefined);
        if (sample.syntax === 'cii') assert.equal(report.profile, 'EN16931');
        const en = sample.syntax === 'cii' ? report.en16931 : report;
        const rule = expected[sample.name.split('/').pop().replace(/\.xml$/, '')];
        assert.equal(en.cenVersion, '1.3.17');
        assert.equal(en.syntax, sample.syntax);
        assert.equal(en.status, rule === null ? 'valid' : 'invalid', sample.name);
        if (rule !== null) assert.ok(en.issues.some(i => i.rule === rule && i.severity === 'error'), sample.name);
    }
});
