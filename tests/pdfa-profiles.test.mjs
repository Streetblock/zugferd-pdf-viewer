import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { completePdfA, inspectPdfAInventory, pdfAProfile, PDF_A_RULESET } from '../src/pdfa-profiles.mjs';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makeHybridPdf } from './pdf-fixtures.mjs';
import { completeFixture } from './pdfa-profile-fixture.mjs';

const hash = 'a'.repeat(64);
const finding = (report, id) => report.rules.find(rule => rule.id === id);

test('PDF/A-3 inventories match all three pinned veraPDF profiles independently of the worker', () => {
    // SHA-256 of lexicographically sorted clause-testNumber IDs, joined with
    // LF, no trailing line break. Source: veraPDF CLI 1.30.2, resources under
    // org/verapdf/pdfa/validation/PDFA-3{A,B,U}.xml.
    const expected = [
        ['3b', 146, 'd4130816202f0150616cf1d43577df023f1b81d73f0550942d99c67f4fb99a16'],
        ['3u', 148, '3b283563f41cacd21498d75dcf62b6867d560be83534d740ce69e98ae9d343e1'],
        ['3a', 155, '0c1e3b54c22243e6f1d8d8b1c1a0aa14e6bbf07a90d2097f93cff51c20451f39'],
    ];
    for (const [profile, size, digest] of expected) {
        const manifest = pdfAProfile(profile);
        assert.equal(manifest.profile, profile);
        assert.equal(manifest.ruleset, PDF_A_RULESET);
        assert.equal(manifest.supported, profile !== '3a');
        assert.equal(manifest.iso.length, size);
        assert.equal(createHash('sha256').update([...manifest.iso].sort().join('\n')).digest('hex'), digest);
        assert.equal(manifest.additional.length, 22);
        assert.ok(manifest.additional.includes('PDF-CMAP-WMODE'));
        assert.ok(manifest.additional.every(id => id.startsWith('PDF-')));
        assert.equal(new Set([...manifest.iso, ...manifest.additional]).size, size + 22);
        for (const array of [manifest.iso, manifest.additional, manifest.excluded, manifest.missing]) {
            assert.throws(() => array.push('INJECTED'), TypeError);
        }
        assert.throws(() => { manifest.supported = true; }, TypeError);
    }
    assert.deepEqual(pdfAProfile('3b').excluded, ['6.2.11.7.2-1', '6.2.11.7.2-2']);
    assert.deepEqual(pdfAProfile('3a').missing, pdfAProfile('3a').iso.filter(id => !pdfAProfile('3u').iso.includes(id)));
    for (const profile of [null, '4f', '3B', '__proto__']) assert.equal(pdfAProfile(profile), null);
});

test('A complete inventory alone cannot promote a local PDF/A report', async () => {
    for (const [options, status] of [[{}, 'partial'], [{ missingUF: true }, 'invalid']]) {
        const bytes = makeHybridPdf('<Invoice/>', options);
        const source = await sha256(bytes);
        const report = await validatePdfA(bytes, { profile: '3b' });
        assert.equal(report.status, status);
        assert.equal(inspectPdfAInventory(report, '3b', source), true);
        assert.equal(completePdfA(report, '3b', source), false);
        assert.equal(inspectPdfAInventory({ ...report, status: status === 'partial' ? 'invalid' : 'partial' }, '3b', source), false);
        assert.equal(inspectPdfAInventory({ ...report, status: 'valid' }, '3b', source), false);
        assert.equal(completePdfA({ ...report, coverage: 'complete' }, '3b', source), false);
    }
    const partial = { ...completeFixture('3a', hash), coverage: 'file-structure-subset', status: 'partial' };
    assert.equal(inspectPdfAInventory(partial, '3a', hash), true);
    assert.equal(completePdfA(completeFixture('3a', hash), '3a', hash), false);
    for (const profile of [null, '4f', '3a']) {
        assert.equal(completePdfA({ ...completeFixture('3b', hash), profile }, profile, hash), false);
    }
});

