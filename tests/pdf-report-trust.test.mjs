import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { assessHybrid } from '../src/hybrid-validation.mjs';
import { extractInvoice, finalizePdfReport, isLocalPdfReport } from '../src/pdf-validation.mjs';
import { completePdfA } from '../src/pdfa-profiles.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';
import { makeHybridPdf } from './pdf-fixtures.mjs';
import { completeFixture, simulateLocalReport } from './pdfa-profile-fixture.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const { pdfReport: original } = await extractInvoice(makeHybridPdf(xml), {
    parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile,
});
const validator = await createValidator();
test.after(() => { validator.dispose(); dom.window.close(); });
const validate = (pdfReport, sourceSha256 = original.sourceSha256) =>
    validator.validateInvoice(xml, { pdfReport, sourceSha256, history: 'off' });

// Deliberately reconstruct an internally consistent report with both real
// hashes, plausible hybrid findings and a full set of green PDF/A findings.
function reconstruction() {
    const report = structuredClone(original);
    const { sourceSha256, metadata, hybrid } = report;
    report.pdfA = completeFixture('3b', sourceSha256);
    report.issues = report.issues.filter(i => !i.release);
    report.hybrid = assessHybrid(hybrid, { ...hybrid, sourceSha256, pdfA: report.pdfA, metadata,
        presentation: { ...hybrid.presentation, satisfied: true }, level: metadata.ConformanceLevel });
    finalizePdfReport(report);
    return report;
}

function expectOpen(result) {
    assert.equal(result.xmlAssessment.status, 'pass');
    assert.equal(result.summary.status, 'unknown');
    assert.equal(result.checks.find(c => c.id === 'pdf').status, 'unknown');
    assert.equal(result.assessment.layers.find(l => l.id === 'pdfa').status, 'unknown');
    for (const part of Object.values(result.assessment.technical)) {
        assert.equal(part.pdfA, 'unknown');
        assert.equal(part.status, 'unknown');
        assert.equal(part.strictStatus, 'unknown');
    }
}

test('A complete-looking PDF/A and hybrid report cannot issue its own local receipt', async () => {
    const report = reconstruction();
    assert.equal(report.status, 'valid');
    assert.ok(completePdfA(report.pdfA, '3b', original.sourceSha256));
    assert.ok(Object.values(report.hybrid.versions).every(v => v.status === 'pass'));
    // Even the isolated positive-path test double has no authority here.
    assert.equal(isLocalPdfReport(simulateLocalReport(report)), false);
    for (const input of [report, structuredClone(report), JSON.parse(JSON.stringify(report))]) {
        const result = await validate(Object.freeze(input));
        expectOpen(result);
        assert.ok(result.assessment.layers.filter(l => l.id.startsWith('hybrid-')).every(l => l.status === 'unknown'));
        assert.notEqual(result.pdfValidation, input);
    }
});

test('Incomplete, duplicated and malformed report entries cannot replace a missing check', async () => {
    for (const edit of [
        p => { p.pdfA.rules = [{ id: 'TEST-ONLY', status: 'pass' }]; },
        p => { p.pdfA.rules = { some: true }; },
        p => { p.pdfA.rules[1] = p.pdfA.rules[0]; },
        p => { delete p.pdfA.sourceSha256; },
        p => { p.checks = [null]; delete p.issues; },
        p => { p.checks = {}; p.issues = {}; },
        p => { p.hybrid.versions['2.6.0'].rules = {}; p.hybrid.versions['2.5.2'].rules = [null]; },
        p => { p.hybrid.attachments = {}; p.hybrid.presentation = {}; },
    ]) {
        const copy = reconstruction();
        edit(copy);
        expectOpen(await validate(copy));
    }
});

test('A failed PDF/A finding or duplicate failed outer check dominates a positive label in either order', async () => {
    for (const key of ['checks', 'rules']) {
        for (const first of [true, false]) {
            const copy = reconstruction();
            const rows = key === 'checks' ? copy.checks : copy.pdfA.rules;
            const row = key === 'checks' ? rows.find(r => r.id === 'pdf') : rows[0];
            rows[first ? 'unshift' : 'push']({ ...row, status: 'fail' });
            const result = await validate(copy);
            assert.equal(result.summary.status, 'fail');
            assert.ok(Object.values(result.assessment.technical).every(v => v.pdfA === 'fail' && v.status === 'fail'));
        }
    }
});

test('The source, embedded XML and PDF/A digests must match even for diagnostic results', async () => {
    const other = 'a'.repeat(64);
    await assert.rejects(validate(original, [original.sourceSha256]), /Prüfsumme/);
    await assert.rejects(validate({ ...original, xmlSha256: other }), /Prüfsumme/);
    await assert.rejects(validate({ ...original, sourceSha256: other }, other), /Prüfsumme/);
    const report = reconstruction();
    const pending = validate(report);
    report.pdfA.rules[0].status = 'fail';
    report.xmlSha256 = other;
    expectOpen(await pending);
});

test('Only the built-in extractor can issue an immutable receipt for a future full engine', async t => {
    const instance = new URL('../src/pdf-validation.mjs?receipt-test', import.meta.url).href;
    const hooks = registerHooks({
        resolve(specifier, context, next) {
            if (context.parentURL === instance && specifier === './pdfa-validation.mjs') {
                return { url: new URL('./pdfa-profile-fixture.mjs', import.meta.url).href, shortCircuit: true };
            }
            return next(specifier, context);
        }
    });
    t.after(() => hooks.deregister());
    const extractor = await import(instance);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    t.after(() => {
        if (previous) Object.defineProperty(globalThis, 'window', previous);
        else delete globalThis.window;
    });
    globalThis.window = dom.window;
    const bytes = makeHybridPdf(xml);
    const { pdfReport } = await extractor.extractInvoice(bytes);
    assert.ok(extractor.isLocalPdfReport(pdfReport));
    assert.equal(isLocalPdfReport(pdfReport), false);
    assert.equal(extractor.isLocalPdfReport(structuredClone(pdfReport)), false);
    assert.throws(() => { pdfReport.pdfA.rules[0].status = 'fail'; }, TypeError);
    assert.throws(() => { pdfReport.hybrid.versions['2.6.0'].rules.pop(); }, TypeError);
    const { pdfReport: supplied } = await extractor.extractInvoice(bytes, {
        parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile,
    });
    assert.equal(supplied.pdfA.status, 'valid');
    assert.equal(extractor.isLocalPdfReport(supplied), false);
});
