import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../src/pdf-validation.mjs';
import { ferdNegativeCases } from './ferd-negative-cases.mjs';
import { loadFerdSamples } from './ferd-samples.mjs';
import { assertAttachmentRules, assertBothReleases, assertHybridRatings, assertXmpRules, checkStatus, createHarness } from './ferd-test-harness.mjs';

const archivePath = process.env.FERD_SAMPLES_ZIP
    ? resolve(process.env.FERD_SAMPLES_ZIP)
    : fileURLToPath(new URL('../../Referenzen/FeRD/Beispiele-ZUGFeRD-2.6.0-2026-12-02.zip', import.meta.url));

const comparableXml = content => content.replaceAll('\r\n', '\n');

test('FeRD/AWV corpus: original XML and hybrid PDFs', async t => {
    const { archiveSha256, pdfs, xmls } = await loadFerdSamples(archivePath);
    const harness = await createHarness(t, { checkDisplay: true });
    const runtime = JSON.parse(await readFile(new URL('../vendor/pdfjs/manifest.json', import.meta.url), 'utf8'));
    t.diagnostic(`Node ${process.version}; PDF.js ${runtime.commit}`);
    t.diagnostic(`${pdfs.length} hybrid PDFs and ${xmls.length} standalone XML files; ZIP SHA-256 ${archiveSha256}`);

    // The distributed XML uses CRLF, and two files have identical content.
    // Compare normalized content as a multiset; validate and hash the original bytes.
    const unmatchedXml = new Map();
    for (const { name, bytes, profile } of xmls) {
        const key = comparableXml(harness.decodeXml(bytes));
        unmatchedXml.set(key, (unmatchedXml.get(key) ?? 0) + 1);
        await t.test(name, async () => {
            const report = await harness.validateXml(bytes, { release: 'both' });
            assertBothReleases(report, profile);
            assert.equal(report.sourceSha256, await sha256(bytes));
        });
    }

    for (const { name, bytes, profile } of pdfs) {
        await t.test(name, async () => {
            const { content, pdfReport, xmlReport, summary } = await harness.inspectPdf(bytes, { release: 'both' });
            assertBothReleases(xmlReport, profile);
            assertXmpRules(pdfReport);
            assertAttachmentRules(pdfReport, { name, profile });
            assert.equal(checkStatus(pdfReport, 'metadata'), 'pass');
            assert.equal(checkStatus(pdfReport, 'embedding'), 'unknown');
            const invoice = pdfReport.files.find(file => file.embeddedFiles.some(stream => stream.sha256 === pdfReport.xmlSha256));
            assert.equal(invoice.filename.value, 'factur-x.xml');
            assert.equal(invoice.relationship.value, 'Data');
            assert.equal(pdfReport.metadata.DocumentFileName, 'factur-x.xml');
            const { sellerCountry, buyerCountry, versions } = pdfReport.hybrid;
            assert.equal(sellerCountry, /\/(E12|X09)_01_/.test(name) ? 'GB' : 'DE');
            assert.equal(buyerCountry, name.includes('/X15_01_') ? 'AT' : 'DE');
            // 54 domestic invoices use /Data. The three cross-border cases lack
            // evidence for selecting the national application rules.
            const domestic = sellerCountry === 'DE' && buyerCountry === 'DE';
            assertHybridRatings(pdfReport, { rejectModern: domestic });
            for (const [release, domesticStatus] of [['2.5.2', 'warning'], ['2.6.0', 'fail']]) {
                const { rules } = versions[release];
                assert.equal(rules.find(r => r.id === 'BR-HYBRID-11')?.status, domestic ? domesticStatus : 'unknown', release);
                assert.equal(rules.find(r => r.id === 'BR-HYBRID-14')?.status, 'pass', release);
            }
            assert.equal(pdfReport.pdfA.profile, '3u');
            const repertoire = pdfReport.pdfA.rules.find(rule => rule.id === 'PDF-FONT-REPERTOIRE');
            assert.equal(repertoire.status, 'unknown');
            assert.match(repertoire.evidence, /Adobe-Identity.*CID-based/);
            for (const id of [
                '6.1.6-1', '6.1.6-2',
                '6.1.7.1-1', '6.1.7.1-2', '6.1.7.1-3', '6.1.7.2-1',
                '6.1.8-1', '6.1.9-1', 'PDF-FONT-FLAGS', 'PDF-FONT-FLAGS-RESERVED',
                '6.1.13-1', '6.1.13-2', '6.1.13-3', '6.1.13-4', '6.1.13-5',
                '6.1.13-8', '6.1.13-11', '6.2.2-1', '6.2.2-2',
                '6.2.11.7.2-1', '6.2.11.7.2-2', '6.6.2.1-1', '6.6.2.1-2', '6.6.2.1-3',
                '6.4.2-2',
                '6.6.2.1-4', '6.6.2.1-5',
                '6.6.4-4', '6.6.4-5', '6.6.4-6', '6.6.4-7',
                '6.10-1', '6.10-2', '6.11-1',
            ]) {
                assert.equal(pdfReport.pdfA.rules.find(rule => rule.id === id)?.status, 'pass', id);
            }
            for (const id of ['6.1.10-1', '6.3.3-3', '6.3.3-4', '6.4.1-3', '6.4.2-1',
                '6.9-1', '6.9-2', '6.9-3', '6.9-4']) {
                assert.equal(pdfReport.pdfA.rules.find(rule => rule.id === id)?.status, 'not-applicable', id);
            }
            assert.equal(summary.status, 'unknown', 'Partial PDF checks must not certify the invoice');

            const key = comparableXml(content);
            const remaining = unmatchedXml.get(key) ?? 0;
            assert.ok(remaining > 0, 'Embedded XML has no matching standalone XML in the archive');
            unmatchedXml.set(key, remaining - 1);
        });
    }
    assert.ok([...unmatchedXml.values()].every(count => count === 0), 'Some standalone XML files were not matched');
    assert.deepEqual(harness.downloads, { pdf: 15, xml: 8, files: 17 });
});

