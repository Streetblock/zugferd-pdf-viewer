import assert from 'node:assert/strict';
import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';
import { makePdfaFontFixture } from './pdfa-font-cases.mjs';

const boundaryRule = '6.1.9-1';
const nameRule = '6.1.8-1';
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');
const fakeEnd = '(literal\nendobj\nendstream\nnext) % token-looking endobj\n';
const markedContent = '/Span << /ActualText (alpha\nendobj\nendstream\nomega) >> BDC q Q EMC';
const gray = '[/CalGray << /WhitePoint [0.95047 1 1.08883] >>]';
const tint = '<< /FunctionType 2 /Domain [0 1] /C0 [1] /C1 [0] /N 1 >>';

function page(extra = '', resources = '<< >>') {
    return `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources ${resources} ${extra} >>`;
}

function stream(data) {
    return `<< /Length ${Buffer.byteLength(data, 'latin1')} >>\nstream\n${data}\nendstream`;
}

function wrapObject(base, {
    number = 3, body = page(), firstSeparator = ' ', secondSeparator = ' ',
    beforeNumber = '', afterObj = '\n', beforeEndobj = '\n', afterEndobj = '\n', endobj = 'endobj',
} = {}) {
    const pdf = Buffer.from(base).toString('latin1');
    const previous = /\nstartxref\n(\d+)\n%%EOF\n$/.exec(pdf)?.[1];
    const fileId = /\/ID \[<[^>]+> <[^>]+>\]/.exec(pdf.slice(Number(previous)))?.[0];
    assert.ok(previous && fileId, 'Expected a previous classic cross-reference section.');
    const target = pdf.length + beforeNumber.length;
    const fragment = pdf + `${beforeNumber}${number}${firstSeparator}0${secondSeparator}obj${afterObj}`
        + `${body}${beforeEndobj}${endobj}${afterEndobj}`;
    const offset = String(target).padStart(10, '0');
    return Buffer.from(fragment + `xref\n${number} 1\n${offset} 00000 n \ntrailer\n<< /Size ${Math.max(7, number) + 1}`
        + ` /Root 1 0 R ${fileId} /Prev ${previous} >>\nstartxref\n${fragment.length}\n%%EOF\n`, 'latin1');
}

function withFakeEnds(base) {
    return appendPdfRevision(base, new Map([
        [3, page('/Contents 8 0 R /Lang ' + fakeEnd)], [8, stream(markedContent)],
    ]));
}

function separation(name) {
    return `[/Separation /${name} ${gray} ${tint}]`;
}

function deviceN(component) {
    return `[/DeviceN [/${component}] ${gray} ${tint} << /Colorants << /${component} ${separation(component)} >>  >>]`;
}

function withColorSpace(base, space, { resource = 'Spot', extra = '', additional = '' } = {}) {
    const paint = `/${resource} cs 0.6 scn 0 0 10 10 re f`;
    const resources = `<< /ColorSpace << /${resource} ${space} ${additional} >> >>`;
    return appendPdfRevision(base, new Map([[3, page('/Contents 8 0 R ' + extra, resources)], [8, stream(paint)]]));
}

function withStructureType(base, name, { type = '/Type /StructElem', roleMap = '' } = {}) {
    const catalog = '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 7 0 R >> /AF [4 0 R]'
        + ' /Metadata 6 0 R /MarkInfo << /Marked true >> /StructTreeRoot 9 0 R >>';
    return appendPdfRevision(base, new Map([
        [1, catalog], [8, `<< ${type} /S /${name} /P 9 0 R /Pg 3 0 R >>`],
        [9, `<< /Type /StructTreeRoot /K [8 0 R] ${roleMap} >>`],
    ]));
}

function replaceFontName(bytes, key, value) {
    const original = `/${key} /PdfaTest`;
    const replacement = `/${key} /${value}`;
    assert.equal(replacement.length, original.length, 'Font name replacement must preserve byte offsets.');
    const pdf = Buffer.from(bytes).toString('latin1');
    const updated = pdf.replace(original, replacement);
    assert.notEqual(updated, pdf, 'Expected a font name to replace.');
    return Buffer.from(updated, 'latin1');
}

function testCase(name, bytes, rule, status) {
    return { name, file: name, bytes, profile: '3u', expect: { [rule]: status } };
}

export function makePdfaObjectBoundaryNameReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const fakeEnds = withFakeEnds(base);
    const boundaries = [
        ['object-tabs-formfeed-crlf.pdf', wrapObject(base, {
            firstSeparator: '\t', secondSeparator: '\f', beforeNumber: '\r\n', afterObj: '\r\n', beforeEndobj: '\r\n', afterEndobj: '\r\n',
        }), 'pass'],
        ['object-nul-lf-and-cr.pdf', wrapObject(base, {
            firstSeparator: '\0', secondSeparator: '\n', beforeNumber: '\r', afterObj: '\r', beforeEndobj: '\r', afterEndobj: '\r',
        }), 'pass'],
        ['object-two-first-separator-bytes.pdf', wrapObject(base, { firstSeparator: '\r\n' }), 'fail'],
        ['object-two-second-separator-bytes.pdf', wrapObject(base, { secondSeparator: '\t ' }), 'fail'],
        ['object-missing-eol-before-number.pdf', wrapObject(base, { beforeNumber: ' ' }), 'fail'],
        ['object-missing-eol-after-obj.pdf', wrapObject(base, { afterObj: '% comment follows keyword\n' }), 'fail'],
        ['object-stream-missing-eol-before-endobj.pdf', wrapObject(fakeEnds, {
            number: 8, body: stream(markedContent), beforeEndobj: ' ',
        }), 'fail'],
        ['object-literal-missing-eol-after-endobj.pdf', wrapObject(base, {
            body: page('/Lang ' + fakeEnd), afterEndobj: ' % comment follows keyword\n',
        }), 'fail'],
        ['object-fake-endobj-markers.pdf', fakeEnds, 'pass'],
        ['object-superseded-wrapper.pdf', wrapObject(wrapObject(base, { firstSeparator: '  ' })), 'pass'],
    ];
    const names = [
        ['name-separation-utf8-raw-and-escaped.pdf', withColorSpace(base, separation('Caf\xc3\xa9'), {
            additional: `/Unused ${separation('Th#c3#a9')}`,
        }), 'pass'],
        ['name-separation-raw-invalid-byte.pdf', withColorSpace(base, separation('Caf\xff')), 'fail'],
        ['name-separation-escaped-truncation.pdf', withColorSpace(base, separation('Caf#C3')), 'fail'],
        ['name-devicen-colorant.pdf', withColorSpace(base, deviceN('Tone#FF')), 'fail'],
        ['name-untyped-structure-element.pdf', withStructureType(base, 'Custom#FF', { type: '' }), 'fail'],
        ['name-invalid-rolemap-key.pdf', withStructureType(base, 'P', {
            roleMap: '/RoleMap << /Unused#FF /P >>',
        }), 'fail'],
        ['name-invalid-rolemap-target.pdf', withStructureType(base, 'P', {
            roleMap: '/RoleMap << /Unused /Custom#FF >>',
        }), 'fail'],
        ['name-unrelated-opaque-identifiers.pdf', withColorSpace(base, separation('Spot'), {
            resource: 'Spot#FF', extra: '/PrivateProbe /Caf#FF',
        }), 'pass'],
    ];
    return [
        ...boundaries.map(([file, bytes, status]) => testCase(file, bytes, boundaryRule, status)),
        ...names.map(([file, bytes, status]) => testCase(file, bytes, nameRule, status)),
    ];
}

export function makePdfaObjectBoundaryNameCases(xml) {
    const base = makePdf(xml, { xmp });
    const font = makePdfaFontFixture(xml, { font: 'cid', conformance: 'U' });
    return [
        testCase('an unestablished endobj leaves the object boundary open', wrapObject(base, { endobj: '' }), boundaryRule, 'unknown'),
        testCase('a comment between object and generation numbers is not a single separator', wrapObject(base, {
            firstSeparator: ' % comment in object header\n',
        }), boundaryRule, 'fail'),
        testCase('a comment after a literal still allows a newline before the closing keyword', wrapObject(base, {
            number: 8, body: '(aux) % harmless endobj text',
        }), boundaryRule, 'pass'),
        testCase('an unrelated dictionary resembling a shading does not declare colorants', appendPdfRevision(base, new Map([
            [3, page(`/PrivateProbe << /ShadingType 2 /ColorSpace ${separation('Value#FF')} >>`)],
        ])), nameRule, 'not-applicable'),
        testCase('a raw invalid UTF-8 byte in a font name fails', replaceFontName(font, 'BaseFont', 'PdfaTes\xff'), nameRule, 'fail'),
        testCase('the escaped invalid UTF-8 byte in a font descriptor fails', replaceFontName(font, 'FontName', 'PdfaT#FF'), nameRule, 'fail'),
        testCase('the escaped UTF-8 font name passes', replaceFontName(font, 'BaseFont', 'Fo#C3#A9'), nameRule, 'pass'),
    ];
}
