// Optional, local original archives only. Historical XSD compatibility is
// independent of both current rule sets and is never a full XML verdict.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ParseOption, XmlBufferInputProvider, XmlDocument, XsdValidator, xmlRegisterInputProvider } from 'libxml2-wasm';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { checkStatus, createHarness } from './ferd-test-harness.mjs';
import { assessXmlReleases } from '../src/validation.js';
import { historicalArchives, profileFiles } from '../src/xml-validator/historical-profiles.mjs';

const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));
const provider = new XmlBufferInputProvider({});
xmlRegisterInputProvider(provider);
const options = { option: ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_NO_XXE };

function schemaFor(files, release, digest, profile) {
    const { prefix, schema: name } = profileFiles(release, profile);
    // All editions reuse filenames. Keep imports bound to the exact archive.
    const base = 'https://historical.invalid/' + digest + '/' + profile + '/';
    const schemas = [...files].filter(([name]) => name.startsWith(prefix) && name.endsWith('.xsd'));
    assert.equal(schemas.length, 4);
    for (const [name, bytes] of schemas) provider.addBuffer(base + name.slice(prefix.length), bytes);
    const doc = XmlDocument.fromBuffer(files.get(prefix + name), { ...options, url: base + name });
    try { return XsdValidator.fromDoc(doc); }
    finally { doc.dispose(); }
}

// These are observations against the current rules. Never adjust a rule just
// because a PDF in an older archive produces an error in a later edition.
function compareCurrent(report, name) {
    if (name.includes('_XRechnung')) {
        // Three historical XRechnung samples shipped in the 2.1 EN16931 folder.
        assert.match(report.profileId, /:xrechnung_1\.2$/);
        assert.equal(report.historical, true);
        assert.equal(report.xrechnungRelease, '1.2.2');
        assert.equal(report.configurationDate, '2019-12-30');
        assert.equal(report.status, 'valid');
        assert.equal(report.xsd.status, 'valid');
        assert.deepEqual(report.schematron.stages.map(s => s.key), ['cen', 'xrechnung']);
        assert.deepEqual(report.issues.map(i => [i.rule, i.severity]), name.endsWith('_Elektron_XRechnung.pdf')
            ? [['BR-DE-17', 'warning'], ['BR-DE-19', 'warning']] : []);
        assert.equal(report.versions, undefined);
        return;
    }
    if (/2p0_EN16931_(1_Teilrechnung|Rabatte|Rechnungskorrektur)\.pdf$/.test(name)) {
        assert.equal(report.status, 'invalid');
        for (const release of ['2.5.2', '2.6.0']) {
            const part = report.versions[release];
            assert.equal(part.status, 'invalid');
            assert.equal(part.xsd.status, 'invalid');
            // Modern XSD already requires ChargeIndicator before ActualAmount.
            assert.match(part.issues[0].message, /ActualAmount.*ChargeIndicator/);
        }
        return;
    }
    if (name.endsWith('2p0_EN16931_Betriebskostenabrechnung.pdf')) {
        assert.equal(report.status, 'different');
        for (const [release, status, severity] of [['2.5.2', 'invalid', 'error'], ['2.6.0', 'valid', 'warning']]) {
            const part = report.versions[release];
            assert.equal(part.xsd.status, 'valid');
            assert.equal(part.status, status);
            assert.ok(part.issues.some(i => i.severity === severity && i.message.includes('ReferenceTypeCode')));
        }
        return;
    }
    const expected = /2p0_EXTENDED_(Rechnungskorrektur|Warenrechnung)\.pdf$/.test(name) ? 'FX-SCH-A-001084'
        : name.endsWith('_Elektron_embedded.pdf') ? 'CII-SR-465'
        : /_(ElektronischeAdresse|RechnungsUebertragung)\.pdf$/.test(name) ? 'FX-SCH-A-000571'
        : name.endsWith('_Fremdwaehrung.pdf') ? 'FX-SCH-A-001137'
        : name.endsWith('_InnergemeinschLieferungMehrereBestellungen.pdf') ? 'FX-SCH-A-000704' : null;
    assert.equal(report.status, expected ? 'invalid' : 'valid');
    for (const release of ['2.5.2', '2.6.0']) {
        const part = report.versions[release];
        assert.equal(part.xsd.status, 'valid');
        assert.ok(part.schematron.fired > 0);
        assert.equal(part.status, expected ? 'invalid' : 'valid');
        if (expected) assert.ok(part.issues.some(i => i.rule === expected), release + ' · ' + expected);
    }
}

