import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';

const lengthRule = '6.1.7.1-1';
const eolRule = '6.1.7.1-2';
const externalRule = '6.1.7.1-3';
const filterRule = '6.1.7.2-1';
const rules = [lengthRule, eolRule, externalRule, filterRule];
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');
const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 8 0 R >>';
const flate = deflateSync('q Q');
// Clear-table code, three literal bytes, and EOD, encoded with 9-bit LZW codes.
const lzw = Buffer.from('801c44051808', 'hex');

function streamCase(base, name, {
    data = 'q Q', dictionary = '', length, openingEol = '\n', closingEol = '\n',
    referenced = true, extra = [],
}, expect) {
    const bytes = Buffer.from(data, 'latin1');
    const stream = `<< ${dictionary} /Length ${length ?? bytes.length} >>\nstream${openingEol}`
        + bytes.toString('latin1') + `${closingEol}endstream`;
    const objects = new Map([[8, stream], ...extra]);
    if (referenced) objects.set(3, page);
    return { name, file: name, profile: '3u', bytes: appendPdfRevision(base, objects), expect };
}

function xrefStreamWithoutClosingEol(xml) {
    const pdf = Buffer.from(makePdf(xml, { xmp, objectStream: true }));
    const eol = pdf.lastIndexOf('\nendstream\nendobj\nstartxref\n');
    assert.ok(eol !== -1, 'Expected a final cross-reference stream before startxref.');
    const file = 'stream-xref-missing-closing-eol.pdf';
    return {
        name: file, file, profile: '3u', bytes: Buffer.concat([pdf.subarray(0, eol), pdf.subarray(eol + 1)]),
        expect: { [lengthRule]: 'pass', [eolRule]: 'fail', [externalRule]: 'pass', [filterRule]: 'pass' },
    };
}

export function makePdfaStreamReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const markedContent = '/Span << /ActualText (alpha\nendstream\nomega) >> BDC\nq Q EMC';
    const cases = [
        ['stream-lf-indirect-length.pdf', {
            data: markedContent, length: '9 0 R', extra: [[9, String(markedContent.length)]],
        }, []],
        ['stream-crlf-flate.pdf', {
            data: flate, dictionary: '/Filter /FlateDecode', openingEol: '\r\n', closingEol: '\r\n',
        }, []],
        ['stream-closing-cr.pdf', { closingEol: '\r' }, []],
        ['stream-wrong-encoded-length.pdf', {
            data: flate, length: 3, dictionary: '/Filter /FlateDecode',
        }, [lengthRule]],
        ['stream-missing-closing-eol.pdf', { closingEol: '' }, [eolRule]],
        ['stream-opening-cr.pdf', { openingEol: '\r' }, [eolRule]],
        ['stream-external-f.pdf', { dictionary: '/F (example.txt)' }, [externalRule]],
        ['stream-external-ffilter.pdf', { dictionary: '/FFilter /FlateDecode' }, [externalRule]],
        ['stream-external-fdecodeparms.pdf', { dictionary: '/FDecodeParms << >>' }, [externalRule]],
        ['stream-null-external-keys.pdf', { dictionary: '/F null /FFilter null /FDecodeParms null' }, []],
        ['stream-allowed-filter-array.pdf', {
            data: flate.toString('hex') + '>', dictionary: '/Filter [/ASCIIHexDecode /FlateDecode] /DecodeParms [null null]',
        }, []],
        ['stream-disallowed-lzw.pdf', { data: lzw, dictionary: '/Filter /LZWDecode' }, [filterRule]],
        ['stream-disallowed-filter-alias.pdf', { data: flate, dictionary: '/Filter /Fl' }, [filterRule]],
        ['stream-unreferenced-with-unknown-filter.pdf', { dictionary: '/Filter /Unknown', referenced: false }, [filterRule]],
        ['stream-crypt-default-identity.pdf', { dictionary: '/Filter /Crypt' }, []],
        ['stream-crypt-identity-in-array.pdf', {
            data: flate, dictionary: '/Filter [/Crypt /FlateDecode] /DecodeParms [<< /Name /Identity >> null]',
        }, []],
        ['stream-crypt-non-identity.pdf', { dictionary: '/Filter /Crypt /DecodeParms << /Name /Else >>' }, [filterRule]],
    ];
    return [
        ...cases.map(([file, options, failures]) => streamCase(base, file, options,
            Object.fromEntries(rules.map(id => [id, failures.includes(id) ? 'fail' : 'pass'])))),
        xrefStreamWithoutClosingEol(xml),
    ];
}

export function makePdfaStreamCases(xml) {
    const base = makePdf(xml, { xmp });
    const markedContent = '/Span << /ActualText (alpha\nendstream\nendobj\nomega) >> BDC\nq Q EMC';
    const cases = [
        ['unresolved Stream Length leaves the raw length open', { length: '99 0 R' }, { [lengthRule]: 'unknown' }],
        ['fractional Stream Length does not identify a byte count', { length: '3.3' }, { [lengthRule]: 'fail' }],
        ['payload ending with CR preserves the byte before the closing LF', { data: 'q Q\r' }, { [lengthRule]: 'pass', [eolRule]: 'pass' }],
        ['stream and object terminators inside encoded bytes are not the physical boundary', {
            data: markedContent,
        }, { [lengthRule]: 'pass', [eolRule]: 'pass' }],
        ['declared length cannot turn two embedded tokens into the physical boundary', {
            data: markedContent, length: markedContent.indexOf('\nendstream'),
        }, { [lengthRule]: 'fail', [eolRule]: 'pass' }],
        ['indirect nulls count as absent external stream keys', {
            dictionary: '/F 9 0 R /FFilter 9 0 R /FDecodeParms 9 0 R', extra: [[9, 'null']],
        }, { [externalRule]: 'pass' }],
        ['unresolved external stream F leaves the rule open', { dictionary: '/F 99 0 R' }, { [externalRule]: 'unknown' }],
        ['filter with a numeric value is invalid', { dictionary: '/Filter 17' }, { [filterRule]: 'fail' }],
        ['a null item in the Filter array is invalid', {
            data: '712051>', dictionary: '/Filter [/ASCIIHexDecode null]',
        }, { [filterRule]: 'fail' }],
        ['unresolved stream Filter leaves the filter rule open', { dictionary: '/Filter 99 0 R' }, { [filterRule]: 'unknown' }],
        ['an explicit null Crypt Name uses the Identity default', {
            dictionary: '/Filter /Crypt /DecodeParms << /Name null >>',
        }, { [filterRule]: 'pass' }],
        ['misaligned DecodeParms length for a filter array is invalid', {
            data: flate, dictionary: '/Filter [/Crypt /FlateDecode] /DecodeParms [<< /Name /Identity >>]',
        }, { [filterRule]: 'fail' }],
        ['Identity on a different filter cannot authorize a non-Identity Crypt', {
            data: flate, dictionary: '/Filter [/Crypt /FlateDecode] /DecodeParms [<< /Name /Else >> << /Name /Identity >>]',
        }, { [filterRule]: 'fail' }],
    ];
    return cases.map(([name, options, expect]) => streamCase(base, name, options, expect));
}
