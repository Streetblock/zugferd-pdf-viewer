import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { collectInvoiceAttachments } from '../src/invoice-attachments.mjs';
import { extractInvoice, sha256 } from '../src/pdf-validation.mjs';
import { declaredPdfAProfile } from '../src/hybrid-validation.mjs';
import { inspectPdfAInventory } from '../src/pdfa-profiles.mjs';
import { assessGermanVat, assessPlausibility, createValidator } from '../src/xml-validator/node.mjs';
import { applicabilityIds } from './pdfa-applicability-cases.mjs';

// Run every original FeRD PDF in both modes. Keep both rule lists identical
// apart from the two explicitly allowed changes to the 2.6.0 assessment.
function assertCompatibility(strict, compatible) {
    assert.equal(strict.hybrid.compatibilityMode, false);
    assert.equal(compatible.hybrid.compatibilityMode, true);
    assert.equal(compatible.xmlSha256, strict.xmlSha256);
    assert.deepEqual(compatible.pdfA, strict.pdfA);
    assert.deepEqual(compatible.hybrid.versions['2.5.2'], strict.hybrid.versions['2.5.2']);
    const { versions, application, profile, relationship } = strict.hybrid;
    const original = versions['2.6.0'];
    const current = compatible.hybrid.versions['2.6.0'];
    assert.equal(current.strictStatus, original.status);
    const png = strict.files.some(f => f.filename.value.endsWith('.png'));
    const data = application === 'DE' && relationship === 'Data' && ['BASIC', 'EN 16931', 'EXTENDED'].includes(profile);
    const expected = original.rules.map(rule => {
        assert.equal(rule.strictStatus, rule.status);
        const compatibility = rule.id === 'BR-HYBRID-11' && data ? 'Data'
            : rule.id === 'BR-HYBRID-19' && png ? 'PNG' : null;
        if (!compatibility) return rule;
        assert.equal(rule.status, 'fail');
        return { ...rule, compatibility, effectiveSeverity: 'warning', status: 'warning' };
    });
    assert.deepEqual(current.rules, expected);
    // All samples have unresolved PDF/A evidence even after applying the exceptions.
    assert.equal(current.status, expected.some(r => r.status === 'fail') ? 'fail' : 'unknown');
}

export async function createHarness(t, { checkDisplay = false } = {}) {
    const dom = new JSDOM('', { runScripts: 'outside-only' });
    t.after(() => dom.window.close());
    dom.window.TextDecoder = TextDecoder;
    dom.window.eval(await readFile(new URL('../src/xml-rule-pins.js', import.meta.url), 'utf8'));
    dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
    dom.window.eval(await readFile(new URL('../src/lib.js', import.meta.url), 'utf8'));
    const V = dom.window.InvoiceValidation;
    const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
    const validator = await createValidator();
    t.after(() => validator.dispose());

    // Count sources and distinct downloads per hybrid invoice. The XML-only
    // checks below cover both the separate XMLs and the embedded originals.
    const downloads = { pdf: 0, xml: 0, files: 0 };
    async function extract(bytes) {
        const invoice = await extractInvoice(bytes, adapter);
        if (checkDisplay) {
            await assertDownloads(V.parse(invoice.content), invoice, downloads);
            const compatible = await extractInvoice(bytes, { ...adapter, compatibilityMode: true });
            assertCompatibility(invoice.pdfReport, compatible.pdfReport);
        }
        return invoice;
    }

    async function validateXml(bytes, options = {}) {
        let sourceText;
        const report = await validator.validateXml(bytes, { ...options, onSourceText: text => { sourceText = text; } });
        if (checkDisplay) {
            const original = V.decode(bytes);
            const data = new dom.window.InvoiceXMLParser(sourceText ?? original).parse();
            const doc = V.parse(original);
            assertInvoiceDisplay(doc, data);
            await assertDownloads(doc);
        }
        return report;
    }

    return {
        viewer: V,
        decodeXml: V.decode,
        validateXml,
        validateInvoice: bytes => validator.validateInvoice(bytes),
        downloads,
        extract,
        async inspectPdf(bytes, options) {
            const sourceSha256 = await sha256(bytes);
            const { bytes: xmlBytes, content, filename, pdfReport } = await extract(bytes);
            const xmlSha256 = await sha256(xmlBytes);
            const xmlReport = await validateXml(xmlBytes, options);
            assert.equal(pdfReport.sourceSha256, sourceSha256);
            assert.equal(pdfReport.xmlSha256, xmlSha256);
            assert.equal(xmlReport.sourceSha256, xmlSha256);

            const result = { ...V.preflight(content, { isPdf: true }), sourceSha256, xmlSha256 };
            V.applyPdfReport(result, pdfReport);
            V.applyXmlReport(result, xmlReport);
            const summary = V.summary(result);
            if (checkDisplay) {
                // All 183 originals have partial PDF/A evidence. A genuine
                // XML or envelope error still takes precedence in its edition.
                const { technical, visualReview } = V.pdfAssessment(result);
                assert.equal(visualReview.status, 'manual');
                assert.equal(visualReview.rules.filter(r => r.status === 'manual').length, 2);
                for (const release of ['2.5.2', '2.6.0']) {
                    const rejected = xmlReport.status === 'invalid' || pdfReport.hybrid.versions[release].status === 'fail';
                    assert.equal(technical[release].pdfA, 'unknown');
                    assert.equal(technical[release].status, rejected ? 'fail' : 'unknown', release);
                    assert.equal(technical[release].strictStatus, technical[release].status);
                }
                assert.equal(summary.status, Object.values(technical).every(v => v.status === 'fail') ? 'fail' : 'unknown');
            }
            return { content, filename, xmlBytes, pdfReport, xmlReport, summary };
        },
    };
}