// Original XSD and Schematron pass for these 15 archive entries. The seven
// other double rejections also fail the rules from their own archive.
const extended = ['EXTENDED_Fremdwaehrung', 'EXTENDED_InnergemeinschLieferungMehrereBestellungen'];
const common = ['EN16931_ElektronischeAdresse', 'EN16931_RechnungsUebertragung', ...extended];
const counterexamples = {
    '2.0.1': common,
    '2.1': [...common, 'EN16931_Elektron_embedded'],
    '2.1.1': common,
    '2.2': extended,
};

async function compareOriginal(harness, invoice, report, release, passesOriginal) {
    const original = await harness.validateXml(invoice.bytes, { release });
    assert.equal(original.sourceSha256, report.sourceSha256);
    assert.equal(original.status, passesOriginal ? 'valid' : 'invalid');
    assert.equal(report.status, 'invalid');
    for (const key of ['2.5.2', '2.6.0']) {
        assert.equal(report.versions[key].sourceSha256, original.sourceSha256);
        assert.equal(report.versions[key].status, 'invalid');
    }

    // Assess the extracted XML alone. A PDF/A or embedding failure would
    // legitimately override an open XML verdict on the hybrid document.
    const V = harness.viewer;
    const result = { ...V.preflight(invoice.content, { compareHistory: true }), xmlSha256: report.sourceSha256 };
    V.applyXmlReport(result, report);
    assert.equal(checkStatus(result, 'xml'), 'fail');
    const history = { [release]: original };
    V.applyHistoricalXmlReports(result, history, [release]);
    assert.equal(result.xmlValidation.status, 'invalid');
    assert.equal(result.historicalXml[release].status, original.status);
    assert.deepEqual(Array.from(result.issues), report.issues);
    assert.deepEqual(Array.from(result.xmlReleases, part => [part.release, part.status]),
        [['2.5.2', 'fail'], ['2.6.0', 'fail']]);
    const expected = passesOriginal ? 'unknown' : 'fail';
    assert.equal(checkStatus(result, 'xml'), expected);
    assert.equal(V.summary(result).status, expected);
    const assessment = result.xmlAssessment;
    assert.equal(assessment.currentStatus, 'fail');
    assert.equal(assessment.status, expected);
    assert.equal(assessment.reason, passesOriginal ? 'historical-match' : 'current-fail');
    assert.deepEqual(Array.from(assessment.historicalPasses), passesOriginal ? [release] : []);
    assert.deepEqual(assessXmlReleases(report, history), JSON.parse(JSON.stringify(assessment)));

    // The viewer compares all installed editions. Two of the seven controls
    // fail their own 2.2 CEN rules but pass three earlier editions.
    if (passesOriginal) return;
    for (const key of Object.keys(historicalArchives)) {
        if (key !== release) history[key] = await harness.validateXml(invoice.bytes, { release: key });
        assert.equal(history[key].sourceSha256, report.sourceSha256);
        assert.ok(['valid', 'invalid', 'unsupported'].includes(history[key].status), key);
    }
    V.applyHistoricalXmlReports(result, history);
    const earlier = release === '2.2' ? ['2.0.1', '2.1', '2.1.1'] : [];
    assert.deepEqual(Array.from(result.xmlAssessment.historicalPasses), earlier);
    assert.equal(result.historicalXml[release].status, 'invalid');
    assert.equal(result.xmlValidation.status, 'invalid');
    assert.equal(V.summary(result).status, earlier.length ? 'unknown' : 'fail');
    assert.deepEqual(assessXmlReleases(report, history), JSON.parse(JSON.stringify(result.xmlAssessment)));
}

