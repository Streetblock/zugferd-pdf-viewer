import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';

const parityRule = '6.1.6-1';
const digitsRule = '6.1.6-2';
const inlineFilterRule = '6.1.10-1';
const validHex = { [parityRule]: 'pass', [digitsRule]: 'pass' };
const allowedInline = { [inlineFilterRule]: 'pass' };
const bannedInline = { [inlineFilterRule]: 'fail' };
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');
const grayResources = '/ColorSpace << /DefaultGray [/CalGray << /WhitePoint [0.95047 1 1.08883] >>] >>';
const fakeInline = 'BI /F /LZW ID <123G> EI';
const rawPixels = '<123G> EI <ABC> BI /F /LZW ID fake';
const flatePixel = deflateSync(Buffer.of(0x80));
// Clear-table code, one pixel byte, and EOD, encoded with 9-bit LZW codes.
const lzwPixel = Buffer.of(0x80, 0x20, 0x20, 0x20);

function stream(data, dictionary = '', compress = false) {
    const bytes = Buffer.from(data, 'latin1');
    const encoded = compress ? deflateSync(bytes) : bytes;
    return `<< ${dictionary} ${compress ? '/Filter /FlateDecode ' : ''}/Length ${encoded.length} >>\nstream\n`
        + encoded.toString('latin1') + '\nendstream';
}

function form(data) {
    return stream(data, `/Type /XObject /Subtype /Form /BBox [0 0 10 10] /Resources << ${grayResources} >>`, true);
}

function makeDocument(base, { contents, entries = '', resources = '', objects = [], compress = false } = {}) {
    const contentsEntry = contents == null ? '' : '/Contents 8 0 R';
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100]'
        + ` /Resources << ${grayResources} ${resources} >> ${contentsEntry} ${entries} >>`;
    const revision = new Map([[3, page]]);
    if (contents != null) revision.set(8, stream(contents, '', compress));
    for (const [object, data] of objects) revision.set(object, data);
    return appendPdfRevision(base, revision);
}

function inlineImage(dictionary = '', pixel = '\x80', dimensions = '/W 1 /H 1 /BPC 8 /CS /G') {
    return `q\nBI ${dimensions} ${dictionary} ID\n${Buffer.from(pixel, 'latin1').toString('latin1')}\nEI\nQ`;
}

function withTrailerId(base, firstId) {
    const pdf = Buffer.from(base).toString('latin1');
    const updated = pdf.replace(/\/ID \[<[^>]+> (<[^>]+>)\]/, `/ID [${firstId} $1]`);
    assert.notEqual(updated, pdf, 'Expected a trailer ID to replace.');
    return Buffer.from(updated, 'latin1');
}

export function withCompressedObject(base, body, key = '/Lang') {
    const partial = makeDocument(base, { entries: `${key} 8 0 R` });
    const original = partial.toString('latin1');
    const offset = /\nstartxref\n(\d+)\n%%EOF\n$/.exec(original)?.[1];
    const fileId = /\/ID \[<[^>]+> <[^>]+>\]/.exec(original.slice(Number(offset)))?.[0];
    assert.ok(offset && fileId, 'Expected the base revision trailer.');
    const objectStream = Buffer.from('9 0 obj\n'
        + stream(`8 0 ${body}`, '/Type /ObjStm /N 1 /First 4', true) + '\nendobj\n', 'latin1');
    const position = partial.length + objectStream.length;
    const rows = Buffer.alloc(3 * 7);
    for (const [row, [type, address]] of [[2, 9], [1, partial.length], [1, position]].entries()) {
        rows[row * 7] = type;
        rows.writeUInt32BE(address, row * 7 + 1);
    }
    const cross = Buffer.from('10 0 obj\n'
        + stream(rows, `/Type /XRef /Size 11 /Root 1 0 R /Prev ${offset} /W [1 4 2] /Index [8 3] ${fileId}`, true)
        + `\nendobj\nstartxref\n${position}\n%%EOF\n`, 'latin1');
    return Buffer.concat([partial, objectStream, cross]);
}

const pdfaCase = (name, bytes, expect) => ({ name, file: name, bytes, profile: '3u', expect });

