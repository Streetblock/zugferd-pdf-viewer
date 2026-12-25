import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { checkCriticalReport, makeCriticalCases } from './pdfa-critical-cases.mjs';

test('Review of 34 potential PDF/A false positives', async t => {
    const cases = await makeCriticalCases();
    let invalid = 0;
    for (const input of cases) {
        await t.test(input.name, async () => {
            const report = await validatePdfA(input.bytes, { profile: input.profile });
            checkCriticalReport(input, report);
            if (report.status === 'invalid') invalid++;
        });
    }
    assert.equal(invalid, 25);
});
