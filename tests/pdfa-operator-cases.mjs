import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';

const operators = '6.2.2-1';
const nesting = '6.1.13-8';
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');
const defaultGray = '/ColorSpace << /DefaultGray [/CalGray << /WhitePoint [0.95047 1 1.08883] >>] >>';
const unknown = 'ZZ';
const save = depth => 'q\n'.repeat(depth);
const restore = depth => 'Q\n'.repeat(depth);
const saved = depth => save(depth) + restore(depth);
const pass = { [operators]: 'pass', [nesting]: 'pass' };

function stream(data, entries = '', compressed = false) {
    const bytes = Buffer.from(data, 'latin1');
    const encoded = compressed ? deflateSync(bytes) : bytes;
    return `<< ${entries} ${compressed ? '/Filter /FlateDecode ' : ''}/Length ${encoded.length} >>\nstream\n`
        + encoded.toString('latin1') + '\nendstream';
}

function form(data) {
    return stream(data, '/Type /XObject /Subtype /Form /BBox [0 0 10 10] /Resources << >>', true);
}

function page(base, {
    contents = [],
    resources = '',
    entries = '',
    objects = [],
    compressed = false,
}) {
    const references = contents.map((_, index) => `${8 + index} 0 R`);
    const contentsEntry = references.length > 1 ? `[ ${references.join(' ')} ]` : references[0];
    return appendPdfRevision(base, new Map([
        [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100]'
            + ` /Resources << ${defaultGray} ${resources} >> ${contentsEntry ? `/Contents ${contentsEntry}` : ''} ${entries} >>`],
        ...contents.map((data, index) => [8 + index, stream(data, '', compressed)]),
        ...objects,
    ]));
}

function withAppearance(data) {
    return {
        entries: '/Annots [10 0 R]',
        objects: [
            [10, '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [10 10 20 20] /P 3 0 R /AP << /N 11 0 R >> >>'],
            [11, form(data)],
        ],
    };
}

function withForm(data, depth = 1) {
    return {
        contents: [save(depth) + '/Fm Do\n' + restore(depth)],
        resources: '/XObject << /Fm 10 0 R >>',
        objects: [[10, form(data)]],
    };
}

function inlineImage(data) {
    return `BI /W ${data.length} /H 1 /BPC 8 /CS /G ID\n${data}\nEI\n`;
}

const literalAndComment = `% ${save(1).trimEnd()} Q ${unknown}\n`
    + `/Span << /ActualText (${'q '.repeat(30)} Q ${unknown}) >> BDC q Q EMC`;

function fixture(base, name, options, expect) {
    return { name, file: name, profile: '3u', bytes: page(base, options), expect };
}

export function makePdfaOperatorReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const documents = [
        ['operators-known.pdf', { contents: ['q /RelativeColorimetric ri 0 0 m 5 5 l h n Q'] }, pass],
        ['operators-unknown.pdf', { contents: [`q ${unknown} Q`], compressed: true }, { ...pass, [operators]: 'fail' }],
        ['operators-unknown-bx-ex.pdf', { contents: [`q BX ${unknown} EX Q`] }, { ...pass, [operators]: 'fail' }],
        ['operators-adjacent-letters.pdf', { contents: ['q qQ Q'] }, { ...pass, [operators]: 'fail' }],
        ['operators-reserved-prefix.pdf', { contents: ['q BM Q'] }, { ...pass, [operators]: 'fail' }],
        ['operators-literal-and-comment.pdf', { contents: [literalAndComment] }, pass],
        ['operators-depth-28.pdf', { contents: [saved(28)] }, pass],
        ['operators-depth-29.pdf', { contents: [saved(29)] }, { ...pass, [nesting]: 'fail' }],
        ['operators-sequential-saves.pdf', { contents: ['q Q\n'.repeat(60)] }, pass],
        ['operators-depth-across-streams.pdf', { contents: [save(14), save(15) + restore(29)] },
            { ...pass, [nesting]: 'fail' }],
        ['operators-form-unknown.pdf', withForm(`q ${unknown} Q`), { ...pass, [operators]: 'fail' }],
        ['operators-form-independent-depth.pdf', withForm(saved(28), 2), pass],
        ['operators-form-depth-29.pdf', withForm(saved(29)), { ...pass, [nesting]: 'fail' }],
        ['operators-appearance-depth-29.pdf', withAppearance(saved(29)), { ...pass, [nesting]: 'fail' }],
        ['operators-pixel-data.pdf', { contents: [save(28) + inlineImage(`${'q '.repeat(33)} Q ${unknown}`) + restore(28)] }, pass],
    ];
    return documents.map(([file, options, expect]) => fixture(base, file, options, expect));
}

export function makePdfaOperatorCases(xml) {
    const base = makePdf(xml, { xmp });
    const filter = deflateSync(Buffer.of(0x80)).toString('latin1');
    const unresolvedImage = 'BI /W 1 /H 1 /BPC 8 /CS /G /F /Fl ID\n' + filter + '\nEI\n';
    const documents = [
        ['unknown operator just after a byte-delimited inline image', {
            contents: [save(1) + inlineImage('q') + `${unknown}\n` + restore(1)],
        }, { ...pass, [operators]: 'fail' }],
        ['unverified inline image leaves operator and nesting checks open', {
            contents: [save(1) + unresolvedImage + restore(1)],
        }, { [operators]: 'unknown', [nesting]: 'unknown' }],
        ['known unknown operator survives an unclosed content scan', {
            contents: [`q ${unknown}\n` + unresolvedImage + restore(1)],
        }, { [operators]: 'fail', [nesting]: 'unknown' }],
        ['known excessive nesting survives an unclosed content scan', {
            contents: [save(29) + unresolvedImage + restore(29)],
        }, { [operators]: 'unknown', [nesting]: 'fail' }],
        ['unknown operator in an unused Form leaves its applicability open', {
            ...withForm('BX PS EX'),
            contents: [saved(1)],
        }, { ...pass, [operators]: 'unknown' }],
        ['nesting limits still apply to an unused Form', {
            ...withForm(saved(29)),
            contents: [saved(1)],
        }, { ...pass, [nesting]: 'fail' }],
        ['malformed number adjacent to an operator leaves the content scan open', {
            contents: ['q 1q Q'],
        }, { [operators]: 'unknown', [nesting]: 'unknown' }],
        ['top-level operator checks ignore tokens nested in marking properties', {
            contents: [`q /Span << /Probe [q ${unknown}] >> BDC EMC Q`],
        }, pass],
    ];
    return documents.map(([name, options, expect]) => fixture(base, name, options, expect));
}
