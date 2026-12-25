import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { extractInvoice, loadPdfRuntime } from '../src/pdf-validation.mjs';
import { makeTextPdf } from './hybrid-text-fixtures.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const foreign = xml.replace('<ram:CountryID>DE', '<ram:CountryID>AT');
const id = 'BR-HYBRID-21';

async function inspect(mode, expected, source = xml, options = {}) {
    const { content, pdfReport } = await extractInvoice(makeTextPdf(source, mode), { ...adapter, ...options });
    assert.equal(content, source);
    const { versions, presentation } = pdfReport.hybrid;
    assert.ok(!versions['2.5.2'].rules.some(r => r.id === id));
    const rules = versions['2.6.0'].rules.filter(r => r.id === id);
    assert.equal(rules.length, 1);
    const [rule] = rules;
    assert.equal(rule.stage, 'presentation');
    assert.equal(rule.status, expected, mode + ' ' + JSON.stringify(presentation));
    assert.equal(rule.exception, expected === 'warning' ? 'BR-FX-DE-03' : undefined);
    assert.equal(presentation.satisfied, expected === 'unknown' ? null : expected === 'pass');
    assert.doesNotMatch(JSON.stringify(presentation), /TEST-2026-001|119[,.]00/);
    const issues = pdfReport.issues.filter(i => i.rule === id);
    assert.deepEqual(issues.map(i => [i.release, i.severity, i.exception]), ['warning', 'fail'].includes(expected)
        ? [['2.6.0', expected === 'fail' ? 'error' : 'warning', rule.exception]] : []);
    return pdfReport;
}

test('BR-HYBRID-21 recognizes painted invoice text, a small logo and text inside a Form XObject', async () => {
    for (const mode of ['visible', 'logo', 'form']) {
        const report = await inspect(mode, 'pass');
        const { pageCount, pages } = report.hybrid.presentation;
        assert.equal(pageCount, 1);
        assert.equal(pages[0].number, 1);
        assert.ok(pages[0].textRuns > 0);
        assert.equal(pages[0].images, mode === 'logo' ? 1 : 0);
        assert.ok(pages[0].matches.includes('BT-1') && pages[0].matches.includes('BT-112'));
        // Text evidence must not hide an unrelated, unembedded Helvetica.
        assert.ok(report.pdfA.rules.some(r => r.id === '6.2.11.4.1-1' && r.status === 'fail'));
    }
});

test('BR-HYBRID-21 finds a split TJ identifier and a grouped balance on another page', async () => {
    const source = xml.replace('<ram:DuePayableAmount>119.00', '<ram:DuePayableAmount>1119.00');
    const { hybrid } = await inspect('split', 'pass', source);
    assert.equal(hybrid.presentation.pageCount, 2);
    assert.deepEqual(hybrid.presentation.pages.map(p => p.matches), [['BT-1'], ['BT-115']]);
    await inspect('split', 'unknown'); // 119.00 must not match the tail of 1,119.00.
});

test('BR-HYBRID-21 rejects image-only pages even with hidden OCR and relaxes only for DE/DE', async () => {
    for (const mode of ['scan', 'ocr']) {
        const report = await inspect(mode, 'warning');
        const [page] = report.hybrid.presentation.pages;
        assert.equal(page.images, 1);
        assert.equal(page.textRuns, 0);
        assert.equal(page.hiddenRuns, mode === 'ocr' ? 1 : 0);
        assert.deepEqual(page.matches, []);
        const strict = await inspect(mode, 'fail', foreign, { germanApplication: true });
        assert.equal(strict.hybrid.versions['2.6.0'].status, 'fail');
        assert.equal(strict.status, 'partial'); // The failure applies only to 2.6.0.
    }
});

test('BR-HYBRID-21 leaves ambiguous, non-textual and obscured presentations open', async t => {
    for (const mode of ['mixed', 'blank', 'paths', 'header', 'clipped', 'offPage', 'zeroFont', 'zeroScale',
        'clipOnly', 'degenerate', 'transparent', 'layer', 'unreadable', 'skew', 'collapsed', 'lineClip', 'covered',
        'longerId', 'negative']) {
        await t.test(mode, async () => { await inspect(mode, 'unknown'); });
    }
});

test('BR-HYBRID-21 needs specific, unambiguous header markers without deciding semantic equivalence', async () => {
    for (const source of [
        xml.replace('TEST-2026-001', 'OTHER'),
        xml.replace('TEST-2026-001', 'TEST-2026-001</ram:ID><ram:ID>OTHER'),
        xml.replaceAll('119.00', '19.00'),
        xml.replaceAll('119.00', '-119.00'),
    ]) await inspect('visible', 'unknown', source);
});

test('A failed or over-budget display inspection preserves the original invoice and releases the worker', async () => {
    const runtime = await loadPdfRuntime();
    for (const overBudget of [true, false]) {
        let destroyed = 0, pageRead = false;
        const pdfjs = { ...runtime, getDocument(options) {
            if (!options.stopAtErrors) return runtime.getDocument(options);
            assert.equal(options.isEvalSupported, false);
            return {
                promise: Promise.resolve({
                    numPages: overBudget ? 101 : 1,
                    getPage() { pageRead = true; throw new Error('unreadable'); },
                }),
                async destroy() { destroyed++; },
            };
        } };
        const report = await inspect('visible', 'unknown', xml, { pdfjs });
        assert.equal(destroyed, 1);
        assert.equal(pageRead, !overBudget);
        assert.deepEqual(report.hybrid.presentation.pages, []);
        assert.equal(report.hybrid.versions['2.5.2'].status, 'fail');
        assert.equal(report.hybrid.versions['2.5.2'].rules.find(r => r.id === 'BR-HYBRID-02').status, 'fail');
        assert.ok(report.pdfA.rules.some(r => r.id === '6.2.11.4.1-1' && r.status === 'fail'));
    }
});

test('Pending JPEG 2000 checks alone do not block text inspection', async () => {
    const { inspectInvoiceText } = await import('../src/hybrid-text.mjs');
    const pdfjs = await loadPdfRuntime();
    const parser = { recoveryMode: false, xrefSectionsComplete: true };
    const source = new Uint8Array(makeTextPdf(xml, 'visible'));
    const inspectChecks = checks => inspectInvoiceText(pdfjs, source, V.parse(xml), parser, { checks });
    const pending = { id: '6.2.8.3-1', applicability: 'applicable', status: 'unknown' };
    assert.equal((await inspectChecks([pending])).satisfied, true);
    assert.equal((await inspectChecks([pending, { id: '6.2.2-2', status: 'unknown' }])).satisfied, null);
});
