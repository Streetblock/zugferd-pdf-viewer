import assert from 'node:assert/strict';
import { appendPdfRevision } from './pdf-fixtures.mjs';
import { makePdfaFontFixture } from './pdfa-font-cases.mjs';
import { makeNativeType1, makeNativeType1C } from './pdfa-native-font-fixtures.mjs';

const charSet = '6.2.11.4.2-1';
const cidSet = '6.2.11.4.2-2';
const na = 'not-applicable';

// Original CID-keyed CFF, including implicit CID 0 and two additional
// glyphs. The charset supplies CIDs, not glyph names or character codes.
function makeCidCff(format, malformed) {
    const index = (...items) => {
        let at = 1;
        return Buffer.concat([Buffer.from([0, items.length, 1, at, ...items.map(item => at += item.length)]), ...items]);
    };
    const number = n => [28, n >> 8, n & 255];
    const head = Buffer.concat([Buffer.from([1, 0, 4, 4]), index(Buffer.from('ABCDEF+PdfaTest'))]);
    const strings = Buffer.concat([index(Buffer.from('Adobe'), Buffer.from('Identity')), Buffer.alloc(2)]);
    const charset = Buffer.from(format === 0 ? [0, 0, 1, 0, malformed ? 1 : 9]
        : format === 1 ? [1, 0, 1, 1] : [2, 0, 1, 0, 1]);
    const glyphs = index(Buffer.from([14]), Buffer.from([159, 139, 21, 239, 239, 5, 14]), Buffer.from([14]));
    const select = Buffer.from(format === 0 ? [0, 0, 0, 0] : [3, 0, 1, 0, 0, 0, 0, 3]);
    const privateDict = Buffer.from([...number(600), 20]);
    const fd = offset => index(Buffer.from([...number(privateDict.length), ...number(offset), 18]));
    const top = offset => {
        const charsAt = offset + charset.length;
        const selectAt = charsAt + glyphs.length;
        return index(Buffer.from([...number(391), ...number(392), 139, 12, 30, ...number(10), 12, 34,
            ...number(offset), 15, ...number(charsAt), 17, ...number(selectAt), 12, 37,
            ...number(selectAt + select.length), 12, 36]));
    };
    const offset = head.length + top(0).length + strings.length;
    return Buffer.concat([head, top(offset), strings, charset, glyphs, select,
        fd(offset + charset.length + glyphs.length + select.length + fd(0).length), privateDict]);
}

function subset(xml, options, { name = 'ABCDEF+PdfaTest', entry = '', cff, malformed = false } = {}) {
    const base = makePdfaFontFixture(xml, { conformance: 'U', ...options });
    const text = base.toString('latin1');
    const changes = new Map();
    function original(id) {
        const tag = '\n' + id + ' 0 obj\n';
        const start = text.lastIndexOf(tag);
        assert.notEqual(start, -1, tag);
        return text.slice(start + tag.length, text.indexOf('\nendobj', start));
    }
    const ids = options.font === 'cid' ? [9, 10, 11] : [9, 11];
    for (const id of ids) {
        let body = original(id).replace('/PdfaTest', '/' + name);
        if (id === 11 && entry) body = body.replace(/ >>$/, ' ' + entry + ' >>');
        changes.set(id, body);
    }
    // Preserve the trailer size across the revision.
    const last = Number(text.slice(text.lastIndexOf('trailer')).match(/\/Size (\d+)/)[1]) - 1;
    if (!changes.has(last)) changes.set(last, original(last));
    if (cff !== undefined) {
        const bytes = makeCidCff(cff, malformed);
        changes.set(10, changes.get(10).replace('/CIDFontType2', '/CIDFontType0').replace(' /CIDToGIDMap /Identity', ''));
        changes.set(11, changes.get(11).replace('/FontFile2', '/FontFile3'));
        changes.set(13, '<< /Length ' + bytes.length + ' /Subtype /CIDFontType0C >>\nstream\n'
            + bytes.toString('latin1') + '\nendstream');
    }
    return appendPdfRevision(base, changes);
}

