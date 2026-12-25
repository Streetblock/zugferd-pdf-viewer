import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaFontSubsetCases } from './pdfa-font-subset-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

for (const { name, bytes, profile, expect } of makePdfaFontSubsetCases(xml)) {
    test(name, async () => {
        const original = await sha256(bytes);
        const report = await validatePdfA(bytes, { profile });
        assert.equal(report.sourceSha256, original);
        assert.equal(await sha256(bytes), original);
        const failures = Object.keys(expect).filter(id => expect[id] === 'fail').sort();
        assert.deepEqual(report.rules.filter(rule => rule.status === 'fail').map(rule => rule.id).sort(), failures);
        assert.equal(report.status, failures.length ? 'invalid' : 'partial');
        for (const [id, status] of Object.entries(expect)) {
            const finding = report.rules.find(rule => rule.id === id);
            assert.equal(finding?.status, status, id + ' ' + JSON.stringify(finding));
            if (status === 'fail' || status === 'unknown') {
                assert.match(finding.location, id === '6.2.11.4.2-1' ? /FontDescriptor\/CharSet$/ : /FontDescriptor\/CIDSet$/);
            }
        }
    });
}