// Decode the original BG-24 values independently of the browser code. Match
// each PDF source against the worker's Filespec evidence, excluding the invoice.
async function assertDownloads(doc, { pdfAttachments, pdfReport } = {}, totals) {
    const expected = [];
    for (const field of doc.getElementsByTagNameNS('*', 'AttachmentBinaryObject')) {
        const bytes = Buffer.from(field.textContent, 'base64');
        const reference = field.parentNode.getElementsByTagNameNS('*', 'IssuerAssignedID')[0].textContent.trim();
        expected.push(['xml', field.getAttribute('filename'), field.getAttribute('mimeCode'), reference, bytes.length, await sha256(bytes)]);
    }
    if (pdfReport) {
        for (const file of pdfReport.files) {
            if (file.id === pdfReport.hybrid.attachments.primaryId) continue;
            const [stream] = file.embeddedFiles;
            expected.push(['pdf', file.filename.value, stream.subtype.value, file.ref, stream.byteLength, stream.sha256]);
        }
        assert.ok(!Object.hasOwn(pdfReport, 'pdfAttachments'));
    }
    const { files, issues } = await collectInvoiceAttachments(doc, pdfAttachments);
    assert.deepEqual(issues, []);
    assert.equal(new Set(files.map(file => file.sha256)).size, files.length);
    const actual = [];
    for (const file of files) {
        assert.ok(file.bytes instanceof Uint8Array);
        assert.equal(await sha256(file.bytes), file.sha256);
        assert.ok(file.sources.length);
        for (const source of file.sources) {
            actual.push([source.kind, source.filename, source.mime, source.reference, file.bytes.length, file.sha256]);
        }
    }
    assert.deepEqual(actual.sort(), expected.sort());
    if (!pdfReport) return;
    totals.files += files.length;
    for (const [kind] of actual) totals[kind]++;

    // Both Elektron samples contain two names for the same PNG in the PDF
    // and a third occurrence in BG-24. The rapport is also present in both.
    if (expected.some(([, name]) => name === 'Aufmass.png')) {
        assert.equal(files.length, 2);
        const image = files.find(f => f.sha256 === '318d3068477500098625635197fd24faf306fa0c2633ac94742154c11f37e670');
        assert.equal(image.bytes.length, 123625);
        assert.equal(image.sources.length, 3);
        assert.equal(files.find(f => f !== image).sources.length, 2);
        const report = JSON.stringify(pdfReport, (key, value) => {
            assert.ok(!ArrayBuffer.isView(value) && !(value instanceof ArrayBuffer), key);
            return value;
        });
        for (const { bytes } of files) {
            assert.ok(!report.includes(Buffer.from(bytes.subarray(0, 75)).toString('base64')));
        }
    }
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

// Pinned DE sample families share the same special cases in 2.5.2 and 2.6.0.
// Separate commercial observations on the original German examples.
// The unit prices in E12 and E23 changed between the two releases.
export async function assertAmountSample({ name, bytes, profile }, version) {
    const report = await assessPlausibility(bytes);
    assert.equal(report.sourceSha256, await sha256(bytes));
    const file = name.split('/').pop();
    let expected = [];
    if (version === '2.5.2' && file.startsWith('E12_01_')) expected = [['unit-price', '-900.00'], ['unit-price', '-900.00']];
    if (version === '2.5.2' && file.startsWith('E23_01_')) expected = [['unit-price', '-163.40'], ['line-amount', '163.40']];
    if (file.startsWith('X05_03_')) expected = [['payment-date', undefined]];
    assert.deepEqual(report.findings.map(f => [f.id, f.difference]), expected, file);
    assert.equal(report.status, expected.length ? 'review' : report.open ? 'partial' : 'consistent', file);
    assert.ok(report.checked > 0, file);
    if (['MINIMUM', 'BASIC-WL'].includes(profile)) assert.ok(report.open > 0);
}

// These are expectations about XML evidence, not tax decisions by the publishers.
export async function assertVatSample({ name, bytes, profile }) {
    const report = await assessGermanVat(bytes);
    assert.equal(report.sourceSha256, await sha256(bytes));
    const file = name.split('/').pop();
    if (profile === 'MINIMUM' || /^(E12|X09|X15)_01_/.test(file)) {
        assert.equal(report.status, 'not-assessed');
        const selected = await assessGermanVat(bytes, { germanApplication: true });
        assert.equal(selected.scope, 'selected');
        if (profile === 'MINIMUM') assert.equal(checkStatus(selected, 'restricted-profile'), 'review');
        else assert.equal(checkStatus(selected, 'eu-vat-ids'), 'present');
        return;
    }
    assert.equal(report.scope, 'domestic');
    assert.equal(report.status, profile === 'BASIC-WL' ? 'missing' : 'review');
    assert.equal(checkStatus(report, 'supply'), profile === 'BASIC-WL' ? 'missing' : 'present');
    if (/^(E13|X10)_01_/.test(file)) assert.equal(checkStatus(report, 'small-business'), 'review');
    if (/^(X01|E25|X03)_01_/.test(file)) assert.equal(checkStatus(report, 'supply-date'), 'review');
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

// All three archives still have outstanding PDF/A checks. Expected fatal
// findings come from the individual samples, independently of the rule list.
export function assertHybridRatings(report, { rejectBoth = false, rejectModern = false, multipleRdf = false }) {
    const { domesticDE, versions } = report.hybrid;
    assert.equal(report.pdfA.status, 'partial');
    assert.ok(inspectPdfAInventory(report.pdfA, declaredPdfAProfile(report.metadata), report.sourceSha256),
        'The partial report must still account for the entire profile');
    const pdfRules = new Map(report.pdfA.rules.map(rule => [rule.id, rule.status]));
    assert.equal(pdfRules.size, report.pdfA.rules.length, 'Unique PDF rule IDs');
    for (const id of applicabilityIds) {
        assert.equal(pdfRules.get(id), 'not-applicable', id);
        assert.equal(report.pdfA.rules.find(rule => rule.id === id).applicability, 'not-applicable', id);
    }
    assert.deepEqual([...pdfRules].filter(([, status]) => status === 'unknown').map(([id]) => id).sort(),
        multipleRdf ? ['6.6.2.1-4', 'PDF-FONT-REPERTOIRE'] : ['PDF-FONT-REPERTOIRE']);
    for (const id of ['6.1.13-7', '6.2.11.2-1', '6.2.11.2-2', '6.2.11.2-3', '6.2.11.2-7',
        '6.2.11.3.2-1', '6.2.11.5-1', '6.6.2.1-5', '6.6.4-1', '6.6.4-2', '6.6.4-3']) {
        assert.equal(pdfRules.get(id), 'pass', id);
    }
    for (const id of ['6.2.11.3.3-2', '6.2.11.4.2-1', '6.2.11.4.2-2', '6.2.11.6-1']) {
        assert.equal(pdfRules.get(id), 'not-applicable', id);
    }
    assert.equal(checkStatus(report, 'pdf'), 'unknown');
    for (const release of ['2.5.2', '2.6.0']) {
        const modern = release === '2.6.0';
        const { status, rules } = versions[release];
        const expected = Array.from({ length: modern ? 22 : 15 }, (_, i) => String(i + 1).padStart(2, '0'));
        expected.push('DE-01', 'DE-02', 'FR-01');
        assert.deepEqual(rules.map(r => r.id).filter(id => id.startsWith('BR-HYBRID-')).sort(),
            expected.map(number => 'BR-HYBRID-' + number), release);
        const rule = number => rules.find(r => r.id === 'BR-HYBRID-' + number);
        assert.equal(rule('01').severity, 'info', release);
        assert.equal(rule('02').severity, 'fatal', release);
        assert.equal(rule('02').effectiveSeverity, 'fatal', release);
        assert.equal(rule('02').exception, undefined, release);
        assert.equal(rule('02').status, 'unknown', release);
        if (modern) {
            for (const number of ['17', '18']) {
                assert.equal(rule(number).status, 'manual', number);
                assert.equal(rule(number).severity, 'fatal', number);
                assert.equal(rule(number).effectiveSeverity, domesticDE && number === '17' ? 'warning' : 'fatal', number);
            }
        }
        assert.equal(status, rejectBoth || (modern && rejectModern) ? 'fail' : 'unknown', release);
    }
}

// The German archives also include cross-border invoices and omit BT-55
// in MINIMUM. The language of the package must not select the German rules.
export function assertNationalRules(report, { name, profile }) {
    const { sellerCountry, buyerCountry, versions } = report.hybrid;
    assert.equal(sellerCountry, /\/(E12|X09)_01_/.test(name) ? 'GB' : 'DE');
    assert.equal(buyerCountry, profile === 'MINIMUM' ? null : name.includes('/X15_01_') ? 'AT' : 'DE');
    const domestic = sellerCountry === 'DE' && buyerCountry === 'DE';
    assert.equal(report.hybrid.domesticDE, domestic);
    const excluded = profile === 'BASIC-WL';
    const expected = [
        ['BR-HYBRID-DE-01', profile === 'MINIMUM' ? 'unknown' : domestic ? 'pass' : 'not-applicable'],
        ['BR-HYBRID-DE-02', domestic ? (excluded ? 'fail' : 'pass') : 'not-applicable'],
        ['BR-HYBRID-FR-01', 'not-applicable'],
    ];
    for (const release of ['2.5.2', '2.6.0']) {
        const rules = versions[release].rules.filter(r => r.stage === 'national');
        assert.deepEqual(rules.map(r => [r.id, r.status]), expected, release);
        assert.ok(rules.every(r => !r.exception), release);
        if (profile === 'MINIMUM') assert.match(rules[0].message, /MINIMUM/);
        const issues = report.issues.filter(i => i.stage === 'national' && i.release === release);
        assert.deepEqual(issues.map(i => [i.rule, i.severity]), excluded ? [['BR-HYBRID-DE-02', 'error']] : [], release);
    }
}

// These are Filespecs in the PDFs, independent of BG-24 binaries in the XML
// and of any separate companion files in the ZIP.
function supportingFilenames(name, fnfe252) {
    if (/^(XR01_01|XRECHNUNG)_Betriebskostenabrechnung_/.test(name)) return ['Betriebskostenabrechnung.pdf'];
    if (/^(XR03_01|XRECHNUNG)_Elektron_/.test(name)) return ['Aufmass.png', 'EN16931_Elektron_Aufmass.png', 'ElektronRapport.pdf'];
    if (/^(XR04_01|XRECHNUNG)_Reisekostenabrechnung_/.test(name)) return ['Hotelrechnung-Immo.pdf', 'Taxi-Nue-und-Berlin.pdf'];
    if (fnfe252) return [];
    if (name.startsWith('E04_01_')) return ['Betriebskostenabrechnung_2025.pdf'];
    if (name.startsWith('E08_01_')) return ['Aufmass.pdf'];
    if (/^X01_0[123]_/.test(name)) return ['Mietvertrag.pdf', 'NKD_2026.pdf', 'VIP_2026.pdf'];
    if (/^X05_0[1236]_/.test(name)) return ['Zahlungsaufstellung.pdf'];
    return [];
}

export function assertAttachmentRules(report, { name, profile }, { fnfe252 = false } = {}) {
    const basename = name.split('/').at(-1);
    const invoice = profile === 'XRECHNUNG' ? 'xrechnung.xml' : 'factur-x.xml';
    const extra = supportingFilenames(basename, fnfe252);
    const singleAF = fnfe252 && ['MINIMUM', 'BASIC-WL', 'XRECHNUNG'].includes(profile);
    // The 51 older PDFs without FX metadata also use application/xml.
    const applicationXml = fnfe252 && !singleAF && !/^(E04|E14)_01_/.test(basename);
    const mime = applicationXml ? 'application/xml' : 'text/xml';
    const { attachments, presentation, versions } = report.hybrid;
    assert.equal(presentation.satisfied, true, basename + ' ' + JSON.stringify(presentation));
    assert.equal(presentation.pages.length, presentation.pageCount);
    assert.ok(presentation.pages.every(p => p.textRuns > 0 && !p.images), basename);
    assert.ok(presentation.pages[0].matches.includes('BT-1'), basename);
    assert.ok(presentation.pages.some(p => p.matches.some(id => ['BT-112', 'BT-115'].includes(id))), basename);
    const { primaryId, files } = attachments;
    assert.deepEqual(attachments.conflicts, []);
    assert.deepEqual(attachments.open, []);
    assert.deepEqual(attachments.mimeTypes, [mime]);
    assert.deepEqual(files.map(f => f.filename).sort(), [invoice, ...extra].sort());
    assert.equal(new Set(files.map(f => f.id)).size, files.length);
    assert.equal(report.files.length, files.length);
    assert.equal(report.nameTreeEntries.length, files.length);
    assert.equal(report.associatedFiles.length, files.length * (singleAF ? 1 : 2));
    for (const file of files) {
        const primary = file.filename === invoice;
        const raw = report.files.find(f => f.id === file.id);
        assert.equal(file.id === primaryId, primary);
        assert.equal(file.kind, primary ? 'primary' : 'supporting');
        assert.equal(file.readable, true);
        assert.equal(file.xmpTarget, primary && !applicationXml);
        assert.equal(file.catalogReferences, singleAF ? 1 : 2);
        assert.deepEqual(file.nameTreeKeys, [file.filename]);
        assert.equal(raw.filename.value, file.filename);
        assert.equal(raw.unicodeFilename.value, file.filename);
        // A repeated reference to one Filespec is still a single attachment.
        assert.ok(raw.ref);
        assert.deepEqual(report.associatedFiles.filter(a => a.fileId === file.id).map(a => a.ref),
            Array(file.catalogReferences).fill(raw.ref));
        assert.deepEqual(report.nameTreeEntries.filter(n => n.fileId === file.id).map(n => [n.key.value, n.ref]),
            [[file.filename, raw.ref]]);
        assert.deepEqual(raw.embeddedFiles.map(e => e.key), primary && singleAF ? ['F', 'UF'] : ['F']);
        if (primary) {
            assert.ok(raw.embeddedFiles.every(e => e.sha256 === report.xmlSha256 && e.subtype.value === mime));
            assert.equal(new Set(raw.embeddedFiles.map(e => e.ref)).size, 1);
        } else {
            assert.equal(raw.relationship.value, fnfe252 ? 'Unspecified' : 'Data');
            assert.equal(raw.embeddedFiles[0].subtype.value, file.filename.endsWith('.png') ? 'image/png' : 'application/pdf');
            const png = file.filename.endsWith('.png');
            assert.deepEqual(file.formats, [{ key: 'F', format: png ? 'png' : 'pdf', mime: png ? 'image/png' : 'application/pdf',
                status: png ? 'fail' : 'pass' }]);
        }
    }
    // The two PNGs are separate Filespecs even though their payloads match.
    const images = report.files.filter(f => f.filename.value.endsWith('.png'));
    if (images.length) {
        assert.equal(images.length, 2);
        assert.notEqual(images[0].ref, images[1].ref);
        assert.equal(images[0].embeddedFiles[0].sha256, images[1].embeddedFiles[0].sha256);
    }
    for (const release of ['2.5.2', '2.6.0']) {
        const { rules } = versions[release];
        const statuses = id => rules.filter(r => r.id === id).map(r => r.status);
        assert.deepEqual(statuses('BR-HYBRID-12'), [release === '2.5.2' && applicationXml ? 'fail' : 'pass'], release);
        assert.deepEqual(statuses('BR-HYBRID-13'), ['pass'], release + ' · ' + basename);
        assert.deepEqual(statuses('BR-HYBRID-16'), release === '2.6.0' ? ['pass'] : [], release);
        const current = release === '2.6.0';
        assert.deepEqual(statuses('BR-HYBRID-19'), current ? [images.length ? 'fail' : 'pass'] : [], basename);
        assert.deepEqual(statuses('BR-HYBRID-20'), current ? ['pass'] : [], basename);
        assert.deepEqual(statuses('BR-HYBRID-21'), current ? ['pass'] : [], basename);
        assert.deepEqual(statuses('BR-HYBRID-22'), current ? ['pass'] : [], basename);
        assert.deepEqual(statuses('§ 6.4'), !current && extra.length ? [images.length ? 'unknown' : 'pass'] : [], basename);
        if (images.length && current) {
            const issue = report.issues.find(i => i.release === release && i.rule === 'BR-HYBRID-19');
            assert.equal(issue.severity, 'error');
            for (const image of images) assert.ok(issue.message.includes('„' + image.filename.value + '“'));
        }
    }
}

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