export function makePdfaFontSubsetCases(xml) {
    const cases = [];
    function add(label, options, data, status) {
        const expect = options.font === 'cid' ? { [cidSet]: status, [charSet]: na } : { [charSet]: status, [cidSet]: na };
        cases.push({ name: 'font-subset-' + label + '.pdf', bytes: subset(xml, options, data),
            profile: '3u', comparisonProfile: '3u', expect });
    }
    const type1 = { font: 'simple', simpleSubtype: 'Type1', simpleProgram: { key: 'FontFile', ...makeNativeType1() } };
    const cff = { ...type1, simpleProgram: { key: 'FontFile3', lengths: '/Subtype /Type1C', bytes: makeNativeType1C() } };
    const complete = { entry: '/CharSet (/A/space)' };
    const missing = { entry: '/CharSet (/A)' };
    add('type1-complete', type1, complete, 'pass');
    add('type1-escaped', { ...type1, compressed: true }, { entry: '/CharSet (/#41/space)' }, 'pass');
    add('type1-notdef', type1, { entry: '/CharSet (/.notdef/A/space)' }, 'pass');
    add('type1-missing-unused', type1, missing, 'fail');
    add('type1-missing-used', type1, { entry: '/CharSet (/space)' }, 'fail');
    add('type1-extra', type1, { entry: '/CharSet (/A/space/B)' }, 'fail');
    add('type1-unresolved', type1, { entry: '/CharSet 99 0 R' }, 'unknown');
    add('type1-optional', type1, {}, na);
    add('type1-full-font', type1, { ...missing, name: 'PdfaTest' }, na);
    add('type1-prefix-case', type1, { ...missing, name: 'abcDEF+PdfaTest' }, na);
    add('type1-unused', { ...type1, content: 'BT /F1 12 Tf ET' }, missing, na);
    add('type1-invisible', { ...type1, mode: 3 }, missing, 'fail');
    add('type1-empty-text', { ...type1, content: 'BT /F1 12 Tf () Tj ET' }, missing, 'fail');
    add('type1c-complete', cff, complete, 'pass');
    add('type1c-missing-unused', cff, missing, 'fail');
    const cid = { font: 'cid', cidSet: [0, 1, 2] };
    add('cid-identity', cid, {}, 'pass');
    add('cid-compressed', { ...cid, compressed: true, placement: 'form' }, {}, 'pass');
    add('cid-optional', { font: 'cid' }, {}, na);
    add('cid-full-font', { ...cid, cidSet: [0] }, { name: 'PdfaTest' }, na);
    add('cid-unresolved', { font: 'cid' }, { entry: '/CIDSet 99 0 R' }, 'unknown');
    // veraPDF 1.30.2 accepts these /Identity omissions, even if the
    // missing CID is used. Table 117 makes each original GID addressable.
    add('cid-missing-used', { ...cid, cidSet: [0, 2] }, {}, 'fail');
    add('cid-missing-unused', { ...cid, cid: 2, cidSet: [0, 2] }, {}, 'fail');
    add('cid-missing-zero', { ...cid, cidSet: [1, 2] }, {}, 'fail');
    add('cid-extra', { ...cid, cidSet: [0, 1, 2, 3] }, {}, 'fail');
    add('cid-stream-swap', { ...cid, mappedCidGlyphs: [[1, 2], [2, 1]] }, {}, 'pass');
    add('cid-stream-alias', { ...cid, mappedCidGlyphs: [[1, 1], [2, 2], [3, 1]], cidSet: [0, 1, 2, 3] }, {}, 'pass');
    add('cid-stream-missing-alias', { ...cid, mappedCidGlyphs: [[1, 1], [2, 2], [3, 1]] }, {}, 'fail');
    add('cid-stream-out-of-range', { ...cid, mappedCidGlyphs: [[1, 1], [2, 7]] }, {}, 'unknown');
    for (const format of [0, 1, 2]) {
        const cids = format === 0 ? [0, 1, 9] : [0, 1, 2];
        add('cid-cff-' + format, { ...cid, cidSet: cids }, { cff: format }, 'pass');
        add('cid-cff-' + format + '-missing', { ...cid, cidSet: [0, 1] }, { cff: format }, 'fail');
    }
    add('cid-cff-duplicate', cid, { cff: 0, malformed: true }, 'unknown');
    return cases;
}