// Fifteen files pass their original edition. Two more from 2.2 pass only
// older editions. The other five have no successful FeRD comparison.
async function compareAutomatic(harness, bytes, report, release, sample, passesOriginal) {
    const invoice = await harness.validateInvoice(bytes);
    assert.equal(invoice.xmlSha256, report.sourceSha256);
    assert.equal(invoice.xmlValidation.status, 'invalid');
    assert.equal(invoice.assessment.history.mode, 'auto');
    const eligible = Object.keys(historicalArchives).filter(key =>
        historicalArchives[key].profiles[report.profile]?.includes(report.profileId));
    assert.deepEqual(Object.keys(invoice.historicalXml), eligible);
    for (const key of eligible) {
        const part = invoice.historicalXml[key];
        assert.equal(part.sourceSha256, report.sourceSha256);
        assert.equal(part.sourceArchiveSha256, historicalArchives[key].hash);
        assert.ok(['valid', 'invalid'].includes(part.status), key);
    }
    const match = passesOriginal || release === '2.2';
    const assessment = invoice.xmlAssessment;
    assert.equal(assessment.currentStatus, 'fail');
    assert.equal(assessment.reason, match ? 'historical-match' : 'current-fail');
    assert.equal(assessment.status, match ? 'unknown' : 'fail');
    if (passesOriginal) assert.ok(assessment.historicalPasses.includes(release));
    else assert.deepEqual(assessment.historicalPasses, match ? ['2.0.1', '2.1', '2.1.1'] : []);

    // A standalone European success survives even a rejection by all FeRD
    // editions. These four documents contain warnings under CEN 1.3.17.
    const europeanPass = sample === 'EN16931_Elektron_embedded'
        || ['EN16931_1_Teilrechnung', 'EN16931_Rabatte', 'EN16931_Rechnungskorrektur'].includes(sample);
    if (report.profile === 'EN16931') {
        assert.equal(invoice.xmlValidation.en16931.status, europeanPass ? 'valid' : 'invalid');
    }
    const expected = europeanPass ? 'pass' : assessment.status;
    assert.equal(invoice.summary.status, expected);
    assert.equal(invoice.assessment.status, expected);
}

test('Historical embedded CII: original XSD and cross-release assessment of current rejections', async t => {
    const harness = await createHarness(t);
    // The later packages supply PDF and detached XML pairs, compared in their own suite.
    for (const [release, { file, base, hash, facturX }] of Object.entries(historicalArchives)) {
        if (facturX) continue;
        const matched = [];
        const files = await readPinnedZip(await readFile(join(directory, file)), hash,
            name => name.startsWith(base) && /^(Schema|Beispiele)\/(BASIC|EN16931|EXTENDED)\/[^/]+\.(xsd|pdf)$/.test(name.slice(base.length)));
        const enCount = { '2.0.1': 20, '2.1': 26, '2.1.1': 22, '2.2': 22 };
        for (const [profile, count] of [['BASIC', 3], ['EN16931', enCount[release]], ['EXTENDED', 5]]) {
            const schema = schemaFor(files, release, hash, profile);
            try {
                const malformed = XmlDocument.fromString('<DifferentDocument/>', options);
                try { assert.throws(() => schema.validate(malformed)); }
                finally { malformed.dispose(); }
                const examples = [...files].filter(([name]) => name.startsWith(base + 'Beispiele/' + profile + '/'));
                assert.equal(examples.length, count);
                for (const [name, pdf] of examples) await t.test(release + ' · ' + name, async () => {
                    const invoice = await harness.extract(pdf);
                    const doc = XmlDocument.fromBuffer(invoice.bytes, options);
                    try { schema.validate(doc); }
                    finally { doc.dispose(); }
                    const report = await harness.validateXml(invoice.bytes, { release: 'both' });
                    assert.equal(report.sourceSha256, sha256(invoice.bytes));
                    compareCurrent(report, name);
                    const sample = name.split('/').at(-1).replace(/^zugferd_2p[01]_|\.pdf$/g, '');
                    const passesOriginal = counterexamples[release].includes(sample);
                    if (passesOriginal) matched.push(sample);
                    if (passesOriginal || report.status === 'invalid') {
                        await compareOriginal(harness, invoice, report, release, passesOriginal);
                        await compareAutomatic(harness, invoice.bytes, report, release, sample, passesOriginal);
                    }
                });
            } finally { schema.dispose(); }
        }
        assert.deepEqual(matched.sort(), [...counterexamples[release]].sort(), release);
    }
});
