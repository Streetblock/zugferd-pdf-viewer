import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { extractInvoice, sha256 } from '../src/pdf-validation.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';

export async function createHarness(t) {
    const dom = new JSDOM('', { runScripts: 'outside-only' });
    t.after(() => dom.window.close());
    dom.window.TextDecoder = TextDecoder;
    dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
    const V = dom.window.InvoiceValidation;
    const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
    const validator = await createValidator();
    t.after(() => validator.dispose());

    return {
        decodeXml: V.decode,
        validateXml: bytes => validator.validateXml(bytes),
        extract: bytes => extractInvoice(bytes, adapter),
        async inspectPdf(bytes) {
            const sourceSha256 = await sha256(bytes);
            const { bytes: xmlBytes, content, pdfReport } = await extractInvoice(bytes, adapter);
            const xmlSha256 = await sha256(xmlBytes);
            const xmlReport = await validator.validateXml(xmlBytes);
            assert.equal(pdfReport.sourceSha256, sourceSha256);
            assert.equal(pdfReport.xmlSha256, xmlSha256);
            assert.equal(xmlReport.sourceSha256, xmlSha256);

            const result = { ...V.preflight(content, { isPdf: true }), sourceSha256, xmlSha256 };
            V.applyPdfReport(result, pdfReport);
            V.applyXmlReport(result, xmlReport);
            return { content, pdfReport, xmlReport, summary: V.summary(result) };
        },
    };
}

export function assertValidXml(report, profile) {
    assert.equal(report.status, 'valid', JSON.stringify(report.issues));
    assert.equal(report.profile, profile);
    assert.equal(report.xsd.status, 'valid');
    assert.equal(report.schematron.status, 'valid');
    assert.ok(report.schematron.fired > 0, 'Schematron must execute rules');
}

export const checkStatus = (report, id) => report.checks.find(check => check.id === id)?.status;
