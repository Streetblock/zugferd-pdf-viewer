// Pin the expected report independently of the worker and the report builder.
// ISO rule IDs come from PDFA-3{A,B,U}.xml in veraPDF 1.30.2. The tests pin
// each complete set by digest so that changing an ID also requires review.
export const PDF_A_RULESET = 'streetblock-pdfa-3/2+verapdf-1.30.2';
const PDF_A = 'ISO 19005-3:2012';
const PDF = 'ISO 32000-1:2008';
const base = `
    6.1.2-1 6.1.2-2 6.1.3-1 6.1.3-2 6.1.3-3 6.1.4-2 6.1.6-1 6.1.6-2
    6.1.7.1-1 6.1.7.1-2 6.1.7.1-3 6.1.7.2-1 6.1.8-1 6.1.9-1 6.1.10-1 6.1.12-1 6.1.12-2
    6.1.13-1 6.1.13-2 6.1.13-3 6.1.13-4 6.1.13-5 6.1.13-7 6.1.13-8 6.1.13-9 6.1.13-10 6.1.13-11
    6.2.2-1 6.2.2-2 6.2.3-1 6.2.3-2 6.2.3-3 6.2.4.2-1 6.2.4.2-2 6.2.4.3-2 6.2.4.3-3 6.2.4.3-4
    6.2.4.4-1 6.2.4.4-2 6.2.5-1 6.2.5-2 6.2.5-3 6.2.5-4 6.2.5-5 6.2.5-6 6.2.6-1
    6.2.8-1 6.2.8-2 6.2.8-3 6.2.8-4 6.2.8-5 6.2.8.3-1 6.2.8.3-2 6.2.8.3-3 6.2.8.3-4 6.2.8.3-5
    6.2.9-1 6.2.9-2 6.2.9-3 6.2.10-1 6.2.10-2
    6.2.11.2-1 6.2.11.2-2 6.2.11.2-3 6.2.11.2-4 6.2.11.2-5 6.2.11.2-6 6.2.11.2-7
    6.2.11.3.1-1 6.2.11.3.2-1 6.2.11.3.3-1 6.2.11.3.3-2 6.2.11.3.3-3
    6.2.11.4.1-1 6.2.11.4.1-2 6.2.11.4.2-1 6.2.11.4.2-2 6.2.11.5-1
    6.2.11.6-1 6.2.11.6-2 6.2.11.6-3 6.2.11.6-4 6.2.11.8-1
    6.3.1-1 6.3.2-1 6.3.2-2 6.3.3-1 6.3.3-2 6.3.3-3 6.3.3-4
    6.4.1-1 6.4.1-2 6.4.1-3 6.4.2-1 6.4.2-2 6.4.3-1 6.4.3-2 6.4.3-3
    6.5.1-1 6.5.1-2 6.5.2-1 6.5.2-2
    6.6.2.1-1 6.6.2.1-2 6.6.2.1-3 6.6.2.1-4 6.6.2.1-5 6.6.2.3.1-1 6.6.2.3.1-2 6.6.2.3.2-1
    6.6.2.3.3-1 6.6.2.3.3-2 6.6.2.3.3-3 6.6.2.3.3-4 6.6.2.3.3-5 6.6.2.3.3-6
    6.6.2.3.3-7 6.6.2.3.3-8 6.6.2.3.3-9 6.6.2.3.3-10 6.6.2.3.3-11 6.6.2.3.3-12
    6.6.2.3.3-13 6.6.2.3.3-14 6.6.2.3.3-15 6.6.2.3.3-16 6.6.2.3.3-17 6.6.2.3.3-18
    6.6.4-1 6.6.4-2 6.6.4-3 6.6.4-4 6.6.4-5 6.6.4-6 6.6.4-7
    6.8-1 6.8-2 6.8-3 6.8-4 6.9-1 6.9-2 6.9-3 6.9-4 6.10-1 6.10-2 6.11-1
`.trim().split(/\s+/);
const unicode = ['6.2.11.7.2-1', '6.2.11.7.2-2'];
const levelA = ['6.2.11.7.3-1', '6.7.2.2-1', '6.7.3.3-1', '6.7.3.4-1', '6.7.3.4-2', '6.7.3.4-3', '6.7.4-1'];
const supplemental = {
    'PDF-XREF-TARGET': '7.5.5',
    'PDF-XREF-TABLE': '7.5.4',
    'PDF-XREF-STREAM': '7.5.8',
    'PDF-XREF-ENTRY': '7.5.4, 7.5.8',
    'PDF-XREF-PREV': '7.5.6, 7.5.8.4',
    'PDF-OBJECT-STREAM': '7.5.7, 7.5.8',
    'PDF-CATALOG': '7.7.2',
    'PDF-PAGE-TREE': '7.7.3',
    'PDF-ANNOTATION': '12.5.2',
    'PDF-SIGNATURE-HEX': '12.8.1, Tabelle 252',
    'PDF-EMBEDDED-FILE': '7.11.3, 7.11.4',
    'PDF-FONT-FLAGS': '9.8.2, Tabelle 123',
    'PDF-FONT-FLAGS-RESERVED': '9.8.2, Tabelle 123',
    'PDF-FONT-REPERTOIRE': '9.6.6.1, 9.8.2, Anhang D.2',
    'PDF-CMAP-WMODE': '9.7.5, Tabelle 120',
    'PDF-OUTPUT-INTENT': '14.11.5',
    'PDF-ICC-STRUCTURE': '8.6.5.5, 14.11.5',
    'PDF-TRANSPARENCY-GROUP': '11.6.6',
    'PDF-SOFT-MASK': '7.10.1–7.10.5, 11.6.5',
    'PDF-JPX-ALPHA': '7.4.9, 8.9.5.1 und Anhang I',
    'PDF-JPX-CODESTREAM': '7.4.9 und T.800 Anhang A',
    'PDF-TRANSPARENCY-STATE': '8.4.5, 11.6.4',
};
const additional = Object.freeze(Object.keys(supplemental));

