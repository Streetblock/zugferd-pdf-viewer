import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../src/pdf-validation.mjs';
import { loadFerd260Samples } from './ferd-samples.mjs';
import { assertAmountSample, assertAttachmentRules, assertBothReleases, assertHybridRatings, assertNationalRules, assertValidXml, assertVatSample, assertXmpRules, checkStatus, createHarness } from './ferd-test-harness.mjs';

const archivePath = process.env.FERD_SAMPLES_260_ZIP
    ? resolve(process.env.FERD_SAMPLES_260_ZIP)
    : fileURLToPath(new URL('../../Referenzen/FeRD/ZUGFeRD_2.6.0_DE.zip', import.meta.url));

const legacy = new Set(['MINIMUM', 'BASIC-WL']);
const levels = { 'BASIC-WL': 'BASIC WL', EN16931: 'EN 16931' };
const normalizeLines = text => text.replaceAll('\r\n', '\n');

async function checkXml(harness, bytes, profile) {
    const report = await harness.validateXml(bytes, { release: 'both' });
    const hash = await sha256(bytes);
    assert.equal(report.sourceSha256, hash);
    if (legacy.has(profile)) {
        assert.equal(report.versions, undefined);
        assert.equal(report.status, 'unsupported');
        assert.ok(report.issues.some(issue => issue.rule === 'PROFILE-UNSUPPORTED'));
    } else if (profile === 'XRECHNUNG') {
        assert.equal(report.versions, undefined);
        assertValidXml(report, 'XRechnung 3.0 (CII)');
        assert.deepEqual(report.schematron.stages.map(stage => stage.key), ['cen', 'xrechnung']);
        assert.ok(report.issues.every(issue => issue.severity === 'info'));
    } else {
        assertBothReleases(report, profile);
        assert.deepEqual(report.issues, []);
        assert.notEqual(report.versions['2.5.2'].schemaSha256, report.versions['2.6.0'].schemaSha256);
        assert.notEqual(report.versions['2.5.2'].rulesetSha256, report.versions['2.6.0'].rulesetSha256);
    }
}

test('FeRD 2.6.0 DE full package: standalone and embedded XML with both releases', async t => {
    const { archiveSha256, pdfs, xmls } = await loadFerd260Samples(archivePath);
    const harness = await createHarness(t, { checkDisplay: true });
    t.diagnostic(`${pdfs.length} hybrid PDFs and ${xmls.length} standalone XML files; ZIP SHA-256 ${archiveSha256}`);
    const standalone = new Map(xmls.map(sample => [sample.name, sample]));
    assert.equal(standalone.size, 65);
    assert.equal(pdfs.length, 65);

    for (const { name, bytes, profile } of xmls) {
        await t.test(name, async () => {
            await checkXml(harness, bytes, profile);
            await assertAmountSample({ name, bytes, profile }, '2.6.0');
            await assertVatSample({ name, bytes, profile });
        });
    }
    for (const { name, bytes, profile } of pdfs) {
        await t.test(name, async () => {
            const xmlName = name.replace(/_fx\.pdf$/, '.xml');
            const pair = standalone.get(xmlName);
            assert.equal(pair?.profile, profile, xmlName);
            standalone.delete(xmlName);

            const { bytes: xml, content, filename, pdfReport } = await harness.extract(bytes);
            assert.equal(pdfReport.sourceSha256, await sha256(bytes));
            assert.equal(pdfReport.xmlSha256, await sha256(xml));
            // Only normalize line endings for the cross-check. Both validators
            // receive the untouched bytes of the actual invoice attachment.
            assert.equal(normalizeLines(content), normalizeLines(harness.decodeXml(pair.bytes)));
            await checkXml(harness, xml, profile);

            const xr = profile === 'XRECHNUNG';
            const old = legacy.has(profile);
            assert.equal(filename, xr ? 'xrechnung.xml' : 'factur-x.xml');
            assert.equal(pdfReport.metadata.DocumentFileName, filename);
            assert.equal(pdfReport.metadata.Version, xr ? '3.0' : '1.0');
            assert.equal(pdfReport.metadata.ConformanceLevel, levels[profile] ?? profile);
            assertXmpRules(pdfReport);
            assertAttachmentRules(pdfReport, { name, profile });
            assertNationalRules(pdfReport, { name, profile });
            const png = name.endsWith('/XR03_01_Elektron_fx.pdf');
            assertHybridRatings(pdfReport, { rejectBoth: profile === 'BASIC-WL', rejectModern: png });
            assert.equal(checkStatus(pdfReport, 'metadata'), 'pass');
            const invoice = pdfReport.files.find(file => file.filename?.value === filename);
            assert.equal(invoice?.relationship?.value, old ? 'Data' : 'Alternative');
            assert.equal(checkStatus(pdfReport, 'embedding'), png ? 'unknown' : 'pass');
            const { versions } = pdfReport.hybrid;
            for (const release of ['2.5.2', '2.6.0']) {
                for (const id of ['BR-HYBRID-11', 'BR-HYBRID-14']) {
                    assert.equal(versions[release].rules.find(r => r.id === id)?.status, 'pass', release + ' ' + id);
                }
            }
            assert.equal(pdfReport.pdfA.profile, old ? '3b' : '3u');
        });
    }
    assert.equal(standalone.size, 0, 'Every standalone XML must have a matching hybrid invoice');
    assert.deepEqual(harness.downloads, { pdf: 21, xml: 13, files: 22 });
});
