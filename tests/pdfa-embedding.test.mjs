import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaEmbeddingCases } from './pdfa-embedding-cases.mjs';
import { makePdfaAssociatedFilesCases } from './pdfa-associated-files-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

test('6.8-4 checks each effective file specification and each marked-content scope', async t => {
    for (const { name, bytes, expect } of makePdfaAssociatedFilesCases(xml)) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes);
            assert.equal(report.sourceSha256, await sha256(bytes));
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.equal(report.status, 'invalid');
            }
            if (name === 'af-shared-stream-per-page.pdf') {
                assert.equal(report.embeddedFileCounts.fileSpecifications, 2);
                assert.equal(report.embeddedFileCounts.markedContentAssociations, 2);
            }
            if (name === 'af-form-direct-spec.pdf') {
                assert.equal(report.embeddedFileCounts.fileSpecifications, 2);
                assert.match(report.rules.find(r => r.id === '6.8-4').evidence, /indirectly referenced/);
            }
            if (name === 'af-named.pdf') {
                assert.match(report.rules.find(r => r.id === '6.8-4').location, /Properties\/Invoice.*4 0 R/);
                assert.equal(report.embeddedFileCounts.contentPathsUninspected, 0);
            }
            if (/^af-(thumbnail|mask)/.test(name) && expect['6.8-4'] === 'pass') {
                const counts = report.embeddedFileCounts;
                assert.equal(counts.contentPathsUninspected, 0);
                assert.equal(counts.associations, 1, 'Multiple paths to the same object must not duplicate its association');
                assert.equal(counts.markedContentAssociations, Number(name.includes('marked')));
                const { location } = report.rules.find(r => r.id === '6.8-4');
                if (name.startsWith('af-thumbnail')) {
                    assert.match(location, /\/Thumb \(9 0 R\)\/AF\[0\] \(4 0 R\)$/);
                } else if (!/-alias|-do/.test(name)) {
                    assert.match(location, /\/gs\/SMask\/G \(9 0 R\)\//);
                    assert.match(location, name.includes('marked') ? /\/Properties\/Invoice .*\(4 0 R\)$/ : /\/AF\[0\] \(4 0 R\)$/);
                }
            }
            if (/^af-mask(-marked)?\.pdf$/.test(name)) {
                assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id).sort(), ['6.2.10-2', '6.2.4.3-4']);
                assert.equal(report.status, 'invalid');
            }
            if (name.startsWith('af-mask-calibrated')) {
                assert.deepEqual(report.rules.filter(r => r.status === 'fail'), []);
            }
        });
    }
});

test('PDF/A attachment and XMP rules keep known errors distinct from an open inspection', async t => {
    for (const { name, bytes, expect } of makePdfaEmbeddingCases(xml)) {
        await t.test(name, async () => {
            const hash = await sha256(bytes);
            const report = await validatePdfA(bytes);
            assert.equal(await sha256(bytes), hash);
            assert.equal(report.sourceSha256, hash);
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.ok(finding, 'Missing rule ' + id);
                assert.equal(finding.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.ok(finding.location, 'A violation needs a location');
            }
            const expectedFailure = Object.values(expect).includes('fail');
            assert.equal(report.status, expectedFailure ? 'invalid' : 'partial');
            if (!expectedFailure) assert.deepEqual(report.rules.filter(rule => rule.status === 'fail'), []);
        });
    }
});
