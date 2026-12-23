import { assessPdfAFile, loadPdfRuntime, openPdfDocument, sha256 } from './pdfa-validation.mjs';
import { inspectXmpSerialization } from './pdfa-xml.mjs';
import { assessHybrid, invoiceContext } from './hybrid-validation.mjs';

export { loadPdfRuntime, sha256 };

// The PDF.js fork collects evidence for the invoice and PDF/A basis checks.
const named = (field, value) => field?.type === 'name' && field.value === value;
const string = field => field?.type === 'string' ? field.value : '';
const CII = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const PDFA = 'http://www.aiim.org/pdfa/ns/id/';
const FX = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';
// Factur-X 1.09.2 § 6.3.2 and the namespace previously accepted by the viewer.
const ZF = 'urn:zugferd:pdfa:CrossIndustryDocument:invoice:1p0#';
const ZF_HISTORICAL = 'urn:zugferd:pdfa:CrossIndustryDocument:invoice:2p0#';
const XRECHNUNG_30 = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
const invoiceName = name => /^(factur-x|zugferd-invoice|xrechnung)\.xml$/i.test(name);
const check = (id, status, title, detail) => ({ id, status, title, detail });
function values(doc, ns, name) {
    const found = [];
    // Filename identity is case- and whitespace-sensitive. A structured RDF
    // object is not a scalar file name even if its text happens to match.
    const normalize = value => name === 'DocumentFileName' ? value : value.trim();
    for (const description of doc.getElementsByTagNameNS(RDF, 'Description')) {
        const rdf = description.parentElement;
        if (rdf?.namespaceURI !== RDF || rdf.localName !== 'RDF') continue;
        if (rdf !== doc.documentElement && !(rdf.parentElement === doc.documentElement && doc.documentElement.namespaceURI === 'adobe:ns:meta/')) continue;
        if (description.getAttributeNS(RDF, 'about')) continue; // Only document metadata.
        if (description.hasAttributeNS(ns, name)) found.push(normalize(description.getAttributeNS(ns, name)));
        for (const child of description.children) {
            if (child.namespaceURI === ns && child.localName === name) {
                found.push(name === 'DocumentFileName' && child.children.length ? '' : normalize(child.textContent));
            }
        }
    }
    return found;
}

function requireUniqueStream(file, distinct) {
    if (distinct > 1) throw new Error('Widersprüchliche XML-Streams hinter den Dateiverweisen: keine eindeutige Rechnungsquelle.');
    if (!distinct || file.embeddedFiles.some(entry => !entry.stream?.bytes)) {
        throw new Error('Ein XML-Dateiverweis ist nicht lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.');
    }
}

async function selectInvoice(evidence, parseXml, decodeXml) {
    const namedFiles = new Set();
    const xmlFiles = new Set();
    for (const { key, fileId } of evidence.nameTreeEntries ?? []) {
        if (/\.xml$/i.test(string(key))) xmlFiles.add(fileId);
        if (!invoiceName(string(key))) continue;
        if (!fileId) throw new Error('Ein Rechnungsverweis im Namensbaum ist nicht lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.');
        namedFiles.add(fileId);
    }
    const hashes = new Map();
    let selected;
    for (const file of evidence.files) {
        const filename = string(file.unicodeFilename) || string(file.filename);
        const recognized = namedFiles.has(file.id) || invoiceName(filename) || invoiceName(string(file.filename));
        const xmlName = xmlFiles.has(file.id) || [filename, string(file.filename)].some(name => /\.xml$/i.test(name));
        // A Filespec can point to different content through F, UF or platform-specific keys.
        // Inspect every distinct payload until we can rule out a second invoice or prove a conflict.
        const streams = new Map();
        for (const entry of file.embeddedFiles) {
            const bytes = entry.stream?.bytes;
            const xmlType = /(?:\/|\+)xml$/i.test(entry.stream?.subtype?.value ?? '');
            if (!bytes) {
                if (xmlName || xmlType) throw new Error('Ein XML-Dateiverweis ist nicht lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.');
                continue;
            }
            if (!hashes.has(bytes)) hashes.set(bytes, await sha256(bytes));
            const hash = hashes.get(bytes);
            streams.set(hash, { bytes, xmlType: xmlType || streams.get(hash)?.xmlType });
        }
        if (recognized || (xmlName && !streams.size)) requireUniqueStream(file, streams.size);
        for (const [xmlSha256, { bytes, xmlType }] of streams) {
            let content, doc;
            try {
                content = decodeXml(bytes);
                doc = parseXml(content);
            } catch (error) {
                if (recognized) throw error;
                // Unsupported encodings must not make another potential invoice disappear.
                // Ordinary non-XML attachments (including plain text) are still allowed.
                if (xmlName || xmlType || /^\s*<\?xml\s/.test(new TextDecoder().decode(bytes.subarray(0, 64)))) {
                    throw new Error('Ein weiterer XML-Anhang ist nicht sicher lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.', { cause: error });
                }
                continue;
            }
            if (!recognized) {
                if (doc.documentElement.localName !== 'CrossIndustryInvoice' || doc.documentElement.namespaceURI !== CII) continue;
                requireUniqueStream(file, streams.size);
            }
            if (selected) throw new Error('Mehrere mögliche Rechnungs-XML-Anhänge gefunden. Keine eindeutige Datenquelle; Prüfung abgebrochen.');
            selected = { filename, bytes, content, file, doc, xmlSha256 };
        }
    }
    if (!selected) throw new Error('Kein lesbarer Rechnungs-XML-Anhang gefunden. Die PDF-Einbettung konnte nicht geprüft werden.');
    return { selected, hashes };
}

