import assert from 'node:assert/strict';
import { appendPdfRevision } from './pdf-fixtures.mjs';
import { makePdfaFontFixture } from './pdfa-font-cases.mjs';

// Change only the named objects of an otherwise unchanged synthetic font.
// Keep the original /Size when a higher numbered object is still active.
export function revised(base, replacements, extra = []) {
    const source = Buffer.from(base).toString('latin1');
    const entries = new Map(extra);
    for (const [id, from, to = ''] of replacements) {
        const tag = '\n' + id + ' 0 obj\n';
        const start = source.lastIndexOf(tag);
        assert.notEqual(start, -1, tag);
        const object = entries.get(id) ?? source.slice(start + tag.length, source.indexOf('\nendobj', start));
        assert.ok(object.includes(from), from);
        entries.set(id, object.replace(from, to));
    }
    const size = Number(source.slice(source.lastIndexOf('trailer')).match(/\/Size (\d+)/)[1]);
    const bytes = appendPdfRevision(base, entries);
    const raw = bytes.toString('latin1');
    const trailer = raw.lastIndexOf('trailer');
    return Buffer.from(raw.slice(0, trailer) + raw.slice(trailer).replace(/\/Size (\d+)/,
        (_, newer) => '/Size ' + Math.max(size, Number(newer))), 'latin1');
}

const type = '6.2.11.2-1';
const subtype = '6.2.11.2-2';
const baseFont = '6.2.11.2-3';
const first = '6.2.11.2-4';
const last = '6.2.11.2-5';
const widths = '6.2.11.2-6';
const program = '6.2.11.2-7';
const cidMap = '6.2.11.3.2-1';
const na = 'not-applicable';
const simplePass = { [type]: 'pass', [subtype]: 'pass', [baseFont]: 'pass', [first]: 'pass',
    [last]: 'pass', [widths]: 'pass', [program]: 'pass', [cidMap]: na };

