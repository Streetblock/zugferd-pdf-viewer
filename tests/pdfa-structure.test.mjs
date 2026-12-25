import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaStructureCases } from './pdfa-structure-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

test('indirect object inventory excludes free and superseded entries and includes compressed objects', async () => {
    const counts = new Map([
        ['classic table', 7], ['incremental table update', 7], ['xref and object stream', 9],
        ['incremental xref stream update', 11], ['hybrid incremental update', 10],
    ]);
    for (const { name, bytes } of makePdfaStructureCases(xml)) {
        if (!counts.has(name)) continue;
        const report = await validatePdfA(bytes);
        const rule = report.rules.find(r => r.id === '6.1.13-7');
        assert.equal(rule.status, 'pass', name);
        assert.equal(Number.parseInt(rule.evidence, 10), counts.get(name), name);
        counts.delete(name);
    }
    assert.equal(counts.size, 0);
});

test('PDF/A reports distinguish structural violations from an incomplete full inspection', async t => {
    for (const { name, bytes, expect } of makePdfaStructureCases(xml)) {
        await t.test(name, async () => {
            const sourceSha256 = await sha256(bytes);
            const report = await validatePdfA(bytes, { profile: '3b' });
            assert.equal(await sha256(bytes), sourceSha256);
            assert.equal(report.sourceSha256, sourceSha256);
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.ok(finding, 'Missing expected rule ' + id);
                assert.equal(finding.status, status, JSON.stringify(finding));
            }
            if (Object.values(expect).includes('fail')) {
                assert.equal(report.status, 'invalid');
            } else {
                assert.deepEqual(report.rules.filter(rule => rule.status === 'fail'), []);
                assert.equal(report.status, 'partial');
            }
        });
    }
});