test('Targeted XML, PDF/A and hybrid failures', async t => {
    const harness = await createHarness(t);
    for (const { name, bytes, expected, extractionError } of await ferdNegativeCases()) {
        await t.test(name, async () => {
            if (extractionError) {
                await assert.rejects(harness.extract(bytes), extractionError);
                return;
            }
            const { pdfReport, xmlReport, summary } = await harness.inspectPdf(bytes, { release: 'both' });
            const { xml, pdfA, embedding, metadata, xmlRule, pdfRule, hybridRule, hybridWarning } = expected;
            assert.equal(xmlReport.status, xml);
            assert.equal(pdfReport.pdfA.status, pdfA);
            assert.equal(checkStatus(pdfReport, 'embedding'), embedding);
            assert.equal(checkStatus(pdfReport, 'metadata'), metadata);
            assert.equal(summary.status, hybridWarning ? 'unknown' : 'fail');
            if (hybridWarning) {
                assert.deepEqual(pdfReport.issues.filter(i => i.rule === hybridWarning).map(i => [i.release, i.severity]),
                    [['2.5.2', 'warning'], ['2.6.0', 'warning']]);
                assert.ok(!pdfReport.issues.some(i => i.severity === 'error'));
            }

            if (xmlRule) assert.ok(xmlReport.issues.some(issue => issue.rule === xmlRule && issue.severity === 'error'), xmlRule);
            if (pdfRule) {
                assert.ok(pdfReport.pdfA.rules.some(rule => rule.id === pdfRule && rule.status === 'fail'), pdfRule);
                for (const release of ['2.5.2', '2.6.0']) {
                    const { status, rules } = pdfReport.hybrid.versions[release];
                    assert.equal(rules.find(r => r.id === 'BR-HYBRID-02')?.status, 'fail', release);
                    assert.equal(status, 'fail', release);
                }
            }
            if (hybridRule) assert.ok(pdfReport.issues.some(issue => issue.rule === hybridRule && issue.severity === 'error'), hybridRule);
        });
    }
});
