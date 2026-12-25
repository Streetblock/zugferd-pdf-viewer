import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaFontDictionaryCases } from './pdfa-font-dictionary-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const cases = makePdfaFontDictionaryCases(xml);

for (const { name, bytes, profile, expect } of cases) {
    test(name, async () => {
        const hash = await sha256(bytes);
        const report = await validatePdfA(bytes, { profile });
        assert.equal(report.sourceSha256, hash);
        assert.equal(await sha256(bytes), hash);
        const failures = Object.keys(expect).filter(id => expect[id] === 'fail').sort();
        assert.deepEqual(report.rules.filter(rule => rule.status === 'fail').map(rule => rule.id).sort(), failures);
        assert.equal(report.status, failures.length ? 'invalid' : 'partial');
        for (const [id, status] of Object.entries(expect)) {
            const finding = report.rules.find(rule => rule.id === id);
            assert.equal(finding?.status, status, id + ' ' + JSON.stringify(finding));
            if (status === 'fail' || status === 'unknown') assert.ok(finding.location);
            if (status === 'fail' && id.startsWith('6.2.11.2-')) assert.match(finding.location, /\/Contents\//);
        }
    });
}
