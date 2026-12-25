import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaXObjectCases } from './pdfa-xobject-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

test('PDF/A image, mask and Form checks follow the used resource graph', async t => {
    for (const { name, bytes, expect } of makePdfaXObjectCases(xml)) {
        await t.test(name, async () => {
            const hash = await sha256(bytes);
            const report = await validatePdfA(bytes);
            assert.equal(report.sourceSha256, hash);
            assert.equal(await sha256(bytes), hash);
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail' || status === 'unknown') assert.ok(finding.location);
            }
            const failed = Object.keys(expect).filter(id => expect[id] === 'fail');
            assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id).sort(), failed.sort());
            assert.equal(report.status, failed.length ? 'invalid' : 'partial');
        });
    }
});