export async function extractInvoice(bytes, { parseXml, decodeXml, profileOf, pdfjs, germanApplication = false } = {}) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 20 * 1024 * 1024) throw new Error('PDF muss zwischen 1 Byte und 20 MB groß sein.');
    if (!parseXml || !decodeXml || !profileOf) throw new Error('XML-Parseradapter für die PDF-Prüfung fehlt.');
    // Keep a private snapshot across awaits. PDF.js can transfer its own copy to a worker.
    const source = new Uint8Array(bytes);
    pdfjs ||= await loadPdfRuntime();
    const sourceSha256 = await sha256(source);
    const task = openPdfDocument(pdfjs, source.slice());
    let evidence, fileInspection;
    try {
        const document = await task.promise;
        evidence = await document.getEmbeddedFileInspection();
        try {
            fileInspection = await document.getPdfAFileInspection?.();
        } catch {
            // Missing file evidence leaves the affected PDF/A rules open.
        }
    } finally { await task.destroy(); }
    if (evidence.version !== 1) throw new Error('Nicht unterstützte PDF-Prüfschnittstelle.');
    const { selected, hashes } = await selectInvoice(evidence, parseXml, decodeXml);
    const { file, filename, doc } = selected;
    const report = { engine: `Streetblock PDF.js ${pdfjs.version} (${pdfjs.build})`, sourceSha256, xmlSha256: selected.xmlSha256,
        checkedAt: new Date().toISOString(), scope: 'Basisprüfungen für PDF-Einbettung, XMP und PDF/A-Datei- und Objektregeln', status: 'partial',
        parser: evidence.parser, limits: evidence.limits, checks: [], issues: [], metadata: {}, files: [],
        limitations: ['Keine vollständige PDF/A-3-Prüfung.', 'Keine vollständigen versionsabhängigen Einbettungsregeln.',
            'Parser-Reparaturen werden noch nicht vollständig erfasst.', 'Einbettungen im Seiteninhalt und XMP-Wertetypen werden nur teilweise erfasst.',
            'Keine Prüfung der PDF-Bild/XML-Übereinstimmung.'] };
    const add = (stage, rule, message, severity = 'error', location = '') => report.issues.push({ stage, rule, message, severity, location });
    for (const issue of evidence.issues) {
        const incomplete = ['byte-limit', 'tree-limit', 'entry-limit', 'unreadable-object', 'encrypted-stream-unavailable'].includes(issue.code);
        add('embedding', `PDF-${issue.code}`, 'PDF-Struktur konnte nicht vollständig gelesen werden: ' + issue.code, incomplete ? 'warning' : 'error', issue.path);
    }
    if (evidence.parser?.recoveryMode || evidence.parser?.xrefSectionsComplete !== true) add('embedding', 'PDF-RECOVERY', 'PDF.js musste die Querverweise reparieren oder konnte sie nicht vollständig lesen. Prüfung bleibt offen.', 'warning');
    if (!named(file.type, 'Filespec')) add('embedding', 'PDF-FILESPEC', 'Die Dateispezifikation hat keinen korrekten Type /Filespec.');
    const consistentName = string(file.filename) && string(file.filename) === string(file.unicodeFilename);
    if (!consistentName) add('embedding', 'PDF-FILENAME', 'F und UF müssen die gleiche, lesbare XML-Datei bezeichnen.');
    if (!evidence.associatedFiles?.some(a => a.fileId === file.id)) add('embedding', 'PDF-AF', 'Das Rechnungs-XML ist nicht dem Dokument über den Katalog-AF zugeordnet.');
    const names = evidence.nameTreeEntries.filter(e => e.fileId === file.id);
    if (!names.length) add('embedding', 'PDF-NAME-TREE', 'Der Rechnungsanhang fehlt im EmbeddedFiles-Namensbaum; weitere Formatprüfung erforderlich.', 'warning');
    if (new Set(evidence.nameTreeEntries.map(e => e.key?.value)).size !== evidence.nameTreeEntries.length) add('embedding', 'PDF-DUPLICATE-NAME', 'Der Namensbaum enthält doppelte Dateischlüssel.');
    if (file.relationship?.type !== 'name' || !['Alternative', 'Source', 'Data', 'Supplement', 'Unspecified'].includes(file.relationship.value)) add('embedding', 'PDF-RELATIONSHIP', 'AFRelationship fehlt oder ist kein gültiger PDF-Beziehungstyp.');
    for (const entry of file.embeddedFiles) {
        if (!named(entry.stream?.type, 'EmbeddedFile')) add('embedding', 'PDF-STREAM-TYPE', `EF/${entry.key} ist kein korrekt gekennzeichneter EmbeddedFile-Stream.`);
        if (entry.stream?.subtype?.type !== 'name' || !['text/xml', 'application/xml'].includes(entry.stream.subtype.value)) add('embedding', 'PDF-MIME', `EF/${entry.key}: XML-MIME-Type fehlt oder ist falsch.`);
    }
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
    const isXRechnung = context.profileId === XRECHNUNG_30;
    if (!meta?.bytes) add('metadata', 'XMP-MISSING', 'Keine lesbaren XMP-Metadaten vorhanden.', evidence.issues.some(i => i.path.startsWith('/Metadata')) ? 'warning' : 'error');
    else {
        report.metadata.sourceSha256 = await sha256(meta.bytes);
        report.metadata.byteLength = meta.bytes.length;
        if (!named(meta.type, 'Metadata') || !named(meta.subtype, 'XML')) add('metadata', 'XMP-TYPE', 'Der Metadatenstream ist nicht korrekt als Metadata/XML gekennzeichnet.');
        try {
            const xmp = parseXml(decodeXml(meta.bytes));
            xmpDocument = xmp;
            const one = (ns, key) => {
                const found = values(xmp, ns, key);
                if (found.length !== 1 || !found[0]?.trim()) {
                    if (ns !== FX || key !== 'DocumentFileName') {
                        add('metadata', 'XMP-FIELD', `${key}: Angabe fehlt, ist leer oder mehrfach vorhanden.`);
                    }
                    return '';
                }
                return found[0];
            };
            report.metadata.part = one(PDFA, 'part');
            report.metadata.conformance = one(PDFA, 'conformance');
            const { part, conformance } = report.metadata;
            if (!(part === '3' && ['A', 'B', 'U'].includes(conformance)) && !(part === '4' && conformance === 'F')) {
                add('metadata', 'XMP-PDFA-ID', 'Die XMP-Kennung bezeichnet kein PDF/A-3a, PDF/A-3b, PDF/A-3u oder PDF/A-4f.');
            }
            const namespaces = [FX, ZF, ZF_HISTORICAL].filter(ns => ['DocumentType', 'DocumentFileName', 'Version', 'ConformanceLevel'].some(key => values(xmp, ns, key).length));
            if (namespaces.length !== 1) add('metadata', 'XMP-FORMAT', 'Keine eindeutigen unterstützten Factur-X-/ZUGFeRD-2-Metadaten erkannt.', 'warning');
            else {
                const ns = namespaces[0];
                report.metadata.namespace = ns;
                for (const key of ['DocumentType', 'DocumentFileName', 'Version', 'ConformanceLevel']) report.metadata[key] = one(ns, key);
                if (isXRechnung && ns !== FX) add('metadata', 'XMP-FORMAT', 'Das Referenzprofil XRECHNUNG erfordert den Factur-X-XMP-Namensraum.');
                if (report.metadata.DocumentType !== 'INVOICE') add('metadata', 'XMP-DOCUMENT-TYPE', 'Die XMP-Metadaten bezeichnen keine Rechnung (INVOICE).');
                if (ns !== FX && report.metadata.DocumentFileName !== filename) add('metadata', 'XMP-FILENAME', 'Der XMP-Dateiname stimmt nicht mit dem ausgewählten XML-Anhang überein.');
                const expected = isXRechnung ? 'XRECHNUNG' : {
                    'MINIMUM': 'MINIMUM', 'BASIC-WL': 'BASIC WL', 'BASIC': 'BASIC', 'EN 16931': 'EN 16931', 'EXTENDED': 'EXTENDED',
                }[report.profile];
                if (!expected) add('metadata', 'XMP-PROFILE-UNSUPPORTED', 'Der XMP-Profilabgleich wird für dieses XML-Profil noch nicht unterstützt.', 'warning');
                else if (report.metadata.ConformanceLevel !== expected) add('metadata', 'XMP-PROFILE', `Der XMP-Profilwert entspricht nicht dem für dieses XML-Profil vorgeschriebenen Wert „${expected}“.`);
                const versions = ns !== FX ? ['2p0', '2.0'] : [isXRechnung ? '3.0' : '1.0'];
                if (!versions.includes(report.metadata.Version)) add('metadata', 'XMP-VERSION', 'Diese XMP-Formatversion ist noch nicht durch die Basisprüfung abgedeckt.', 'warning');
            }
        } catch (error) { add('metadata', 'XMP-PARSE', 'XMP-XML ist nicht sicher lesbar: ' + error.message); }
    }
    const { part, conformance, namespace, Version, DocumentFileName, ConformanceLevel } = report.metadata;
    report.hybrid = assessHybrid(context, {
        relationship: file.relationship?.type === 'name' ? file.relationship.value : null,
        filename: consistentName ? filename : null,
        xmpFilename: namespace === FX && DocumentFileName ? DocumentFileName : null,
        facturX: namespace === FX, level: ConformanceLevel,
        currentConvention: isXRechnung || (namespace === FX && Version === '1.0')
    });
    const editions = Object.values(report.hybrid.versions);
    for (const { release, rules } of editions) {
        for (const { id, stage, status, message, exception } of rules) {
            if (!['warning', 'fail'].includes(status)) continue;
            report.issues.push({ stage, release, rule: id, severity: status === 'fail' ? 'error' : 'warning',
                message, ...(exception ? { exception } : {}) });
        }
    }
    // BR-HYBRID-02 permits 4f. A declaration is not proof of conformity, and
    // applying the PDF/A-3 rules to PDF 2.0 would produce spurious failures.
    let pdfA;
    if (part === '4' && conformance === 'F') {
        pdfA = { profile: '4f', coverage: 'none', status: 'unsupported', rules: [] };
        add('pdf', 'PDF-A-UNSUPPORTED', 'Die Prüfung von PDF/A-4f wird noch nicht unterstützt.', 'warning');
    } else {
        const profile = part === '3' && ['A', 'B', 'U'].includes(conformance) ? `3${conformance.toLowerCase()}` : null;
        const xmpSerialization = await inspectXmpSerialization(fileInspection?.version === 1 ? fileInspection.metadata : undefined);
        pdfA = assessPdfAFile(source, { inspection: fileInspection, xmpDocument, xmpSerialization, profile });
    }
    report.pdfA = pdfA;
    for (const rule of pdfA.rules) {
        if (rule.status === 'fail') add('pdf', rule.id, rule.detail, 'error', rule.location);
    }
    const applicableRules = pdfA.rules.filter(rule => rule.status !== 'not-applicable');
    const passedRules = applicableRules.filter(rule => rule.status === 'pass').length;
    const failedRules = applicableRules.filter(rule => rule.status === 'fail').length;
    const pdfADetail = pdfA.status === 'unsupported' ? 'PDF/A-4f ist angegeben. Die Prüfung dieses Profils wird noch nicht unterstützt.'
        : failedRules
        ? `${failedRules} ${failedRules === 1 ? 'Prüfregel' : 'Prüfregeln'} verletzt. Regelkennungen und Fundstellen stehen unter „Fehler und Warnungen“.`
        : `${passedRules} von ${applicableRules.length} anwendbaren Prüfregeln bestanden. Die Vollprüfung bleibt offen.`;
    const status = stage => {
        const issues = report.issues.filter(i => i.stage === stage);
        // A release-specific error must not invalidate both editions.
        if (editions.every(v => issues.some(i => i.severity === 'error' && (!i.release || i.release === v.release)))) return 'fail';
        if (issues.length || editions.some(v => v.rules.some(r => r.stage === stage && r.status === 'unknown'
            && (r.id === 'BR-HYBRID-11' || namespace === FX)))) return 'unknown';
        return 'pass';
    };
    report.checks = [
        check('embedding', status('embedding'), 'XML-Einbettung (Basisprüfungen)', `Datei: ${filename}; Beziehung: ${file.relationship?.value || 'fehlt'}. Dateiverweise, Dokumentzuordnung, MIME-Type und exakte XML-Bytes untersucht. Vollständige versionsabhängige Formatregeln bleiben offen.`),
        check('metadata', status('metadata'), 'Metadaten (Basisprüfungen)', `PDF/A-Kennung: ${report.metadata.part || '?'}${report.metadata.conformance || '?'}; Profil: ${report.metadata.ConformanceLevel || '?'}. Kennungen und XML-Abgleich sind kein PDF/A-Konformitätsnachweis.`),
        check('pdf', pdfA.status === 'invalid' ? 'fail' : 'unknown',
            pdfA.profile ? `PDF/A-${pdfA.profile}-Konformität` : 'PDF/A-3-Konformität', pdfADetail)
    ];
    if (report.checks.some(c => c.status === 'fail') || editions.every(v => v.status === 'fail')) report.status = 'invalid';
    return { filename, content: selected.content, bytes: selected.bytes, pdfReport: report };
}
