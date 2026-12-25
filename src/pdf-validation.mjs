import { selectInvoice, inspectAttachments } from './hybrid-attachments.mjs';
import { pdfAttachmentPayloads } from './invoice-attachments.mjs';
import { inspectInvoiceText } from './hybrid-text.mjs';
import { assessPdfAFile, loadPdfRuntime, openPdfDocument, sha256 } from './pdfa-validation.mjs';
import { inspectXmpSerialization } from './pdfa-xml.mjs';
import { describePdfAFailure } from './pdfa-profiles.mjs';
import { assessHybrid, completePdfA, declaredPdfAProfile, invoiceContext } from './hybrid-validation.mjs';
import { FX, invoiceFields, readDocumentXmp, xmpProfile, xRechnungVersion } from './hybrid-xmp.mjs';

export { completePdfA, declaredPdfAProfile, loadPdfRuntime, sha256 };
export { nationalContext } from './hybrid-validation.mjs';

// Only the extractor can issue a receipt. Report fields, including matching
// hashes, cannot establish that the local worker inspected the original bytes.
// The receipt never crosses a JSON / structured-clone boundary.
const originals = new WeakSet();
export function isLocalPdfReport(report) {
    return originals.has(report);
}

function freezeEvidence(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        for (const child of Object.values(value)) freezeEvidence(child);
    }
    return value;
}

// The PDF.js fork collects evidence for the invoice and PDF/A basis checks.
const named = (field, value) => field?.type === 'name' && field.value === value;
const string = field => field?.type === 'string' ? field.value : '';
const PDFA = 'http://www.aiim.org/pdfa/ns/id/';
// Factur-X 1.09.2 § 6.3.2 and the namespace previously accepted by the viewer.
const ZF = 'urn:zugferd:pdfa:CrossIndustryDocument:invoice:1p0#';
const ZF_HISTORICAL = 'urn:zugferd:pdfa:CrossIndustryDocument:invoice:2p0#';
const check = (id, status, title, detail) => ({ id, status, title, detail });