function inventory(profile, iso, excluded = [], missing = []) {
    return Object.freeze({ profile, ruleset: PDF_A_RULESET, iso: Object.freeze(iso), additional,
        excluded: Object.freeze(excluded), missing: Object.freeze(missing), supported: missing.length === 0 });
}

// Keep the two out-of-profile Unicode rows in 3b reports as explicit
// exclusions. The local 3a subset lacks the seven level A requirements.
const profiles = new Map([
    ['3b', inventory('3b', base, unicode)],
    ['3u', inventory('3u', [...base, ...unicode])],
    ['3a', inventory('3a', [...base, ...unicode, ...levelA], [], levelA)],
]);

export function pdfAProfile(profile) {
    return profiles.get(profile) ?? null;
}

// Explanatory only. Derive the source from our rule inventory, never from
// caller-supplied severity or an unverified summary of the report.
export function describePdfAFailure(report) {
    const failed = Array.isArray(report?.rules) ? report.rules.filter(r => r?.status === 'fail') : [];
    if (!failed.length) return 'Die PDF/A-Prüfung meldet einen Verstoß.';
    const pdf = failed.filter(r => Object.hasOwn(supplemental, r.id)).length;
    const profile = failed.length - pdf;
    if (!profile) return 'Die Datei verletzt eine Anforderung des PDF-Grundformats (ISO 32000-1).';
    if (!pdf) return 'Die Datei verletzt eine PDF/A-Anforderung (ISO 19005-3).';
    return 'Die Datei verletzt Anforderungen des PDF-Grundformats (ISO 32000-1) und des PDF/A-Profils (ISO 19005-3).';
}

const fileRules = new Set(['6.1.2-1', '6.1.2-2', '6.1.3-1', '6.1.3-2', '6.1.3-3']);
const mandatory = new Set([...fileRules, '6.1.13-7', 'PDF-XREF-TARGET', 'PDF-CATALOG', 'PDF-PAGE-TREE',
    '6.6.2.1-1', '6.6.2.1-4', '6.6.2.1-5', '6.6.4-1', '6.6.4-2', '6.6.4-3']);
