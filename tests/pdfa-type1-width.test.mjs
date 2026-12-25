import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaType1WidthCases } from './pdfa-type1-width-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
for (const { name, bytes, profile, expect } of makePdfaType1WidthCases(xml)) {
    test(name, async () => {
        const hash = await sha256(bytes);
        const report = await validatePdfA(bytes, { profile });
        assert.equal(report.sourceSha256, hash);
        assert.equal(await sha256(bytes), hash);
        const id = '6.2.11.5-1';
        const finding = report.rules.find(rule => rule.id === id);
        assert.equal(finding?.status, expect[id], JSON.stringify(finding));
        if (['unknown', 'fail'].includes(expect[id])) assert.ok(finding.location);
        assert.deepEqual(report.rules.filter(rule => rule.status === 'fail').map(rule => rule.id),
            expect[id] === 'fail' ? [id] : []);
        assert.equal(report.status, expect[id] === 'fail' ? 'invalid' : 'partial');
    });
}
