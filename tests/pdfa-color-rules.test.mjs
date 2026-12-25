import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assessPdfAFile, sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { appendPdfRevision, makePdf } from './pdf-fixtures.mjs';
import { colorRuleIds, makePdfaColorRulesCases } from './pdfa-color-rules-cases.mjs';
import { makePdfaColorApplicabilityCases } from './pdfa-color-applicability-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const cases = makePdfaColorRulesCases(xml);

test('All four colour rules distinguish success, violations, inconclusive evidence and absence', () => {
    const all = [...cases, ...makePdfaColorApplicabilityCases(xml)];
    assert.equal(new Set(all.map(item => item.name)).size, all.length);
    for (const id of colorRuleIds) {
        assert.deepEqual(new Set(all.map(item => item.expect[id])), new Set(['pass', 'fail', 'unknown', 'not-applicable']));
        assert.deepEqual(new Set(all.map(item => item.reference[id])), new Set(['pass', 'fail', 'not-applicable']));
    }
});

test('DeviceN, Separation and overprint rules preserve independent findings and original bytes', async t => {
    for (const { name, bytes, expect, profile } of cases) {
        await t.test(name, async () => {
            const hash = await sha256(bytes);
            const report = await validatePdfA(bytes, { profile });
            assert.equal(report.sourceSha256, hash);
            assert.equal(await sha256(bytes), hash);
            const rows = report.rules.filter(r => colorRuleIds.includes(r.id));
            assert.deepEqual(rows.map(r => r.id).sort(), colorRuleIds);
            for (const finding of rows) {
                assert.equal(finding.status, expect[finding.id], JSON.stringify(finding));
                if (['pass', 'fail'].includes(finding.status)) {
                    assert.equal(finding.applicability, 'applicable');
                    assert.ok(finding.evidence && finding.location && finding.location !== 'PDF-Dokument');
                }
                if (finding.status === 'fail') assert.equal(report.status, 'invalid');
            }
            if (name === 'color-rules-separation-pages.pdf') {
                const mismatch = rows.find(row => row.id === '6.2.4.4-2');
                assert.match(mismatch.location, /Kids\[1\]/);
                assert.match(mismatch.evidence, /Ink.*tintTransform.*Kids\[0\]/);
            }
        });
    }
});

test('Unresolved spot definitions do not hide an uncalibrated alternate', async () => {
    for (const [label, openRule] of [
        ['devicen-unresolved-names', '6.2.4.4-1'],
        ['devicen-unresolved-name', '6.2.4.4-1'],
        ['devicen-unclassified', '6.2.4.4-1'],
        ['separation-unresolved-tint', '6.2.4.4-2'],
    ]) {
        const name = 'color-rules-' + label + '.pdf';
        const { bytes, profile } = cases.find(item => item.name === name);
        const report = await validatePdfA(bytes, { profile });
        assert.equal(report.rules.find(r => r.id === openRule).status, 'unknown', name);
        const failed = report.rules.filter(r => r.status === 'fail');
        assert.deepEqual(failed.map(r => r.id), ['6.2.4.3-4'], name);
        assert.match(failed[0].location, /\/Alternate$/);
        assert.equal(report.status, 'invalid', name);
    }
});

test('A damaged or missing worker result cannot prove colour conformance', () => {
    const bytes = makePdf(xml);
    const parser = { recoveryMode: false, xrefSectionsComplete: true };
    const trailer = { hasEncrypt: false };
    for (const id of colorRuleIds) {
        const pass = { id, applicability: 'applicable', status: 'pass', location: '/C', detail: 'Colour checked' };
        const read = (checks, overrides = {}) => assessPdfAFile(bytes, { inspection: {
            version: 1, parser, trailer, colors: { checks }, ...overrides,
        } }).rules.find(rule => rule.id === id);
        assert.equal(read([pass]).status, 'pass');
        assert.equal(read([{ ...pass, status: 'fail' }]).status, 'fail');
        assert.equal(read([pass, { ...pass, status: 'fail' }]).status, 'fail');
        for (const checks of [[], [pass, pass], [pass, { ...pass, status: 'fail', detail: '' }], [{ ...pass, detail: '' }],
            [{ ...pass, location: '' }], [{ ...pass, applicability: 'unknown' }], [{ ...pass, applicability: 'not-applicable' }]]) {
            assert.equal(read(checks).status, 'unknown');
        }
        assert.equal(read([pass], { parser: { ...parser, xrefSectionsComplete: false } }).status, 'unknown');
        assert.equal(read([pass], { parser: { ...parser, recoveryMode: true } }).status, 'unknown');
        assert.equal(read([], { content: { checks: [pass] } }).status, 'unknown');
    }
});

test('Bounded Separation comparison retains conclusive conflicts alongside unresolved objects', async () => {
    const stream = '/A cs /B CS';
    const fn = '<< /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >>';
    const first = '[/Separation /Ink /DeviceGray ' + fn + ']';
    for (const [label, alternate, second, expected] of [
        ['null entries are absent', '/DeviceGray', fn.replace('>>', '/Unused null >>'), 'pass'],
        ['cyclic function', '/DeviceGray', fn.replace('[0]', '9 0 R'), 'unknown'],
        ['unresolved reference', '/DeviceGray', '99 0 R', 'unknown'],
        ['unsupported filter', '/DeviceGray', '10 0 R', 'unknown'],
        ['distinct alternate even with unresolved tint', '/DeviceRGB', '99 0 R', 'fail'],
        ['different function despite incomplete alternate', '99 0 R', fn.replace('/N 1', '/N 2'), 'fail'],
    ]) {
        const bytes = appendPdfRevision(makePdf(xml), new Map([
            [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 8 0 R /Resources << /ColorSpace << /A '
                + first + ' /B [/Separation /Ink ' + alternate + ' ' + second + '] >> >> >>'],
            [8, '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream'],
            [9, '[9 0 R]'],
            [10, '<< /FunctionType 4 /Domain [0 1] /Range [0 1] /Filter /MadeUp /Length 3 >>\nstream\n{ }\nendstream'],
        ]));
        const report = await validatePdfA(bytes, { profile: '3u' });
        const finding = report.rules.find(rule => rule.id === '6.2.4.4-2');
        assert.equal(finding.status, expected, label + ': ' + JSON.stringify(finding));
    }
});
