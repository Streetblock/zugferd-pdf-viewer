// One orchestration path for both hosts. Reuse the same decision functions as
// the viewer without constructing a DOM or interpreting rendered invoice text.
import V from '../validation.js';
import { assessPlausibilityDocument, unassessedPlausibility } from './plausibility.mjs';
import { assessVatDocument, unassessedVat } from './german-vat.mjs';
import { historicalArchives } from './historical-profiles.mjs';
import { buyerFields } from './vat-evidence.mjs';

const editions = Object.keys(historicalArchives);
function releaseList(values) {
    if (!Array.isArray(values) || !values.every(key => typeof key === 'string' && editions.includes(key))) {
        throw new Error('Unbekannter historischer Regelstand.');
    }
    return editions.filter(key => values.includes(key));
}

export function invoiceOptions({ history = 'auto', availableReleases, germanApplication = false, b2g = false,
    pdfReport, sourceSha256, isPdf = !!pdfReport, signal, onSourceText } = {}) {
    if (!['auto', 'off', 'all'].includes(history)) {
        history = releaseList(history);
        if (!history.length) throw new Error('Keine historische Ausgabe ausgewählt.');
    }
    if (availableReleases !== undefined) availableReleases = releaseList(availableReleases);
    if ((pdfReport && !isPdf) || (isPdf && (typeof sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sourceSha256)))) {
        throw new Error('Für PDF-Befunde wird die SHA-256-Prüfsumme der Originaldatei benötigt.');
    }
    signal?.throwIfAborted();
    const snapshot = pdfReport && structuredClone(pdfReport);
    return { history, availableReleases, germanApplication: germanApplication === true, b2g: b2g === true,
        pdfReport: snapshot, original: snapshot?.pdfA?.status === 'valid' ? pdfReport : undefined,
        isPdf, sourceSha256, signal, onSourceText };
}

async function compareHistory(report, options, run, discover) {
    const { history, availableReleases, signal } = options;
    const mode = ['auto', 'off'].includes(history) ? history : 'manual';
    const state = { mode, reason: 'not-applicable', checked: [], unavailable: [], matches: [] };
    if (!V.supportsHistoricalXml(report)) return { state };
    if (mode === 'off') return { state: { ...state, reason: 'disabled' } };
    // A missing engine or a single edition disagreeing is not a double failure.
    // The independent EN verdict must not suppress a useful FeRD comparison.
    if (mode === 'auto' && !(report.status === 'invalid' && report.versions
        && Object.values(report.versions).every(part => part.status === 'invalid'))) {
        return { state: { ...state, reason: 'not-needed' } };
    }
    let releases;
    if (Array.isArray(history)) releases = history;
    else {
        try { releases = availableReleases ?? releaseList(await discover()); }
        catch { releases = []; }
    }
    signal?.throwIfAborted();
    const eligible = editions.filter(key => Object.values(historicalArchives[key].profiles)
        .some(ids => ids.includes(report.profileId)));
    if (mode === 'auto') releases = releases.filter(key => eligible.includes(key));
    if (!Array.isArray(history)) state.unavailable = eligible.filter(key => !releases.includes(key));
    const reports = {};
    for (const release of releases) {
        signal?.throwIfAborted();
        reports[release] = await run(release);
    }
    signal?.throwIfAborted();
    return { state, reports };
}

function finalizeHistory(result, { state, reports }) {
    if (!reports) return state;
    V.applyHistoricalXmlReports(result, reports, Object.keys(reports));
    for (const [key, part] of Object.entries(result.historicalXml || {})) {
        if (part.status === 'not-checked') state.unavailable.push(key);
        if (['valid', 'invalid'].includes(part.status)) state.checked.push(key);
        if (part.status === 'valid') state.matches.push(key);
    }
    state.reason = state.unavailable.length ? (state.checked.length ? 'partial' : 'rules-unavailable')
        : state.checked.length ? 'checked' : 'not-applicable';
    return state;
}

function reasonFor(result, status) {
    if (status === 'pass') return 'passed';
    if (status === 'fail') return 'technical-error';
    const xml = result.xmlValidation;
    if (xml.status === 'unsupported') return 'unsupported-profile';
    if (xml.historical === true && xml.status === 'valid') return 'historical-profile';
    const primary = result.en16931Assessment?.primary ? [xml.en16931 ?? xml] : Object.values(xml.versions ?? { xml });
    if (primary.some(r => r.failure === 'rules-unavailable')) return 'rules-unavailable';
    if (primary.some(r => r.status === 'not-checked')) return 'engine-error';
    if (['historical-match', 'current-different'].includes(result.xmlAssessment?.reason)) return 'version-uncertain';
    return 'incomplete';
}