test('A complete report matches a single source, profile and ruleset in any row order', () => {
    for (const profile of ['3b', '3u']) {
        const report = completeFixture(profile, hash);
        report.rules.reverse();
        assert.equal(completePdfA(report, profile, hash), true);
        const other = profile === '3b' ? '3u' : '3b';
        assert.equal(completePdfA(report, other, hash), false);
        assert.equal(completePdfA({ ...report, profile: other }, other, hash), false);
        for (const source of [undefined, null, '', 'not-a-hash', hash.toUpperCase(), hash + '\n']) {
            assert.equal(completePdfA({ ...report, sourceSha256: source }, profile, source), false);
        }
        assert.equal(completePdfA(report, profile, 'b'.repeat(64)), false);
        for (const changes of [{ ruleset: undefined }, { ruleset: 'old' }, { specification: 'ISO 19005-2:2011' },
            { rules: [] }, { rules: undefined }, { rules: [{ id: 'TEST-ONLY', status: 'pass' }] }]) {
            assert.equal(completePdfA({ ...report, ...changes }, profile, hash), false);
        }
    }
});

test('Every expected rule is required exactly once, including supplemental and excluded findings', () => {
    for (const profile of ['3b', '3u']) {
        const report = completeFixture(profile, hash);
        const rules = report.rules;
        assert.equal(rules.length, 170);
        const check = rows => completePdfA({ ...report, rules: rows }, profile, hash);
        for (const [index, rule] of rules.entries()) {
            const rows = [...rules];
            rows.splice(index, 1);
            assert.equal(check(rows), false, rule.id);
            assert.equal(check([...rows, rows[0]]), false, rule.id);
            assert.equal(check([...rows, { ...rule, id: 'EXTRA' }]), false, rule.id);
            assert.equal(check([...rows, { ...rule, status: 'unknown' }]), false, rule.id);
            assert.equal(check([...rows, { ...rule, status: 'fail' }]), false, rule.id);
        }
        assert.equal(check([...rules, rules[0]]), false);
        for (const replacement of [null, undefined, {}, 'pass', { ...rules[1], status: true }]) {
            assert.equal(check([rules[0], replacement, ...rules.slice(2)]), false);
        }
        const sparse = [...rules];
        delete sparse[8];
        assert.equal(check(sparse), false);
    }
});

test('Positive reports reject conflicting applicability, evidence and mandatory exclusions', () => {
    for (const [id, changes] of [
        ['6.1.2-1', { status: 'not-applicable' }], ['6.1.3-2', { detail: '' }],
        ['6.1.3-3', { location: ' ' }], ['6.2.11.7.2-1', { status: 'pass', evidence: 'Unexpected' }],
        ['6.6.2.1-1', { evidence: undefined }], ['6.6.4-2', { status: 'not-applicable' }],
        ['6.6.4-3', { applicability: 'unknown' }], ['6.6.4-3', { clause: '6.7' }],
        ['6.4.3-1', { status: 'pass' }], ['6.4.3-2', { applicability: 'unknown' }],
        ['6.4.3-3', { applicability: undefined }], ['6.1.13-10', { evidence: ' ' }],
        ['6.2.4.4-1', { applicability: 'applicable' }], ['6.2.8.3-5', { evidence: undefined }],
        ['PDF-CATALOG', { specification: 'ISO 19005-3:2012' }], ['PDF-FONT-REPERTOIRE', { status: 'warning' }],
        ['PDF-FONT-REPERTOIRE', { evidence: undefined }], ['6.2.4.3-4', { evidence: '' }],
    ]) {
        const report = completeFixture('3b', hash);
        Object.assign(finding(report, id), changes);
        assert.equal(completePdfA(report, '3b', hash), false, id);
    }
    const report = completeFixture('3b', hash);
    for (const row of report.rules) row.status = 'not-applicable';
    assert.equal(completePdfA(report, '3b', hash), false);
});
