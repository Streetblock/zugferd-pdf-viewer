import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../src/pdf-validation.mjs';
import { loadFerd252Samples } from './ferd-samples.mjs';
import { assertAmountSample, assertAttachmentRules, assertBothReleases, assertHybridRatings, assertNationalRules, assertVatSample, assertXmpRules, checkStatus, createHarness } from './ferd-test-harness.mjs';

const archivePath = process.env.FERD_SAMPLES_252_ZIP
    ? resolve(process.env.FERD_SAMPLES_252_ZIP)
    : fileURLToPath(new URL('../../Referenzen/FeRD/Beispiele-ZUGFeRD-2.5.2-FNFE.zip', import.meta.url));

const supportedProfiles = new Set(['BASIC', 'EN16931', 'EXTENDED']);
const isOldXRechnung = name => name.includes('/XRECHNUNG_Betriebskostenabrechnung/');

function assertHybrid(report, { name, profile }) {
    const regular = supportedProfiles.has(profile);
    const filename = profile === 'XRECHNUNG' ? 'xrechnung.xml' : 'factur-x.xml';
    const invoice = report.files.find(file => file.embeddedFiles.some(stream => stream.sha256 === report.xmlSha256));
    assert.equal(invoice.filename.value, filename);
    assert.equal(invoice.relationship.value, profile === 'XRECHNUNG' ? 'Alternative' : 'Data');
    const { domesticDE: domestic, versions } = report.hybrid;
    // Only E04 and E14 have Factur-X metadata among the 53 regular invoices.
    // Their incorrect XMP profile label is independent of the matching filename.
    const hasName = !regular || /\/(E04|E14)_01_/.test(name);
    assertXmpRules(report, { absent: !hasName, badLevel: regular && hasName, domestic });
    if (regular && hasName) {
        assert.ok(report.issues.some(i => i.rule === 'XMP-RDF-MULTIPLE' && i.severity === 'warning'));
        assert.equal(report.metadata.ConformanceLevel, 'EN16931');
    }
    assert.equal(report.metadata.DocumentFileName, hasName ? filename : undefined);
    for (const [release, domesticStatus] of [['2.5.2', 'warning'], ['2.6.0', 'fail']]) {
        const { rules } = versions[release];
        const relation = regular ? (domestic ? domesticStatus : 'unknown') : 'pass';
        assert.equal(rules.find(r => r.id === 'BR-HYBRID-11')?.status, relation, release);
        assert.equal(rules.find(r => r.id === 'BR-HYBRID-14')?.status, hasName ? 'pass' : 'unknown', release);
    }
    // In 48 domestic samples 2.5.2 rejects the MIME type and 2.6.0 rejects /Data.
    const png = name.endsWith('/XRECHNUNG_Elektron_fx.pdf');
    assert.equal(checkStatus(report, 'embedding'), !hasName && domestic ? 'fail' : regular || png ? 'unknown' : 'pass');
}

function assertXmlResult(report, { name, profile }) {
    if (supportedProfiles.has(profile)) {
        assertBothReleases(report, profile);
    } else if (isOldXRechnung(name)) {
        assert.equal(report.profile, 'XRechnung 2.1 (CII)');
        assert.equal(report.historical, true);
        assert.equal(report.xrechnungRelease, '2.1.1');
        assert.equal(report.configurationDate, '2021-11-15');
        assert.equal(report.status, 'valid');
        assert.equal(report.xsd.status, 'valid');
        assert.deepEqual(report.schematron.stages.map(s => s.key), ['cen', 'xrechnung']);
        assert.deepEqual(report.issues, []);
    } else if (profile === 'XRECHNUNG') {
        // The pinned KoSIT configuration treats excess BT-41 values as an error.
        assert.equal(report.profile, 'XRechnung 3.0 (CII)');
        assert.equal(report.xsd.status, 'valid');
        assert.equal(report.status, 'invalid');
        assert.ok(report.issues.some(issue => issue.rule === 'CII-SR-465' && issue.severity === 'error'));
    } else {
        assert.equal(report.status, 'unsupported');
        assert.ok(report.issues.some(issue => issue.rule === 'PROFILE-UNSUPPORTED'));
    }
}

test('FNFE DE 2.5.2: standalone XML and original invoice PDFs', async t => {
    const { archiveSha256, pdfs, xmls } = await loadFerd252Samples(archivePath);
    const harness = await createHarness(t, { checkDisplay: true });
    t.diagnostic(`${pdfs.length} hybrid PDFs and ${xmls.length} standalone XML files; ZIP SHA-256 ${archiveSha256}`);

    // At least one publisher sample has different invoice data in the PDF and XML files.
    // In a PDF the extracted attachment is the input, regardless of the adjacent XML.
    for (const sample of xmls) {
        await t.test(sample.name, async () => {
            const report = await harness.validateXml(sample.bytes, { release: 'both' });
            assertXmlResult(report, sample);
            await assertAmountSample(sample, '2.5.2');
            await assertVatSample(sample);
            assert.equal(report.sourceSha256, await sha256(sample.bytes));
        });
    }

    for (const sample of pdfs) {
        await t.test(sample.name, async () => {
            const { pdfReport, xmlReport, summary } = await harness.inspectPdf(sample.bytes, { release: 'both' });
            assertXmlResult(xmlReport, sample);
            assertAttachmentRules(pdfReport, sample, { fnfe252: true });
            assertNationalRules(pdfReport, sample);
            // All 53 regular invoices have XMP errors under 2.5.2 and
            // incompatible /Data or missing XMP under 2.6.0.
            assertHybridRatings(pdfReport, {
                multipleRdf: /\/(?:E04_01_Betriebskostenabrechnung_NEU|E14_01_Kraftfahrversicherung)_fx\.pdf$/.test(sample.name),
                rejectBoth: supportedProfiles.has(sample.profile) || sample.profile === 'BASIC-WL',
                rejectModern: sample.name.endsWith('/XRECHNUNG_Elektron_fx.pdf'),
            });
            if (isOldXRechnung(sample.name)) {
                assert.equal(pdfReport.metadata.Version, '2.1');
                assert.equal(summary.status, 'unknown');
                assert.match(summary.label, /Historische XML-Prüfung bestanden/);
                assertXmpRules(pdfReport);
            } else assertHybrid(pdfReport, sample);
            for (const id of ['PDF-FONT-FLAGS', 'PDF-FONT-FLAGS-RESERVED']) {
                assert.equal(pdfReport.pdfA.rules.find(rule => rule.id === id)?.status, 'pass', id);
            }
            const repertoire = pdfReport.pdfA.rules.find(rule => rule.id === 'PDF-FONT-REPERTOIRE');
            assert.equal(repertoire.status, 'unknown');
            assert.match(repertoire.evidence, /Adobe-Identity.*CID-based/);
            if (sample.profile === 'XRECHNUNG' && !isOldXRechnung(sample.name)) {
                assert.equal(checkStatus(pdfReport, 'metadata'), 'pass');
                assert.equal(summary.status, 'fail');
            }
        });
    }
    assert.deepEqual(harness.downloads, { pdf: 6, xml: 11, files: 11 });
});
