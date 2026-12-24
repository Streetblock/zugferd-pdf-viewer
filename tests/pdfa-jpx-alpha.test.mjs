import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaJpxAlphaCases, makePdfaJpxAlphaFixture } from './pdfa-jpx-alpha-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

test('A page blending space resolves the transparency requirement independently of JP2 preblending', async () => {
    for (const pageGroup of [false, true]) {
        const report = await validatePdfA(makePdfaJpxAlphaFixture(xml, { mode: '2', pageGroup }));
        const status = id => report.rules.find(rule => rule.id === id).status;
        assert.equal(status('PDF-JPX-ALPHA'), 'unknown');
        assert.equal(status('PDF-JPX-CODESTREAM'), 'pass');
        assert.equal(status('6.2.10-2'), pageGroup ? 'pass' : 'fail');
        assert.equal(report.status, pageGroup ? 'partial' : 'invalid');
    }
});

test('PDF/A embedded JP2 alpha declarations require bounded original image evidence', async t => {
    for (const { name, bytes, expect } of makePdfaJpxAlphaCases(xml)) {
        await t.test(name, async () => {
            const hash = await sha256(bytes);
            const report = await validatePdfA(bytes);
            assert.equal(await sha256(bytes), hash);
            assert.equal(report.sourceSha256, hash);
            for (const [id, status] of Object.entries(expect)) {
                const finding = report.rules.find(rule => rule.id === id);
                assert.equal(finding?.status, status, JSON.stringify(finding));
                if (status === 'fail') assert.ok(finding.location);
            }
            const invalid = Object.values(expect).includes('fail');
            assert.equal(report.status, invalid ? 'invalid' : 'partial');
            if (!invalid) assert.deepEqual(report.rules.filter(rule => rule.status === 'fail'), []);
        });
    }
});
