import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';
import { withCompressedObject } from './pdfa-lexical-cases.mjs';

const integer = '6.1.13-1';
const maxReal = '6.1.13-2';
const stringLength = '6.1.13-3';
const nameLength = '6.1.13-4';
const minReal = '6.1.13-5';
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');
// Reals in PDF syntax have a decimal point and no exponent notation.
const realMax = `3403${'0'.repeat(35)}.0`;
const realMin = `.${'0'.repeat(37)}1175`;
const realBelowMin = `.${'0'.repeat(37)}1174`;
const literal = (copies, lineEnd = '\n') => `(${'a'.repeat(copies)}\\101(x)${lineEnd}\\\r\nb)`;
const hexString = count => `<${'61'.repeat(count - 1)}\n\t 62>`;
const escapedName = count => `/${'A'.repeat(count - 2)}#C3#A9`;

function revisePage(base, extra, content) {
    const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >>'
        + ` ${extra} ${content ? '/Contents 8 0 R' : ''} >>`;
    const revision = new Map([[3, page]]);
    if (content) {
        const encoded = deflateSync(Buffer.from(content, 'latin1'));
        revision.set(8, `<< /Length ${encoded.length} /Filter /FlateDecode >>\nstream\n`
            + encoded.toString('latin1') + '\nendstream');
    }
    return appendPdfRevision(base, revision);
}

const testCase = (name, bytes, expect) => ({ name, file: name, bytes, profile: '3u', expect });

export function makePdfaScalarLimitReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const cases = [
        ['scalar-integer-inclusive-limits.pdf', '/Probe [2147483647 -2147483648 +0002147483647]', { [integer]: 'pass' }],
        ['scalar-positive-integer-overflow.pdf', '/Probe +2147483648', { [integer]: 'fail' }],
        ['scalar-negative-integer-overflow.pdf', '/Probe -2147483649', { [integer]: 'fail' }],
        ['scalar-integer-sized-real.pdf', '/Probe 2147483648.', { [integer]: 'pass', [maxReal]: 'pass' }],
        ['scalar-real-inclusive-max.pdf', `/Probe [${realMax} -${realMax}]`, { [maxReal]: 'pass' }],
        ['scalar-real-overflow.pdf', `/Probe -3404${'0'.repeat(35)}.0`, { [maxReal]: 'fail' }],
        ['scalar-real-inclusive-min-and-zero.pdf', `/Probe [${realMin} -${realMin} -0. +.0000]`, { [minReal]: 'pass' }],
        ['scalar-real-near-zero.pdf', `/Probe -${realBelowMin}`, { [minReal]: 'fail' }],
        ['scalar-literal-decoded-limit.pdf', `/Probe ${literal(32761)}`, { [stringLength]: 'pass' }],
        ['scalar-literal-decoded-overflow.pdf', `/Probe ${literal(32762)}`, { [stringLength]: 'fail' }],
        ['scalar-hex-decoded-limit.pdf', `/Probe ${hexString(32767)}`, { [stringLength]: 'pass' }],
        ['scalar-hex-decoded-overflow.pdf', `/Probe ${hexString(32768)}`, { [stringLength]: 'fail' }],
        ['scalar-name-decoded-limit.pdf', `${escapedName(127)} ${escapedName(127)}`, { [nameLength]: 'pass' }],
        ['scalar-name-key-overflow.pdf', `${escapedName(128)} /Probe`, { [nameLength]: 'fail' }],
        ['scalar-name-value-overflow.pdf', `/Probe ${escapedName(128)}`, { [nameLength]: 'fail' }],
    ];
    return [
        ...cases.map(([file, entries, expect]) => testCase(file, revisePage(base, entries), expect)),
        testCase('scalar-compressed-object.pdf', withCompressedObject(base, '-2147483649', '/Probe'), { [integer]: 'fail' }),
        testCase('scalar-content-stream.pdf', revisePage(base, '', '/Span << /Probe 2147483648 >> BDC q Q EMC'),
            { [integer]: 'fail' }),
    ];
}

export function makePdfaScalarLimitCases(xml) {
    const base = makePdf(xml, { xmp });
    return [
        testCase('nonzero PDF real stays below the minimum when IEEE 754 rounds it to zero',
            revisePage(base, `/Probe .${'0'.repeat(400)}1`), { [minReal]: 'fail' }),
        testCase('PDF real greater than the maximum even when IEEE 754 rounds it to the boundary',
            revisePage(base, `/Probe ${realMax}1`), { [maxReal]: 'fail' }),
        testCase('an unescaped CRLF in a PDF literal string decodes to a single byte',
            revisePage(base, `/Probe ${literal(32761, '\r\n')}`), { [stringLength]: 'pass' }),
        testCase('values in comments and within a literal do not become separate PDF values',
            revisePage(base, `/Probe (2147483648 ${escapedName(128)}) % -2147483649 ${escapedName(128)}\n`),
            { [integer]: 'pass', [nameLength]: 'pass' }),
    ];
}