function historyDetail(state) {
    if (state.reason === 'disabled') return 'Der historische Vergleich ist ausgeschaltet.';
    if (state.reason === 'rules-unavailable') return 'Keine passenden älteren Regeln verfügbar. Die historischen Ausgaben bleiben offen.';
    if (!state.checked.length) return 'Keine der gewählten Ausgaben unterstützt diese Kennung.';
    const matches = state.matches.length
        ? 'Bestanden nach ' + state.matches.join(', ') + '. Die ursprüngliche Version bleibt offen.'
        : 'Keine der ' + state.checked.length + ' geprüften Ausgaben bestanden.';
    return matches + (state.unavailable.length ? ' Fehlende Prüfungen für ' + state.unavailable.join(', ') + '.' : '');
}

function technicalDetail(report, status) {
    if (report.failure === 'rules-unavailable') return 'Regelpaket fehlt, ist beschädigt oder konnte nicht geladen werden.';
    if (status === 'unknown') return 'Prüfung unvollständig.';
    if (report.xsd.status === 'invalid') return 'Schemafehler. Schematron wurde nicht ausgeführt.';
    if (status === 'fail') return 'Verstoß gegen die Geschäftsregeln.';
    const warnings = report.issues.filter(i => i.severity === 'warning').length;
    return 'XML-Schema und Geschäftsregeln bestanden.' + (warnings ? ' Warnungen · ' + warnings : '');
}

function layersFor(result, history, { technical, visualReview }) {
    const xml = result.xmlValidation;
    const layers = [];
    const add = (id, label, status, detail) => layers.push({ id, label, status, detail });
    const check = id => result.checks.find(c => c.id === id);
    add('syntax', 'XML-Syntax', check('syntax').status, check('syntax').detail);
    if (result.en16931Assessment) {
        const eu = xml.en16931 ?? xml;
        const { status, primary } = result.en16931Assessment;
        add('en16931', 'EN 16931 · ' + eu.cenVersion, status, technicalDetail(eu, status)
            + (primary ? '' : ' Ergänzender Vergleich für die eingebettete XML-Datei.'));
    }
    if (xml.profile.startsWith('XRechnung ')) {
        const { status } = check('xml');
        add('xrechnung', xml.profile, status, technicalDetail(xml, status)
            + (xml.historical ? ' Historischer Regelstand ' + xml.xrechnungRelease + '.' : ''));
    }
    for (const { release, status } of result.xmlReleases || []) {
        add('zugferd-' + release, 'ZUGFeRD ' + release, status, technicalDetail(xml.versions[release], status));
    }
    if (check('profile').status !== 'info' || xml.status === 'unsupported') {
        const issue = xml.issues.find(i => i.stage === 'profile');
        const failed = check('profile').status === 'fail' || issue?.severity === 'error';
        add('profile', 'Rechnungsprofil', failed ? 'fail' : 'unknown', issue?.message ?? check('profile').detail);
    }
    if (history.reason !== 'not-applicable' && history.reason !== 'not-needed') {
        add('history', 'Ältere ZUGFeRD-Regeln', history.matches.length || history.unavailable.length ? 'unknown'
            : history.checked.length ? 'fail' : 'not-applicable', historyDetail(history));
    }
    if (result.b2g) add('reference', 'Käuferreferenz', check('reference').status === 'fail' ? 'fail' : 'pass',
        check('reference').detail);
    const amounts = result.plausibility;
    add('plausibility', 'Kaufmännische Plausibilität', amounts.status === 'review' ? 'warning'
        : amounts.status === 'consistent' ? 'info' : 'unknown',
        amounts.checked ? 'Geprüft · ' + amounts.checked + ' · Hinweise · ' + amounts.findings.length
            + (amounts.truncated ? '+' : '') + ' · Offen · ' + amounts.open + '. Separate Nachrechnung der XML-Angaben.'
            : amounts.scopeDetail);
    const vat = result.germanVat;
    const count = status => vat.checks.filter(c => c.status === status).length;
    add('german-vat', 'Umsatzsteuer · Deutschland', vat.status === 'not-assessed' ? 'unknown' : 'warning',
        !vat.checks.length ? vat.scopeDetail : 'Fehlende Angaben · ' + count('missing') + ' · Fachlich zu prüfen · '
            + count('review') + '. Kein steuerliches Gesamturteil.');
    const pdf = result.pdfValidation;
    add('pdfa', 'PDF/A', V.pdfAStatus(result), check('pdf').detail);
    for (const part of Object.values(technical || {})) {
        if (!pdf?.hybrid?.versions?.[part.release]) continue;
        add('hybrid-' + part.release, 'Hybrid ' + part.release, part.hybrid,
            pdf.hybrid.compatibilityMode ? 'Kompatibilitätsmodus aktiv.' : 'Einbettung und Hybridregeln.');
    }
    if (technical) {
        const labels = { pass: 'bestanden', fail: 'Fehler', warning: 'Warnung', unknown: 'offen' };
        for (const part of Object.values(technical)) {
            const detail = `XML ${labels[part.xml]} · PDF/A ${labels[part.pdfA]} · Hybrid ${labels[part.hybrid]}`;
            add('technical-' + part.release, 'Technisch gesamt ' + part.release, part.status,
                detail + (pdf?.hybrid?.compatibilityMode ? ` · Streng ${labels[part.strictStatus]}` : ''));
        }
        add('visual-review', 'Sichtprüfung', visualReview.status,
            'Lesbarkeit und Übereinstimmung von Original-PDF, XML und Anlagen selbst prüfen. Die technische Prüfung bewertet diesen Abgleich nicht.');
    }
    return layers;
}

