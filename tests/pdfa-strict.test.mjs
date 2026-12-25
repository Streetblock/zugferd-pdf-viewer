import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { checkStrictReport, makeStrictCases } from './pdfa-strict-cases.mjs';

const cases = await makeStrictCases();

test('157 additional rejections retain their exact findings and original profile', async t => {
    for (const input of cases) {
        await t.test(input.name, async () => {
            const report = await validatePdfA(input.bytes, { profile: input.profile });
            checkStrictReport(input, report);
        });
    }
});

// Keep xref offsets and stream lengths identical. Remove only the defect,
// including in the second invocation of the very same Form XObject.
for (const [name, before, after, rule] of [
    ['mask-depth-8', '/BitsPerComponent 8', '/BitsPerComponent 1', '6.2.8-5'],
    ['inline-mask-bits', '/BPC 8', '/BPC 1', '6.2.8-5'],
    ['cmap-applicability-known-first.pdf', '/Bad 12 Tf', '/F1  12 Tf', '6.2.2-2'],
    ['cmap-applicability-known-last.pdf', '/Bad 12 Tf', '/F1  12 Tf', '6.2.2-2'],
    ['color-applicability-contradictory-icc.pdf', '/N 4', '/N 3', 'PDF-ICC-STRUCTURE'],
    ...['form-reused', 'stencil'].map(key => ['color-rules-op-' + key + '.pdf',
        '/Fill << /op true /OPM 1', '/Fill << /op true /OPM 0', '6.2.4.2-2']),
]) {
    test('Repairing ' + name + ' removes its only rejection', async () => {
        const { bytes, profile, failures } = cases.find(c => c.name === name);
        assert.deepEqual(failures, [rule]);
        const copy = Buffer.from(bytes);
        const offset = copy.indexOf(before);
        assert.ok(offset >= 0 && offset === copy.lastIndexOf(before));
        assert.equal(before.length, after.length);
        copy.write(after, offset, 'ascii');
        const report = await validatePdfA(copy, { profile });
        assert.equal(report.status, 'partial');
        assert.equal(report.rules.find(r => r.id === rule).status, 'pass');
    });
}
