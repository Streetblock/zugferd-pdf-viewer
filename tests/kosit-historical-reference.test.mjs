// Offline development oracle. Run only on pinned archives and project fixtures.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator } from '../src/xml-validator/node.mjs';
import { XR_ARCHIVES } from '../src/xml-validator/xrechnung-archives.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { loadHistoricalSamples, loadLegacyEnSamples } from './kosit-historical-samples.mjs';
import { loadFerdXRechnungen } from './kosit-ferd-samples.mjs';
import { XR_ID } from './xrechnung-cases.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archives = process.env.KOSIT_HISTORICAL_DIR ?? join(root, '../Referenzen/KoSIT');
const jar = 'tools/kosit-validator-1.6.3.jar';
const ns = { r: 'http://www.xoev.de/de/validator/varl/1', s: 'http://www.xoev.de/de/validator/framework/1/scenarios' };
const syntaxNames = { cii: 'CII', 'ubl-invoice': 'UBL Invoice', 'ubl-creditnote': 'UBL CreditNote' };
const severity = level => ({ information: 'info', fatal: 'error' })[level] ?? level;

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

async function runKosit(dir, archive, cases) {
    // The pinned ZIP supplies the original, unmodified report and validation XSLTs.
    const files = await readPinnedZip(await readFile(join(archives, archive.file)), archive.sha256,
        name => name === 'scenarios.xml' || name.startsWith('resources/'));
    for (const [name, data] of files) {
        assert.ok(name.split('/').every(part => /^[\w.-]+$/.test(part) && !['.', '..'].includes(part)));
        await mkdir(dirname(join(dir, name)), { recursive: true });
        await writeFile(join(dir, name), data, { flag: 'wx' });
    }
    const inputs = [];
    for (const [n, { bytes }] of cases.entries()) {
        const file = join(dir, n + '.xml');
        await writeFile(file, bytes, { flag: 'wx' });
        inputs.push(file);
    }
    try {
        await promisify(execFile)('java', ['-Xmx512m', '-jar', join(root, jar), '-s', join(dir, 'scenarios.xml'),
            '-r', dir, '-o', dir, ...inputs], { cwd: dir, timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
        return 0;
    } catch (error) {
        if (!Number.isInteger(error.code) || error.code < 1 || error.code > cases.length) throw error;
        return error.code;
    }
}

function inspectReport(doc, sample, archive) {
    const hash = doc.get('/r:report/r:documentIdentification/r:documentHash', ns);
    assert.equal(hash.get('r:hashAlgorithm', ns).content, 'SHA-256');
    assert.equal(hash.get('r:hashValue', ns).content, Buffer.from(sha256(sample.bytes), 'hex').toString('base64'));
    const matches = doc.find('/r:report/r:scenarioMatched/s:scenario', ns);
    assert.equal(matches.length, 1);
    const scenario = matches[0];
    const legacy = archive.version.startsWith('1.');
    assert.equal(scenario.get('s:name', ns).content,
        (legacy ? 'EN16931 CIUS' : 'EN16931') + ' XRechnung (' + syntaxNames[sample.syntax] + ')');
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
    assert.deepEqual(stages.map(s => s.get('@id').content), xsd === 'true' ? ['val-sch.1', 'val-sch.2'] : []);
    const findings = stages.flatMap((stage, i) => stage.find('r:message', ns).map(m => {
        const rule = m.get('@code').content;
        const level = severity(m.get('@level').content);
        return [i ? 'xrechnung' : 'cen', rule, level, levels[rule] ?? level, m.get('@xpathLocation').content];
    })).sort();
    return { accepted, cliAccepted: legacy ? raw === 'true' : accepted, xsd, levels, findings };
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
        const validator = await createValidator();
        t.after(() => validator.dispose());
        let rejected = 0, cliRejected = 0;
        for (const [n, sample] of cases.entries()) await t.test(sample.name, async () => {
            const doc = XmlDocument.fromBuffer(await readFile(join(dir, n + '-report.xml')));
            let expected;
            try { expected = inspectReport(doc, sample, archive); }
            finally { doc.dispose(); }
            if (!expected.accepted) rejected++;
            if (!expected.cliAccepted) cliRejected++;
            const result = await validator.validateXml(sample.bytes);
            assert.equal(result.sourceSha256, sha256(sample.bytes));
            assert.equal(result.sourceArchiveSha256, archive.sha256);
            assert.equal(result.historical, true);
            assert.equal(result.xrechnungVersion, archive.version);
            assert.equal(result.xrechnungRelease, archive.release);
            assert.equal(result.configurationDate, archive.date);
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
    for (const sample of samples) {
        const report = await validator.validateXml(sample.bytes, { release: 'both' });
        assert.equal(report.profileId, 'urn:cen.eu:en16931:2017');
        assert.equal(report.xrechnungVersion, undefined);
        assert.equal(report.historical, undefined);
        if (sample.syntax === 'cii') assert.equal(report.profile, 'EN16931');
        else assert.equal(report.status, 'unsupported');
    }
});