export async function assessInvoice(doc, report, options, run, discover) {
    options.signal?.throwIfAborted();
    const { pdfReport, isPdf, b2g, germanApplication } = options;
    if (isPdf && report.syntax?.startsWith('ubl-')) throw new Error('Für ZUGFeRD wird die eingebettete CII-Rechnung benötigt.');
    const xmlSha256 = report.sourceSha256;
    const sourceSha256 = isPdf ? options.sourceSha256 : xmlSha256;
    if (pdfReport && (pdfReport.xmlSha256 !== xmlSha256 || pdfReport.sourceSha256 !== sourceSha256)) {
        throw new Error('PDF- oder XML-Prüfsumme stimmt nicht mit dem Einbettungsbericht überein.');
    }
    let vat;
    try { if (doc) vat = assessVatDocument(doc, germanApplication); }
    catch { /* Missing tax evidence must not invalidate the technical report. */ }
    const germanVat = { sourceSha256: xmlSha256, ...(vat ?? unassessedVat('Umsatzsteuerangaben konnten nicht ausgewertet werden.')) };
    let amounts;
    try { if (doc) amounts = assessPlausibilityDocument(doc); }
    catch { /* An advisory failure must leave the technical verdict intact. */ }
    const plausibility = { sourceSha256: xmlSha256, ...(amounts ?? unassessedPlausibility(
        doc ? 'Kaufmännische Prüfung nicht verfügbar.' : 'Das XML ist nicht lesbar oder enthält eine DTD.')) };
    const comparison = await compareHistory(report, options, run, discover);
    const fields = { id: report.profileId, syntax: report.syntax, ...buyerFields(doc, report.syntax) };
    const result = V.invoiceChecks(fields, { isPdf, b2g, compareHistory: !!Object.keys(comparison.reports ?? {}).length });
    Object.assign(result, { sourceSha256, xmlSha256, germanVat, plausibility });
    const syntaxIssue = report.issues.find(i => ['XML-PARSE', 'SYNTAX-UNSUPPORTED'].includes(i.rule));
    if (syntaxIssue) {
        const syntax = result.checks.find(c => c.id === 'syntax');
        syntax.status = doc ? 'unknown' : 'fail';
        syntax.detail = syntaxIssue.message;
    }
    if (pdfReport) {
        // Only a deeply immutable result issued by this exact local extractor
        // retains its identity. All other inputs use the synchronous snapshot.
        const local = options.original && await V.verifyPdfOrigin(options.original, fields, germanApplication);
        V.applyPdfReport(result, local ? options.original : pdfReport);
    }
    V.applyXmlReport(result, report, { includeEn16931: true });
    const history = finalizeHistory(result, comparison);
    result.summary = V.summary(result);
    const { status } = result.summary;
    const pdf = V.pdfAssessment(result);
    result.assessment = { status, reason: reasonFor(result, status), history, ...pdf, layers: layersFor(result, history, pdf) };
    return result;
}