export function makePdfaLexicalReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const cases = [
        ['lexical-hex-pdf-whitespace.pdf', makeDocument(base, { entries: '/Lang <65\0\t\n\f\r 6E>' }), validHex],
        ['lexical-hex-odd.pdf', makeDocument(base, { entries: '/Lang <414>' }), {
            [parityRule]: 'fail', [digitsRule]: 'pass',
        }],
        ['lexical-hex-invalid-even.pdf', makeDocument(base, { entries: '/Lang <414G>' }), {
            [parityRule]: 'pass', [digitsRule]: 'fail',
        }],
        ['lexical-hex-invalid-odd.pdf', makeDocument(base, { entries: '/Lang <41G>' }), {
            [parityRule]: 'fail', [digitsRule]: 'fail',
        }],
        ['lexical-literal-and-comment.pdf', makeDocument(base, {
            entries: '/Lang (literal \\(escaped\\) <41G>) % <G>\n /Rotate 0',
            contents: `% ${fakeInline}\n/Span << /ActualText (literal \\(escaped\\) ${fakeInline}) >> BDC q Q EMC`,
        }), { ...validHex, [inlineFilterRule]: 'not-applicable' }],
        ['lexical-hex-stream-dictionary.pdf', makeDocument(base, {
            contents: 'q Q', objects: [[8, stream('q Q', '/Probe <414G>')]],
        }), { [parityRule]: 'pass', [digitsRule]: 'fail' }],
        ['lexical-hex-trailer-id.pdf', withTrailerId(base, '<001>'), {
            [parityRule]: 'fail', [digitsRule]: 'pass',
        }],
        ['lexical-hex-compressed-object.pdf', withCompressedObject(base, '<414G>'), {
            [parityRule]: 'pass', [digitsRule]: 'fail',
        }],
        ['lexical-hex-content-stream.pdf', makeDocument(base, {
            contents: '/Span << /ActualText <414> >> BDC q Q EMC', compress: true,
        }), { [parityRule]: 'fail', [digitsRule]: 'pass' }],
        ['lexical-inline-allowed-alias.pdf', makeDocument(base, {
            contents: inlineImage('/F /AHx /Probe (<41G> /Filter /LZW ID EI)', '80>'),
        }), { ...validHex, ...allowedInline }],
        ['lexical-inline-allowed-chain.pdf', makeDocument(base, {
            contents: inlineImage('/Filter [/ASCIIHexDecode /FlateDecode]', flatePixel.toString('hex') + '>'),
        }), allowedInline],
        ['lexical-inline-no-filter.pdf', makeDocument(base, { contents: inlineImage() }), allowedInline],
        ['lexical-inline-lzw-alias.pdf', makeDocument(base, { contents: inlineImage('/F /LZW', lzwPixel) }), bannedInline],
        ['lexical-inline-in-form.pdf', makeDocument(base, {
            contents: '/Fm Do', resources: '/XObject << /Fm 9 0 R >>',
            objects: [[9, form(inlineImage('/F /LZWDecode', lzwPixel))]],
        }), bannedInline],
        ['lexical-inline-crypt-identity.pdf', makeDocument(base, {
            contents: inlineImage('/F /Crypt /DP << /Name /Identity >>'),
        }), bannedInline],
        ['lexical-inline-unknown-chain.pdf', makeDocument(base, {
            contents: inlineImage('/F [/AHx /Bogus]', '80>'),
        }), bannedInline],
        ['lexical-inline-in-appearance.pdf', makeDocument(base, {
            entries: '/Annots [8 0 R]',
            objects: [
                [8, '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [10 10 20 20] /P 3 0 R /AP << /N 9 0 R >> >>'],
                [9, form(inlineImage('/F /Bogus'))],
            ],
        }), bannedInline],
        ['lexical-binary-image-stream.pdf', makeDocument(base, {
            contents: '/Img Do', resources: '/XObject << /Img 9 0 R >>',
            objects: [[9, stream(rawPixels, '/Type /XObject /Subtype /Image /Height 1 /BitsPerComponent 8'
                + ` /Width ${rawPixels.length} /ColorSpace /DeviceGray`)]],
        }), { ...validHex, [inlineFilterRule]: 'not-applicable' }],
    ];
    return cases.map(([file, bytes, expect]) => pdfaCase(file, bytes, expect));
}

export function makePdfaLexicalCases(xml) {
    const base = makePdf(xml, { xmp });
    return [
        pdfaCase('numeric inline image filter is invalid', makeDocument(base, {
            contents: inlineImage('/F 1'),
        }), bannedInline),
        pdfaCase('a null item in an inline filter array is invalid', makeDocument(base, {
            contents: inlineImage('/F [/AHx null]', '80>'),
        }), bannedInline),
        pdfaCase('literal EI and fake BI in known unfiltered pixel data are not tokens', makeDocument(base, {
            contents: inlineImage('', rawPixels, `/W ${rawPixels.length} /H 1 /BPC 8 /CS /G`),
        }), { ...validHex, ...allowedInline }),
        pdfaCase('a Flate-only inline image leaves subsequent content inspection open', makeDocument(base, {
            contents: inlineImage('/F /Fl', flatePixel),
        }), {
            [parityRule]: 'unknown', [digitsRule]: 'unknown', [inlineFilterRule]: 'unknown',
            '6.1.13-1': 'unknown', '6.1.13-2': 'unknown', '6.1.13-3': 'unknown',
            '6.1.13-4': 'unknown', '6.1.13-5': 'unknown',
        }),
        pdfaCase('a PatternType entry does not make an image XObject a tiling pattern', makeDocument(base, {
            contents: '/Img Do', resources: '/XObject << /Img 9 0 R >>',
            objects: [[9, stream(fakeInline, '/Type /XObject /Subtype /Image /PatternType 1 /Height 1 /BitsPerComponent 8'
                + ` /Width ${fakeInline.length} /ColorSpace /DeviceGray`)]],
        }), { ...validHex, [inlineFilterRule]: 'not-applicable' }),
        pdfaCase('an untyped tiling pattern is identified by its pattern resource entry', makeDocument(base, {
            contents: '/Pattern cs /P1 scn 0 0 10 10 re f', resources: '/Pattern << /P1 9 0 R >>',
            objects: [[9, stream(inlineImage('/F /Crypt'), '/PatternType 1 /PaintType 1 /TilingType 1 '
                + `/BBox [0 0 1 1] /XStep 1 /YStep 1 /Resources << ${grayResources} >>`)]],
        }), bannedInline),
    ];
}
