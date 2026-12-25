import { appendPdfRevision, makePdf } from './pdf-fixtures.mjs';
import { jpxAlphaSampleBytes } from './pdfa-jpx-alpha-cases.mjs';

const ids = [1, 2, 3, 4, 5].map(n => '6.2.8.3-' + n);
// One result per rule, in numerical order. Keep the two sets of expectations
// independent whenever a deliberate difference from veraPDF 1.30.2 exists.
const status = { p: 'pass', f: 'fail', u: 'unknown', n: 'not-applicable' };
const values = pattern => Object.fromEntries(ids.map((id, i) => [id, status[pattern[i]]]));
const rgb = '[/CalRGB << /WhitePoint [0.95047 1 1.08883] >>]';
const stream = (dict, data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data.toString('latin1')}\nendstream`;
const picture = (data, space = '') => stream('/Type /XObject /Subtype /Image /Width 1 /Height 1 /Filter /JPXDecode '
    + (space ? '/ColorSpace ' + space : ''), data);

function box(type, data) {
    const header = Buffer.alloc(8);
    header.writeUInt32BE(8 + data.length);
    header.write(type, 4, 'ascii');
    return Buffer.concat([header, data]);
}

const color = (approx = 0, method = 1, code = 16) => box('colr', Buffer.of(method, 0, approx, 0, 0, 0, code));

// Rebuild the JP2 header and matching SIZ descriptors of the 1×1 RGB
// sample. These isolate header rules, not pixel decoding or image quality.
function jp2({ components = 3, precision = 7, bpcc = null, colors = [color()] } = {}) {
    const source = jpxAlphaSampleBytes('rgb');
    const info = source.subarray(source.indexOf('ihdr') + 4, source.indexOf('colr') - 4);
    info.writeUInt16BE(components, 8);
    info[10] = bpcc ? 255 : precision;
    const boxes = [box('ihdr', info)];
    if (bpcc) boxes.push(box('bpcc', Buffer.from(bpcc)));
    const data = source.subarray(source.indexOf('jp2c') + 4);
    const rest = data.subarray(4 + data.readUInt16BE(4));
    data.writeUInt16BE(38 + 3 * components, 4);
    data.writeUInt16BE(components, 40);
    const descriptors = Array.from({ length: components }, (_, i) => Buffer.of(bpcc?.[i] ?? precision, 1, 1));
    return Buffer.concat([source.subarray(0, source.indexOf('jp2h') - 4),
        box('jp2h', Buffer.concat([...boxes, ...colors])), box('jp2c', Buffer.concat([data.subarray(0, 42), ...descriptors, rest]))]);
}

// A synthetic ICC header is enough to identify an ICC method. The method
// check is independent from validating the complete profile.
function icc(method) {
    const header = Buffer.alloc(132);
    header.writeUInt32BE(header.length);
    header.write('mntrRGB XYZ ', 12);
    header.write('acsp', 36);
    return box('colr', Buffer.concat([Buffer.of(method, 0, 0), header]));
}

export function makePdfaJpxRulesCases(xml) {
    const base = makePdf(xml);
    const cases = [];
    function add(label, first, expected, reference = expected, { other, ops, form = false } = {}) {
        const entries = new Map([
            [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 8 0 R
                /Resources << /XObject << /A 9 0 R ${other ? '/B 10 0 R' : ''} >> >> >>`],
            [8, stream('', ops ?? (other ? '/A Do /B Do' : '/A Do'))],
            [9, first],
        ]);
        if (other) entries.set(10, other);
        if (form) {
            entries.set(9, stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /I 11 0 R >> >>', '/I Do'));
            entries.set(11, first);
        }
        cases.push({ name: 'jpx-rules-' + label + '.pdf', bytes: appendPdfRevision(base, entries),
            profile: '3b', comparisonProfile: '3b', expect: values(expected), reference: values(reference) });
    }
    const ok = picture(jp2());
    const cie = jp2({ colors: [color(0, 1, 19)] });
    const unsupported = jp2({ colors: [color(0, 4)] });
    const ambiguous = jp2({ colors: [color(), color()] });
    const deep = jp2({ precision: 38 });
    const truncated = picture(jp2().subarray(0, 19));
    add('rgb', ok, 'ppppp');
    add('gray', picture(jp2({ components: 1, colors: [color(0, 1, 17)] })), 'ppppp');
    // cdef declares a single colour channel and one opacity channel.
    // The reference counts both components as colours.
    add('gray-alpha', picture(jpxAlphaSampleBytes('la')), 'ppppp', 'fpppp');
    add('rgba', picture(jpxAlphaSampleBytes('rgba')), 'ppppp');
    add('two', picture(jp2({ components: 2 })), 'fpppp');
    add('five', picture(jp2({ components: 5 }), rgb), 'fpppp');
    add('four', picture(jp2({ components: 4, colors: [color(0, 1, 12)] })), 'ppppp');
    // Unknown selection cannot prove either the method or the enumeration.
    add('no-colr', picture(jp2({ colors: [] })), 'pfuup', 'pffpp');
    add('multiple-no-approx', picture(ambiguous), 'pfuup', 'pffpp');
    add('multiple-two-approx', picture(jp2({ colors: [color(1), color(1)] })), 'pfuup', 'pfppp');
    add('approx-first', picture(jp2({ colors: [color(1), color(0, 1, 19)] })), 'ppppp');
    add('approx-last', picture(jp2({ colors: [color(0, 1, 19), color(1)] })), 'ppppp');
    add('approx-ciejab', picture(jp2({ colors: [color(), color(1, 1, 19)] })), 'pppfp');
    add('approx-method', picture(jp2({ colors: [color(), color(1, 4)] })), 'ppfpp');
    add('method-zero', picture(jp2({ colors: [color(0, 0)] })), 'ppfpp');
    add('method-two', picture(jp2({ colors: [icc(2)] })), 'ppppp');
    add('method-three', picture(jp2({ colors: [icc(3)] })), 'ppppp');
    add('method-four', picture(unsupported), 'ppfpp');
    add('ciejab', picture(cie), 'pppfp');
    add('pdf-space-approx', picture(ambiguous, rgb), 'ppppp');
    add('pdf-space-method', picture(unsupported, rgb), 'ppppp');
    add('pdf-space-ciejab', picture(cie, rgb), 'ppppp');
    // A broken PDF reference cannot establish the override or its absence.
    add('broken-space', picture(cie, '99 0 R'), 'pppup', 'ppppp');
    add('malformed-space', picture(cie, '[/CalRGB 42]'), 'pppup', 'ppppp');
    add('depth-1', picture(jp2({ precision: 0 })), 'ppppp');
    add('depth-38', picture(jp2({ precision: 37 })), 'ppppp');
    add('depth-39', picture(deep, rgb), 'ppppf');
    // The high bit denotes signed samples, the remaining seven encode depth minus one.
    add('signed-depth-8', picture(jp2({ precision: 135 })), 'ppppp', 'ppppf');
    add('bpcc-same', picture(jp2({ bpcc: [7, 7, 7] })), 'ppppf');
    add('bpcc-different', picture(jp2({ bpcc: [7, 8, 7] })), 'ppppf');
    // The reference checks the wrapper. The codestream can independently
    // prove mixed colour precisions or contradict the declared bit depth.
    const mixed = jp2();
    const start = mixed.indexOf('jp2c') + 4 + 42;
    mixed[start] = 8;
    add('mixed-siz', picture(mixed), 'ppppf', 'ppppp');
    mixed[start + 3] = mixed[start + 6] = 8;
    add('inconsistent-siz', picture(mixed), 'ppppu', 'ppppp');
    const opacity = jpxAlphaSampleBytes('rgba');
    opacity[opacity.indexOf('jp2c') + 4 + 42 + 9] = 8;
    add('opacity-siz', picture(opacity), 'ppppu', 'ppppp');
    // Missing bytes cannot prove that the absent header fields were zero.
    add('truncated', truncated, 'uuuuu', 'fffpf');
    add('form', picture(cie), 'pppfp', 'pppfp', { form: true });
    add('unused-form', picture(cie), 'nnnnn', 'nnnnn', { form: true, ops: 'q Q' });
    add('unused-image', ok, 'ppppp', 'ppppp', { other: picture(cie), ops: '/A Do' });
    add('bad-first', picture(cie), 'pppff', 'pppff', { other: picture(deep) });
    add('bad-last', picture(deep), 'pppff', 'pppff', { other: picture(cie) });
    add('unknown-first', truncated, 'uuufu', 'fffff', { other: picture(cie) });
    add('unknown-last', picture(cie), 'uuufu', 'fffff', { other: truncated });
    add('unknown-after-valid', ok, 'uuuuu', 'fffpf', { other: truncated });
    return cases;
}
