import { makePdfaDocumentFixture } from './pdfa-document-cases.mjs';

const ids = ['6.4.3-1', '6.4.3-2', '6.4.3-3'];
const values = value => Object.fromEntries(ids.map(id => [id, value]));
const form = '/AcroForm << /Fields [11 0 R] >>';
const signed = '/FT /Sig /T (approval) /V 12 0 R';
const widget = '<< /Type /Annot /Subtype /Widget /F 4 /Rect [10 10 10 10] /Parent 11 0 R >>';

// Structural signature placeholders only. Empty /Contents deliberately fails
// the PKCS#7 checks even when the byte range covers the revision correctly.
const placeholder = { '6.4.3-1': 'pass', '6.4.3-2': 'fail', '6.4.3-3': 'fail' };
const byteRange = '[0 0000000000 0000000000 0000000000]';
const signature = `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange ${byteRange} /Contents <> >>`;

export function makePdfaSignatureApplicabilityCases(xml) {
    const cases = [];
    function add(label, scope, { field = signed, catalogExtra = form, annotation, extraObjects = [],
        value = signature, expect = {}, brokenXref = false } = {}) {
        const bytes = makePdfaDocumentFixture(xml, { conformance: 'U', catalogExtra, annotation,
            extraObjects: [[11, '<< ' + field + ' >>'], [12, value], ...extraObjects] });
        const offset = bytes.indexOf(byteRange);
        if (offset >= 0) {
            const start = bytes.indexOf('<>', offset);
            const fields = [start, start + 2, bytes.length - start - 2].map(n => String(n).padStart(10, '0'));
            bytes.write('[0 ' + fields.join(' ') + ']', offset, 'ascii');
        }
        if (brokenXref) {
            const position = bytes.lastIndexOf('startxref\n') + 'startxref\n'.length;
            bytes.write('1'.padStart(bytes.indexOf('\n', position) - position, '0'), position, 'ascii');
        }
        cases.push({ name: 'signature-applicability-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u',
            // veraPDF stops before validation on the intentionally broken startxref.
            applicability: values(scope), referenceCounts: brokenXref ? null : values(scope === 'applicable' ? 1 : 0),
            reference: brokenXref ? null : scope === 'applicable' ? placeholder : values('not-applicable'),
            expect: { ...(scope === 'applicable' ? placeholder : values(scope)), ...expect } });
    }
    add('unlinked-object', 'not-applicable', { catalogExtra: '' });
    add('unused-field', 'not-applicable', { field: '/FT /Sig /T (unsigned)' });
    add('null-value', 'not-applicable', { field: '/FT /Sig /T (unsigned) /V null' });
    add('text', 'not-applicable', { field: '/FT /Tx /T (text) /V (a /Sig /V 12 0 R)' });
    add('field', 'applicable');
    add('inherited-type', 'applicable', {
        field: '/FT /Sig /T (approval) /Kids [13 0 R]',
        extraObjects: [[13, '<< /T (group) /Parent 11 0 R /Kids [14 0 R] >>'],
            [14, '<< /T (child) /Parent 13 0 R /V 12 0 R >>']],
    });
    add('inherited-value', 'applicable', { field: signed + ' /Kids [13 0 R]',
        extraObjects: [[13, '<< /T (child) /Parent 11 0 R >>']] });
    add('widget', 'applicable', { field: signed + ' /Kids [10 0 R]', annotation: widget });
    add('orphan-widget', 'unknown', { catalogExtra: '', annotation: widget });
    for (const key of ['DocMDP', 'UR3']) {
        const permission = '/Perms << /' + key + ' 12 0 R >>';
        add(key + '-linked', 'applicable', { catalogExtra: form + ' ' + permission });
        add(key + '-only', 'unknown', { catalogExtra: permission });
    }
    add('unresolved-permissions', 'unknown', { catalogExtra: '/Perms 99 0 R' });
    add('unresolved-form', 'unknown', { catalogExtra: '/AcroForm 99 0 R' });
    add('unresolved-field', 'unknown', { catalogExtra: '/AcroForm << /Fields [99 0 R] >>' });
    add('unresolved-type', 'unknown', { field: '/FT 99 0 R /T (approval) /V 12 0 R' });
    add('unresolved-value', 'unknown', { field: '/FT /Sig /T (approval) /V 99 0 R' });
    add('malformed-value', 'unknown', { field: '/FT /Sig /T (approval) /V (invalid)' });
    add('malformed-kids', 'unknown', { field: '/FT /Sig /T (approval) /Kids 42' });
    add('present-despite-gap', 'applicable', { catalogExtra: '/AcroForm << /Fields [99 0 R 11 0 R] >>',
        expect: { '6.4.3-1': 'unknown' } });
    add('recovered-xref', 'unknown', { catalogExtra: '', brokenXref: true, expect: { 'PDF-XREF-TARGET': 'fail' } });
    return cases;
}
