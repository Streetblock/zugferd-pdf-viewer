import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaFontWidthCases } from './pdfa-font-width-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const width = '6.2.11.5-1';
for (const { name, bytes, profile, expect } of makePdfaFontWidthCases(xml)) {
    test(name, async () => {
        const hash = await sha256(bytes);
        const report = await validatePdfA(bytes, { profile });
        assert.equal(report.sourceSha256, hash);
        const rule = report.rules.find(r => r.id === width);
        assert.equal(rule?.status, expect[width], JSON.stringify(rule));
        if (rule.status === 'fail') {
            assert.match(rule.location, /\/Contents\//);
            assert.equal(report.status, 'invalid');
        }
        assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id),
            expect[width] === 'fail' ? [width] : []);
    });
}