export async function extractInvoice(bytes, { parseXml, decodeXml, profileOf, pdfjs, germanApplication = false, compatibilityMode = false } = {}) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error('PDF muss zwischen 1 Byte und 20 MB groß sein.');
    // Supplied adapters may replace the invoice or the XMP document while
    // preserving the byte hashes. Only the viewer's own path can issue proof.
    const viewer = globalThis.window?.InvoiceValidation;
    const local = viewer && !pdfjs && !parseXml && !decodeXml && !profileOf;
    if (local) ({ parse: parseXml, decode: decodeXml, profile: profileOf } = viewer);
    if (!parseXml || !decodeXml || !profileOf) throw new Error('XML-Parseradapter für die PDF-Prüfung fehlt.');
    // Keep a private snapshot across awaits. PDF.js can transfer its own copy to a worker.
    const source = new Uint8Array(bytes);
    pdfjs ||= await loadPdfRuntime();
    const sourceSha256 = await sha256(source);
    const task = openPdfDocument(pdfjs, source.slice());
    let evidence, fileInspection, descriptions;
    try {
        const document = await task.promise;
        evidence = await document.getEmbeddedFileInspection();
        if (evidence.files?.length > 1 && !evidence.issues?.length && document.getAttachments) {
            try {
                descriptions = await document.getAttachments();
            } catch {
                // /Desc is optional. Only the inspection API establishes identity.
            }
        }
        try {
            fileInspection = await document.getPdfAFileInspection?.();
        } catch {
            // Missing file evidence leaves the affected PDF/A rules open.
        }
    } finally { await task.destroy(); }
    if (evidence.version !== 1) throw new Error('Nicht unterstützte PDF-Prüfschnittstelle.');
    const { selected, hashes, roles } = await selectInvoice(evidence, parseXml, decodeXml);
    const { file, filename, doc } = selected;
    const report = { engine: `Streetblock PDF.js ${pdfjs.version} (${pdfjs.build})`, sourceSha256, xmlSha256: selected.xmlSha256,
        checkedAt: new Date().toISOString(), scope: 'Basisprüfungen für PDF-Einbettung, nationale Profilregeln, Textdarstellung, XMP und PDF/A-Datei- und Objektregeln', status: 'partial',
        parser: evidence.parser, limits: evidence.limits, checks: [], issues: [], metadata: {}, files: [],
        limitations: ['Keine vollständige PDF/A-3-Prüfung.', 'Keine vollständigen versionsabhängigen Einbettungsregeln.',
            'Parser-Reparaturen werden noch nicht vollständig erfasst.', 'Einbettungen im Seiteninhalt und XMP-Wertetypen werden nur teilweise erfasst.',
            'Textmerkmale und Bildflächen sind Indizien. Die inhaltliche Übereinstimmung von PDF und XML bleibt manuell zu prüfen.'] };
    const add = (stage, rule, message, severity = 'error', location = '') => report.issues.push({ stage, rule, message, severity, location });
    for (const issue of evidence.issues) {
        const incomplete = ['byte-limit', 'tree-limit', 'entry-limit', 'unreadable-object', 'encrypted-stream-unavailable'].includes(issue.code);
        add('embedding', `PDF-${issue.code}`, 'PDF-Struktur konnte nicht vollständig gelesen werden: ' + issue.code, incomplete ? 'warning' : 'error', issue.path);
    }
    if (evidence.parser?.recoveryMode || evidence.parser?.xrefSectionsComplete !== true) add('embedding', 'PDF-RECOVERY', 'PDF.js musste die Querverweise reparieren oder konnte sie nicht vollständig lesen. Prüfung bleibt offen.', 'warning');
    if (new Set(evidence.nameTreeEntries.map(e => e.key?.value)).size !== evidence.nameTreeEntries.length) add('embedding', 'PDF-DUPLICATE-NAME', 'Der Namensbaum enthält doppelte Dateischlüssel.');
    if (file.relationship?.type !== 'name' || !['Alternative', 'Source', 'Data', 'Supplement', 'Unspecified'].includes(file.relationship.value)) add('embedding', 'PDF-RELATIONSHIP', 'AFRelationship fehlt oder ist kein gültiger PDF-Beziehungstyp.');
    for (const item of evidence.files) {
        const streams = [];
        for (const entry of item.embeddedFiles) streams.push({ key: entry.key, ref: entry.stream?.ref,
            type: entry.stream?.type, subtype: entry.stream?.subtype, byteLength: entry.stream?.bytes?.length ?? null,
            sha256: hashes.get(entry.stream?.bytes) ?? null });
        report.files.push({ ...item, embeddedFiles: streams });
    }
    report.nameTreeEntries = evidence.nameTreeEntries;
    report.associatedFiles = evidence.associatedFiles;
    const meta = evidence.metadata;
    let xmpDocument;
    const context = invoiceContext(doc, profileOf, germanApplication === true);
    report.profile = context.profile;
    const isXRechnung = !!xRechnungVersion(context.profileId);
    if (!meta?.bytes) add('metadata', 'XMP-MISSING', 'Keine lesbaren XMP-Metadaten vorhanden.', evidence.issues.some(i => i.path.startsWith('/Metadata')) ? 'warning' : 'error');
    else {
        report.metadata.sourceSha256 = await sha256(meta.bytes);
        report.metadata.byteLength = meta.bytes.length;
        if (!named(meta.type, 'Metadata') || !named(meta.subtype, 'XML')) add('metadata', 'XMP-TYPE', 'Der Metadatenstream ist nicht korrekt als Metadata/XML gekennzeichnet.');
        try {
            const xmp = parseXml(decodeXml(meta.bytes));
            xmpDocument = xmp;
            const conventions = [FX, ZF, ZF_HISTORICAL];
            const packet = readDocumentXmp(xmp, conventions);
            if (packet.graphCount > 1) add('metadata', 'XMP-RDF-MULTIPLE',
                'Das XMP enthält mehrere RDF-Blöcke. Die XMP-Spezifikation von 2005 empfiehlt einen gemeinsamen Block.', 'warning');
            const one = (ns, key) => {
                const value = packet.value(ns, key);
                if (!value?.trim()) {
                    // FX instance fields have their own release-specific rules.
                    if (ns !== FX) add('metadata', 'XMP-FIELD', `${key} fehlt, ist leer, mehrfach oder kein einfacher Text.`);
                    return '';
                }
                return ns === PDFA ? value.trim() : value;
            };
            report.metadata.part = one(PDFA, 'part');
            report.metadata.conformance = one(PDFA, 'conformance');
            if (!declaredPdfAProfile(report.metadata)) {
                add('metadata', 'XMP-PDFA-ID', 'Die XMP-Kennung bezeichnet kein PDF/A-3a, PDF/A-3b, PDF/A-3u oder PDF/A-4f.');
            }
            const namespaces = conventions.filter(ns => packet.hasInvoice(ns));
            if (namespaces.length !== 1) add('metadata', 'XMP-FORMAT', 'Keine eindeutigen unterstützten Factur-X-/ZUGFeRD-2-Metadaten erkannt.', 'warning');
            // A readable packet without invoice fields is evidence of their
            // absence. A legacy convention or an ambiguous packet is not.
            if (!namespaces.length || (namespaces.length === 1 && namespaces[0] === FX)) {
                report.metadata.extension = packet.extension;
            }
            if (namespaces.length === 1) {
                const ns = namespaces[0];
                report.metadata.namespace = ns;
                for (const key of invoiceFields) report.metadata[key] = one(ns, key);
                const expected = isXRechnung ? 'XRECHNUNG' : xmpProfile(report.profile);
                if (!expected) add('metadata', 'XMP-PROFILE-UNSUPPORTED', 'Der XMP-Profilabgleich wird für dieses XML-Profil noch nicht unterstützt.', 'warning');
                if (ns !== FX) {
                    if (isXRechnung) add('metadata', 'XMP-FORMAT', 'Das Referenzprofil XRECHNUNG erfordert den Factur-X-XMP-Namensraum.');
                    if (report.metadata.DocumentType !== 'INVOICE') add('metadata', 'XMP-DOCUMENT-TYPE', 'Die XMP-Metadaten bezeichnen keine Rechnung (INVOICE).');
                    if (expected && report.metadata.ConformanceLevel !== expected) add('metadata', 'XMP-PROFILE', 'Der ZUGFeRD-Profilwert passt nicht zum XML.');
                    if (!['2p0', '2.0'].includes(report.metadata.Version)) add('metadata', 'XMP-VERSION', 'Diese ZUGFeRD-Metadatenversion ist noch nicht durch die Basisprüfung abgedeckt.', 'warning');
                }
            }
        } catch (error) { add('metadata', 'XMP-PARSE', 'XMP-XML ist nicht sicher lesbar: ' + error.message); }
    }
    const { namespace, DocumentFileName, ConformanceLevel } = report.metadata;
    // BR-HYBRID-02 permits 4f. A declaration is not proof of conformity, and
    // applying the PDF/A-3 rules to PDF 2.0 would produce spurious failures.
    const profile = declaredPdfAProfile(report.metadata);
    let pdfA;
    if (profile === '4f') {
        pdfA = { profile, coverage: 'none', status: 'unsupported', rules: [] };
        add('pdf', 'PDF-A-UNSUPPORTED', 'Die Prüfung von PDF/A-4f wird noch nicht unterstützt.', 'warning');
    } else {
        const xmpSerialization = await inspectXmpSerialization(fileInspection?.version === 1 ? fileInspection.metadata : undefined);
        pdfA = assessPdfAFile(source, { inspection: fileInspection, xmpDocument, xmpSerialization, profile });
    }
    pdfA.sourceSha256 = sourceSha256;
    report.pdfA = pdfA;
    const attachments = inspectAttachments(evidence, file, roles, fileInspection?.embeddedFiles, DocumentFileName, add, descriptions);
    const presentation = await inspectInvoiceText(pdfjs, source, doc, evidence.parser, fileInspection?.content);
    report.hybrid = assessHybrid(context, {
        attachments, presentation, pdfA, sourceSha256,
        relationship: file.relationship?.type === 'name' ? file.relationship.value : null,
        filename: string(file.filename) || null,
        xmpFilename: DocumentFileName || null,
        legacyConvention: namespace === ZF || namespace === ZF_HISTORICAL,
        level: ConformanceLevel, metadata: report.metadata, compatibilityMode: compatibilityMode === true
    });
    finalizePdfReport(report);
    // Keep diagnostic reports mutable for existing callers. Only a genuine
    // full result may ever be used as evidence for a positive decision.
    let pdfReport = report;
    if (local && evidence.parser?.recoveryMode === false && evidence.parser.xrefSectionsComplete === true
        && completePdfA(pdfA, profile, sourceSha256)) {
        pdfReport = freezeEvidence(structuredClone(report));
        originals.add(pdfReport);
    }
    return { filename, content: selected.content, bytes: selected.bytes, pdfReport,
        pdfAttachments: pdfAttachmentPayloads(evidence, attachments, hashes) };
}

