import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { extractInvoice, sha256 } from '../src/pdf-validation.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';

export async function createHarness(t, { checkDisplay = false } = {}) {
    const dom = new JSDOM('', { runScripts: 'outside-only' });
    t.after(() => dom.window.close());
    dom.window.TextDecoder = TextDecoder;
    dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
    dom.window.eval(await readFile(new URL('../src/lib.js', import.meta.url), 'utf8'));
    const V = dom.window.InvoiceValidation;
    const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
    const validator = await createValidator();
    t.after(() => validator.dispose());

    async function validateXml(bytes, options = {}) {
        let sourceText;
        const report = await validator.validateXml(bytes, { ...options, onSourceText: text => { sourceText = text; } });
        if (checkDisplay) {
            const original = V.decode(bytes);
            const data = new dom.window.InvoiceXMLParser(sourceText ?? original).parse();
            assertInvoiceDisplay(V.parse(original), data);
        }
        return report;
    }

    return {
        decodeXml: V.decode,
        validateXml,
        extract: bytes => extractInvoice(bytes, adapter),
        async inspectPdf(bytes, options) {
            const sourceSha256 = await sha256(bytes);
            const { bytes: xmlBytes, content, pdfReport } = await extractInvoice(bytes, adapter);
            const xmlSha256 = await sha256(xmlBytes);
            const xmlReport = await validateXml(xmlBytes, options);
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

// Read the actual header fields independently for every standalone and embedded XML.
// In particular E07 has a negative balance and X04/X08 start with an undated discount.
function assertInvoiceDisplay(doc, data) {
    const first = (node, name) => node.getElementsByTagNameNS('*', name)[0];
    const text = (node, name) => first(node, name)?.textContent.trim() || null;
    const type = text(first(doc, 'ExchangedDocument'), 'TypeCode');
    assert.equal(data.invoiceTypeCode, type);
    if (type === '380') assert.equal(data.invoiceTypeLabel, 'Rechnung');
    if (type === '384') assert.equal(data.invoiceTypeLabel, 'Korrekturrechnung');

    const settlement = first(doc, 'ApplicableHeaderTradeSettlement');
    const sums = first(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    assert.equal(data.currency, text(settlement, 'InvoiceCurrencyCode'));
    assert.equal(data.grandTotalAmount, text(sums, 'GrandTotalAmount'), 'BT-112');
    assert.equal(data.totalPrepaidAmount, text(sums, 'TotalPrepaidAmount'), 'BT-113');
    assert.equal(data.roundingAmount, text(sums, 'RoundingAmount'), 'BT-114');
    assert.equal(data.duePayableAmount, text(sums, 'DuePayableAmount'), 'BT-115');

    const terms = settlement.getElementsByTagNameNS('*', 'SpecifiedTradePaymentTerms');
    assert.equal(data.paymentTerms.length, terms.length);
    for (const [i, term] of Array.from(terms).entries()) {
        const due = first(term, 'DueDateDateTime');
        const date = due && text(due, 'DateTimeString');
        assert.equal(data.paymentTerms[i].dueDate, date ? date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$3.$2.$1') : null);
        assert.equal(data.paymentTerms[i].description, text(term, 'Description'));
        assert.equal(data.paymentTerms[i].amount, text(term, 'PartialPaymentAmount'));
    }
}

export function assertValidXml(report, profile) {
    assert.equal(report.status, 'valid', JSON.stringify(report.issues));
    assert.equal(report.profile, profile);
    assert.equal(report.xsd.status, 'valid');
    assert.equal(report.schematron.status, 'valid');
    assert.ok(report.schematron.fired > 0, 'Schematron must execute rules');
}

export function assertBothReleases(report, profile) {
    assert.equal(report.status, 'valid', JSON.stringify(report.issues));
    for (const release of ['2.5.2', '2.6.0']) {
        const part = report.versions[release];
        assertValidXml(part, profile);
        assert.equal(part.release, release);
        assert.equal(part.sourceSha256, report.sourceSha256);
    }
}

export const checkStatus = (report, id) => report.checks.find(check => check.id === id)?.status;

// The two 2.6.0 archives have complete FX declarations. The FNFE archive
// also exercises absent declarations and the misspelled EN 16931 code.
export function assertXmpRules(report, { absent = false, badLevel = false, domestic = false } = {}) {
    assert.equal(report.metadata.extension.valid, !absent);
    if (!absent) {
        assert.equal(report.metadata.extension.uri, 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#');
        assert.equal(report.metadata.extension.prefix, 'fx');
    }
    for (const release of ['2.5.2', '2.6.0']) {
        const { rules } = report.hybrid.versions[release];
        for (const number of ['03', '04', '05', '06', '07', '09']) {
            const id = 'BR-HYBRID-' + number;
            const rule = rules.find(r => r.id === id);
            const unknown = absent && ['04', '05'].includes(number);
            const violation = !unknown && (absent || (badLevel && number === '07'));
            const relaxed = violation && domestic && release === '2.6.0';
            const expected = unknown ? 'unknown' : relaxed ? 'warning' : violation ? 'fail' : 'pass';
            assert.equal(rule?.status, expected, release + ' ' + id);
            assert.equal(rule.exception, relaxed ? 'BR-FX-DE-03' : undefined, release + ' ' + id);
        }
    }
}
