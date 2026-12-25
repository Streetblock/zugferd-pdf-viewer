import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assessPdfAFile, sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { applicabilityIds, makePdfaApplicabilityCases } from './pdfa-applicability-cases.mjs';
import { makePdf } from './pdf-fixtures.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const cases = makePdfaApplicabilityCases(xml);
const ids = [...applicabilityIds].sort();

function scope(report) {
    const rules = report.rules.filter(r => r.applicability !== undefined);
    assert.deepEqual(rules.map(r => r.id).sort(), ids);
    assert.equal(new Set(report.rules.map(r => r.id)).size, report.rules.length);
    assert.equal(report.status, report.rules.some(r => r.status === 'fail') ? 'invalid' : 'partial');
    for (const r of rules) {
        assert.equal(r.specification, 'ISO 19005-3:2012');
        assert.equal(r.clause, r.id.split('-')[0]);
        if (r.applicability === 'applicable') {
            assert.ok(r.evidence && r.location && r.location !== 'PDF-Dokument', r.id);
            if (!r.id.startsWith('6.4.3-') && r.status !== 'unknown') {
                assert.ok(['pass', 'fail'].includes(r.status));
                assert.match(r.detail, r.status === 'pass' ? /kein Verstoß/ : /– Verstoß festgestellt/);
            } else {
                assert.equal(r.status, 'unknown', r.id);
                assert.match(r.detail, /inhaltliche Prüfung noch offen/);
            }
        } else if (r.applicability === 'unknown') {
            assert.equal(r.status, 'unknown');
            assert.match(r.detail, /Anwendbarkeit nicht abschließend geklärt/);
        } else {
            assert.equal(r.applicability, 'not-applicable');
            assert.equal(r.status, 'not-applicable');
            assert.ok(r.evidence);
        }
    }
    return rules;
}

for (const { name, bytes, profile, expect, applicability } of cases) {
    test(name, async () => {
        const report = await validatePdfA(bytes, { profile });
        assert.equal(report.sourceSha256, await sha256(bytes));
        const rules = scope(report);
        for (const [id, state] of Object.entries(applicability)) {
            const rule = rules.find(r => r.id === id);
            assert.equal(rule?.applicability, state, JSON.stringify(rule));
        }
        for (const [id, status] of Object.entries(expect)) {
            assert.equal(report.rules.find(r => r.id === id)?.status, status, id);
        }
        if (name === 'cmap-applicability-excessive-cid.pdf') {
            assert.equal(report.status, 'invalid');
            assert.deepEqual(report.rules.filter(r => r.status === 'fail').map(r => r.id), ['6.1.13-10']);
        }
    });
}

test('All scope rules have positive, negative and uncertain examples', () => {
    assert.equal(new Set(cases.map(c => c.name)).size, cases.length);
    for (const id of ids) {
        assert.deepEqual(new Set(cases.flatMap(c => c.applicability[id] ?? [])),
            new Set(['applicable', 'not-applicable', 'unknown']), id);
    }
});

test('A complete search requires trusted cross-references, the right worker and unique consistent evidence', () => {
    const bytes = makePdf(xml);
    const id = '6.1.13-10';
    const parser = { recoveryMode: false, xrefSectionsComplete: true };
    const no = { id, applicability: 'not-applicable', status: 'not-applicable', location: '', detail: 'No encoding CMap.' };
    const yes = { id, applicability: 'applicable', status: 'unknown', location: '/Encoding', detail: 'Encoding CMap.' };
    const trusted = { version: 1, parser, trailer: { hasEncrypt: false }, fonts: { checks: [no] } };
    const read = inspection => scope(assessPdfAFile(bytes, { inspection })).find(rule => rule.id === id);
    assert.equal(read(trusted).status, 'not-applicable');
    for (const status of ['pass', 'fail']) {
        const checked = { ...trusted, fonts: { checks: [{ ...yes, status }] } };
        assert.equal(read(checked).status, status);
        assert.equal(read({ ...checked, parser: { ...parser, recoveryMode: true } }).status, 'unknown');
    }
    for (const inspection of [
        undefined, {}, { ...trusted, version: 2 }, { ...trusted, parser: undefined },
        { ...trusted, parser: { ...parser, recoveryMode: true } },
        { ...trusted, parser: { ...parser, xrefSectionsComplete: false } },
        { ...trusted, trailer: { hasEncrypt: true } }, { ...trusted, fonts: undefined, colors: trusted.fonts },
        ...[[], [no, no], [no, yes], [{ ...no, detail: '' }], [{ ...no, status: 'pass' }],
            [{ ...yes, location: '' }], [{ ...yes, applicability: 'unknown', status: 'fail' }],
            [{ ...yes, status: 'pass', detail: ' ' }], [{ ...no, applicability: 'applicable' }],
        ].map(checks => ({ ...trusted, fonts: { checks } })),
    ]) {
        const rule = read(inspection);
        assert.equal(rule.applicability, 'unknown');
        assert.equal(rule.evidence, undefined);
    }
});

test('A missing worker result cannot establish an absence in any profile', () => {
    for (const profile of ['3a', '3b', '3u', null]) {
        assert.ok(scope(assessPdfAFile(makePdf(xml), { profile })).every(r => r.applicability === 'unknown'));
    }
});