// Combine the original file findings with the two sets of envelope rules.
// Manual comparisons remain in the report, separate from the machine verdict.
export function finalizePdfReport(report) {
    const { pdfA, metadata: { namespace }, hybrid: { filename, relationship, versions } } = report;
    const editions = Object.values(versions);
    for (const { release, rules } of editions) {
        for (const { id, stage, status, message, exception, compatibility } of rules) {
            if (!['warning', 'fail'].includes(status)) continue;
            report.issues.push({ stage, release, rule: id, severity: status === 'fail' ? 'error' : 'warning',
                message, ...(exception ? { exception } : {}), ...(compatibility ? { compatibility } : {}) });
        }
    }
    for (const rule of pdfA.rules) {
        if (rule.status !== 'fail') continue;
        const source = rule.specification ? rule.specification + ', ' + rule.clause : 'ISO 19005-3:2012, ' + rule.id.split('-')[0];
        report.issues.push({ stage: 'pdf', rule: rule.id, message: rule.detail + ' (' + source + ')',
            severity: 'error', location: rule.location ?? '' });
    }
    const passedRules = pdfA.rules.filter(rule => rule.status === 'pass').length;
    const failedRules = pdfA.rules.filter(rule => rule.status === 'fail').length;
    const openRules = pdfA.rules.filter(rule => rule.status === 'unknown' && rule.applicability !== 'unknown').length;
    const uncertain = pdfA.rules.filter(rule => rule.applicability === 'unknown').length;
    const pdfADetail = pdfA.status === 'unsupported' ? 'PDF/A-4f ist angegeben. Die Prüfung dieses Profils wird noch nicht unterstützt.'
        : failedRules
        ? describePdfAFailure(pdfA) + ' Regelkennungen und Fundstellen stehen unter „Fehler und Warnungen“.'
        : `${passedRules} Prüfregeln bestanden, ${openRules} offen. `
            + (uncertain ? `Bei ${uncertain} weiteren ist die Anwendbarkeit ungeklärt. ` : '')
            + 'Die Vollprüfung bleibt offen.';
    const status = stage => {
        const issues = report.issues.filter(i => i.stage === stage);
        // A release-specific error must not invalidate both editions.
        if (editions.every(v => issues.some(i => i.severity === 'error' && (!i.release || i.release === v.release)))) return 'fail';
        if (issues.length || editions.some(v => v.rules.some(r => r.stage === stage && r.status === 'unknown'
            && (['BR-HYBRID-11', 'BR-HYBRID-12', 'BR-HYBRID-16', 'BR-HYBRID-19', 'BR-HYBRID-20', 'BR-HYBRID-22', '§ 6.4'].includes(r.id) || namespace === FX)))) return 'unknown';
        return 'pass';
    };
    const pdfAComplete = completePdfA(pdfA, declaredPdfAProfile(report.metadata), report.sourceSha256);
    report.checks = [
        check('embedding', status('embedding'), 'XML-Einbettung (Basisprüfungen)', `Datei: ${filename}; Beziehung: ${relationship || 'fehlt'}. Dateiverweise, Dokumentzuordnung, MIME-Type und exakte XML-Bytes untersucht. Die Bewertung steht bei der jeweiligen Ausgabe.`),
        check('metadata', status('metadata'), 'Metadaten (Basisprüfungen)', `PDF/A-Kennung: ${report.metadata.part || '?'}${report.metadata.conformance || '?'}; Profil: ${report.metadata.ConformanceLevel || '?'}. Kennungen und XML-Abgleich sind kein PDF/A-Konformitätsnachweis.`),
        check('pdf', pdfA.status === 'invalid' ? 'fail' : pdfAComplete ? 'pass' : 'unknown',
            pdfA.profile ? `PDF/A-${pdfA.profile}-Konformität` : 'PDF/A-3-Konformität',
            pdfAComplete ? `PDF/A-${pdfA.profile} vollständig geprüft.` : pdfADetail)
    ];
    if (report.checks.some(c => c.status === 'fail') || editions.every(v => v.status === 'fail')) report.status = 'invalid';
    // Per-edition findings are evaluated within that edition. Recovery,
    // unreadable objects and other shared uncertainties apply to both.
    else if (pdfAComplete && !report.issues.some(i => !i.release)
        && editions.some(v => ['pass', 'warning'].includes(v.status))) report.status = 'valid';
    else report.status = 'partial';
}