const scoped = new Set(['6.1.13-9', '6.1.13-10', '6.2.4.2-2', '6.2.4.4-1', '6.2.4.4-2',
    '6.2.8.3-1', '6.2.8.3-2', '6.2.8.3-3', '6.2.8.3-4', '6.2.8.3-5', '6.4.3-1', '6.4.3-2', '6.4.3-3']);
// Only lexical and packet readers may report a completed search with
// no matching object and no separate evidence text.
const implicitAbsence = new Set([
    '6.1.6-1', '6.1.6-2', '6.1.8-1', '6.1.10-1', '6.1.13-1', '6.1.13-2', '6.1.13-3', '6.1.13-4', '6.1.13-5', '6.1.13-8',
    '6.2.2-1', '6.2.2-2', '6.2.5-1', '6.2.5-2', '6.2.5-3', '6.2.5-4', '6.2.5-5', '6.2.5-6', '6.2.6-1',
    '6.2.8-1', '6.2.8-2', '6.2.8-3', '6.2.8-4', '6.2.8-5', '6.2.9-1', '6.2.9-2', '6.2.9-3',
    '6.6.2.1-2', '6.6.2.1-3', '6.6.2.1-4', '6.6.2.1-5',
]);
const text = value => typeof value === 'string' && value.trim().length > 0;

function consistent(rule, expected) {
    const { id, status, applicability, evidence } = rule;
    if (!text(rule.location) || !text(rule.detail) || (evidence !== undefined && !text(evidence))) return false;
    if (!['pass', 'fail', 'unknown', 'not-applicable'].includes(status)) return false;
    if (expected.excluded.includes(id)) {
        if (status !== 'not-applicable' || evidence !== undefined) return false;
    } else if (status === 'not-applicable' && !implicitAbsence.has(id) && !text(evidence)) return false;

    // Header/trailer/EOF carry the finding in detail and location directly.
    if (!fileRules.has(id) || rule.specification !== undefined || rule.clause !== undefined) {
        const specification = id.startsWith('PDF-JPX-') ? PDF + ', ITU-T T.800' : id.startsWith('PDF-') ? PDF : PDF_A;
        if (rule.specification !== specification || rule.clause !== (supplemental[id] ?? id.split('-')[0])) return false;
    }
    if (scoped.has(id)) {
        if (applicability === 'unknown') return status === 'unknown';
        if (!text(evidence) || applicability !== (status === 'not-applicable' ? 'not-applicable' : 'applicable')) return false;
    } else if (applicability !== undefined) return false;
    // The packet header checks, like the file checks, can report success
    // directly. Other positive findings require evidence from their owner.
    return status === 'unknown' || status === 'not-applicable' || text(evidence) || fileRules.has(id)
        || status === 'pass' && (id === '6.6.2.1-2' || id === '6.6.2.1-3');
}

// Structural consistency only. The caller must establish provenance and
// compute the expected profile and source hash independently of the report.
export function inspectPdfAInventory(pdfA, profile, sourceSha256) {
    const expected = pdfAProfile(profile);
    if (!expected || pdfA?.profile !== profile || pdfA.specification !== PDF_A || pdfA.ruleset !== expected.ruleset
        || typeof sourceSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sourceSha256)
        || pdfA.sourceSha256 !== sourceSha256 || !Array.isArray(pdfA.rules)) return false;
    const complete = pdfA.status === 'valid';
    if (complete ? !expected.supported || pdfA.coverage !== 'complete'
        : !['partial', 'invalid'].includes(pdfA.status) || pdfA.coverage !== 'file-structure-subset') return false;

    const pending = new Set([...expected.iso, ...expected.excluded, ...expected.additional]);
    for (const id of expected.missing) pending.delete(id);
    if (pdfA.rules.length !== pending.size) return false;
    let failed = false;
    for (const rule of pdfA.rules) {
        if (!pending.delete(rule?.id) || !consistent(rule, expected)) return false;
        failed ||= rule.status === 'fail';
        if (complete && (rule.status === 'unknown' || (mandatory.has(rule.id) && rule.status !== 'pass'))) return false;
    }
    return !pending.size && failed === (pdfA.status === 'invalid');
}

export function completePdfA(pdfA, profile, sourceSha256) {
    return pdfA?.status === 'valid' && inspectPdfAInventory(pdfA, profile, sourceSha256);
}