export function makePdfaFontDictionaryCases(xml) {
    const cases = [];
    function add(label, bytes, expect) {
        cases.push({ name: 'font-dictionary-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u', expect });
    }
    const fixture = (options = {}) => makePdfaFontFixture(xml, { font: 'simple', conformance: 'U', ...options });
    const simple = fixture();
    const cid = fixture({ font: 'cid' });
    const type3 = fixture({ font: 'type3' });
    const standard = fixture({ font: 'standard', mode: 3 });
    const removeFirst = [[9, '/FirstChar 65']];
    const removeMap = [[10, '/CIDToGIDMap /Identity']];
    add('simple', simple, simplePass);
    add('type3', type3, { ...simplePass, [baseFont]: na });
    add('type3-without-first', revised(type3, removeFirst), { [baseFont]: na, [first]: 'fail', [widths]: 'fail' });
    add('missing-type', revised(simple, [[9, '/Type /Font']]), { [type]: 'fail' });
    add('wrong-type', revised(simple, [[9, '/Type /Font', '/Type /Invalid']]), { [type]: 'fail' });
    // veraPDF 1.30.2 skips these unknown font objects. The original, used
    // dictionaries still have to declare a recognised Subtype.
    add('missing-subtype', revised(simple, [[9, '/Subtype /TrueType']]), { [subtype]: 'fail' });
    add('unknown-subtype', revised(simple, [[9, '/TrueType', '/NotAFont']]), { [subtype]: 'fail' });
    add('missing-base', revised(simple, [[9, '/BaseFont /PdfaTest']]), { [baseFont]: 'fail' });
    add('string-base', revised(simple, [[9, '/PdfaTest', '(PdfaTest)']]), { [baseFont]: 'fail' });
    add('missing-first', revised(simple, removeFirst), { [first]: 'fail', [last]: 'pass', [widths]: 'fail' });
    add('missing-last', revised(simple, [[9, '/LastChar 65']]), { [first]: 'pass', [last]: 'fail', [widths]: 'fail' });
    // A simple font uses single-byte codes. The reference checks the
    // resulting array length, but can coerce fractional codes or accept
    // an empty, reversed interval or a nonnumeric array element.
    add('fractional-code', revised(simple, [[9, '/FirstChar 65', '/FirstChar 65.5']]), { [first]: 'fail', [widths]: 'fail' });
    add('code-256', revised(simple, [[9, '/LastChar 65', '/LastChar 256']]), { [last]: 'fail', [widths]: 'fail' });
    add('missing-widths', revised(simple, [[9, '/Widths [600]']]), { [widths]: 'fail' });
    add('extra-width', revised(simple, [[9, '[600]', '[600 600]']]), { [widths]: 'fail' });
    add('reversed-interval', revised(simple, [[9, '/LastChar 65 /Widths [600]', '/LastChar 64 /Widths []']]),
        { [widths]: 'fail' });
    add('nonnumeric-width', revised(simple, [[9, '[600]', '[false]']]), { [widths]: 'fail' });
    add('indirect-widths', revised(simple, [[9, '[600]', '16 0 R']], [[16, '[17 0 R]'], [17, '600.0']]), simplePass);
    add('unreadable-width', revised(simple, [[9, '[600]', '[99 0 R]']]), { [widths]: 'unknown' });
    add('all-codes', revised(simple, [[9, '/FirstChar 65 /LastChar 65 /Widths [600]',
        '/FirstChar 0 /LastChar 255 /Widths [' + Array(256).fill('600').join(' ') + ']']]), simplePass);
    add('bad-program-subtype', revised(simple, [[13, '/Length1', '/Subtype /Bogus /Length1']]), { [program]: 'fail' });
    add('opentype', revised(simple, [[11, '/FontFile2', '/FontFile3'], [13, '/Length1', '/Subtype /OpenType /Length1']]),
        { [program]: 'pass' });
    add('unused', revised(fixture({ content: 'q Q' }), removeFirst), { [type]: na, [first]: na, [widths]: na });
    add('only-selected', revised(fixture({ content: 'BT /F1 12 Tf ET' }), removeFirst), { [first]: na, [widths]: na });
    add('empty-string', revised(fixture({ content: 'BT /F1 12 Tf () Tj ET' }), removeFirst),
        { [first]: 'fail', [widths]: 'fail', '6.2.11.4.1-1': na });
    add('invisible', revised(fixture({ mode: 3 }), removeFirst), { [first]: 'fail', [widths]: 'fail', '6.2.11.4.1-1': na });
    add('nested-form', revised(fixture({ placement: 'form' }), removeFirst), { [first]: 'fail', [widths]: 'fail' });
    add('unused-form', revised(fixture({ placement: 'unusedForm' }), removeFirst), { [first]: na, [widths]: na });
    for (const name of ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Helvetica',
        'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique', 'Courier', 'Courier-Bold',
        'Courier-Oblique', 'Courier-BoldOblique', 'Symbol', 'ZapfDingbats']) {
        add('standard-' + name, revised(standard, [[9, '/Helvetica', '/' + name]]), simplePass);
    }
    for (const [label, from, to] of [['alias', '/Helvetica', '/Arial'], ['subset', '/Helvetica', '/ABCDEF+Helvetica'],
        ['truetype', '/Type1', '/TrueType']]) {
        add('nonstandard-' + label, revised(standard, [[9, from, to]]), { [first]: 'fail', [last]: 'fail', [widths]: 'fail' });
    }
    add('type0', cid, { ...simplePass, [first]: na, [last]: na, [widths]: na, [cidMap]: 'pass' });
    add('cid-map-stream', fixture({ font: 'cid', mappedGlyph: 1, compressed: true }), { [cidMap]: 'pass' });
    add('cid-no-type', revised(cid, [[10, '/Type /Font']]), { [type]: 'fail' });
    // With no descendant BaseFont veraPDF 1.30.2 raises a validation
    // exception; Table 117 still requires the name on the descendant.
    add('cid-no-base', revised(cid, [[10, '/BaseFont /PdfaTest']]), { [baseFont]: 'fail' });
    add('cid-wrong-role', revised(cid, [[10, '/CIDFontType2', '/TrueType']]),
        { [subtype]: 'fail', [first]: 'fail', [last]: 'fail', [widths]: 'fail', 'PDF-FONT-REPERTOIRE': 'fail' });
    add('cid-font-file', revised(cid, [[13, '/Length1', '/Subtype /Bogus /Length1']]), { [program]: 'fail' });
    add('cid-map-missing', revised(cid, removeMap), { [cidMap]: 'fail', '6.2.11.4.1-2': 'unknown', '6.2.11.8-1': 'unknown' });
    add('cid-map-name', revised(cid, [[10, '/CIDToGIDMap /Identity', '/CIDToGIDMap /Other']]), { [cidMap]: 'fail' });
    add('cid-map-string', revised(cid, [[10, '/CIDToGIDMap /Identity', '/CIDToGIDMap (Identity)']]), { [cidMap]: 'fail' });
    // Keep an unreadable reference distinct from a proven missing entry.
    add('cid-map-unresolved', revised(cid, [[10, '/CIDToGIDMap /Identity', '/CIDToGIDMap 99 0 R']]), { [cidMap]: 'unknown' });
    add('cid-not-embedded', revised(cid, [...removeMap, [11, '/FontFile2 13 0 R']]),
        { [cidMap]: na, '6.2.11.4.1-1': 'fail' });
    add('cid-map-invisible', revised(fixture({ font: 'cid', mode: 3 }), removeMap),
        { [cidMap]: 'fail', '6.2.11.4.1-1': na });
    add('cid-absent-descendant', revised(cid, [[9, '[10 0 R]', '[]']]), { [subtype]: 'unknown', [cidMap]: 'unknown' });
    return cases;
}
