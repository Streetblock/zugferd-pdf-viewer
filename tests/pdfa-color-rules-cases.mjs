import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makePdf } from './pdf-fixtures.mjs';

// Each pattern specifies DeviceN width, ICC-CMYK overprinting, spot
// definitions and Separation consistency, in that order.
export const colorRuleIds = ['6.1.13-9', '6.2.4.2-2', '6.2.4.4-1', '6.2.4.4-2'];
const status = { p: 'pass', f: 'fail', u: 'unknown', n: 'not-applicable' };
const values = pattern => Object.fromEntries(colorRuleIds.map((id, i) => [id, status[pattern[i]]]));
const stream = (data, dict = '') => `<< ${dict} /Length ${data.length} >>\nstream\n${data.toString('latin1')}\nendstream`;

// A synthetic CMYK header and bounded tag table suffice to identify
// the colour space. The profile is never used for rendering.
function profile() {
    const bytes = Buffer.alloc(152);
    bytes.writeUInt32BE(bytes.length);
    bytes[8] = 2;
    bytes.write('prtrCMYK', 12);
    bytes.write('acsp', 36);
    bytes.writeUInt32BE(1, 128);
    bytes.write('desc', 132);
    bytes.writeUInt32BE(144, 136);
    bytes.writeUInt32BE(8, 140);
    return stream(bytes, '/N 4');
}

export function makePdfaColorRulesCases(xml) {
    const base = makePdf(xml);
    const cases = [];
    function add(label, { colors, ops, resources = '', objects = [] }, expect, reference = expect) {
        const entries = new Map([
            [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 8 0 R
                /Resources << /ColorSpace << ${colors} >> ${resources} >> >>`],
            [8, stream(ops)], ...objects,
        ]);
        cases.push({ name: 'color-rules-' + label + '.pdf', bytes: appendPdfRevision(base, entries),
            profile: '3b', comparisonProfile: '3b', expect: values(expect), reference: values(reference) });
    }

    const icc = '[/ICCBased 10 0 R]';
    const states = '/ExtGState << /Both << /OP true /OPM 1 >> /Fill << /op true /OPM 1 >> '
        + '/Stroke << /OP true /op false /OPM 1 >> /Off << /OP false >> /Zero << /OPM 0 >> '
        + '/One << /OPM 1 >> /NoFill << /op false >> /Enable << /OP true >> '
        + '/Bad << /OPM /Invalid /op true >> /BadFlag << /OPM 1 /op /Invalid >> >>';
    const fill = '0 0 1 1 re f', stroke = '0 0 1 1 re S';
    function overprint(label, ops, expected, ref = expected, { colors = '/C ' + icc, resources = '', objects = [] } = {}) {
        add('op-' + label, { colors, ops, resources: states + ' ' + resources, objects: [[10, profile()], ...objects] },
            'n' + expected + 'nn', 'n' + ref + 'nn');
    }
    overprint('default', '/C cs ' + fill, 'p');
    overprint('unknown-mode', '/Bad gs /C cs ' + fill, 'u', 'p');
    overprint('unknown-flag', '/BadFlag gs /C cs ' + fill, 'u', 'p');
    overprint('unsafe-then-unresolved', '/Both gs /C cs ' + fill + ' /Bad gs ' + fill, 'f');
    overprint('mode-only', '/One gs /C cs ' + fill, 'p');
    overprint('enabled-only', '/Enable gs /C cs ' + fill, 'p');
    overprint('fill', '/Fill gs /C cs ' + fill, 'f');
    overprint('stroke', '/Stroke gs /C CS ' + stroke, 'f');
    overprint('fill-independent', '/Stroke gs /C cs ' + fill, 'p');
    overprint('stroke-independent', '/Fill gs /C CS ' + stroke, 'p');
    overprint('fill-inherits-OP', '/Both gs /C cs ' + fill, 'f');
    overprint('set-before-paint', '/C cs /Both gs ' + fill, 'f');
    overprint('selected-only', '/Both gs /C cs', 'p');
    overprint('mode-reset', '/Both gs /C cs /Zero gs ' + fill, 'p');
    overprint('flag-reset', '/Both gs /C cs /Off gs ' + fill, 'p');
    overprint('fill-reset', '/Both gs /NoFill gs /C cs ' + fill, 'p');
    overprint('stroke-retained', '/Both gs /NoFill gs /C CS ' + stroke, 'f');
    overprint('restore-safe', '/C cs q /Both gs Q ' + fill, 'p');
    overprint('restore-enabled', '/Both gs q /Off gs Q /C cs ' + fill, 'f');
    overprint('replaced', '/C cs /Both gs 0 g ' + fill, 'p');
    overprint('default-cmyk', '/Both gs 1 0 0 0 k ' + fill, 'f', 'f', { colors: '/DefaultCMYK ' + icc });
    overprint('device-cmyk', '/Both gs 1 0 0 0 k ' + fill, 'n');
    const font = '/Font << /F << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>';
    for (const [mode, expected] of [[0, 'f'], [1, 'p'], [2, 'f'], [3, 'p']]) {
        overprint('text-' + mode, '/Fill gs /C cs BT /F 10 Tf ' + mode + ' Tr (X) Tj ET', expected, expected,
            { resources: font });
    }
    const form = { resources: '/XObject << /F 11 0 R >>', objects: [[11,
        stream('/C cs ' + fill, '/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /ColorSpace << /C ' + icc + ' >> >>')]] };
    overprint('form', '/Fill gs /F Do', 'f', 'f', form);
    // The second invocation inherits a different graphics state. The reference
    // reports a single successful check, even for this second invocation.
    overprint('form-reused', '/F Do /Fill gs /F Do', 'f', 'p', form);
    const image = { resources: '/XObject << /I 11 0 R >>', objects: [[11, stream(Buffer.alloc(4),
        '/Type /XObject /Subtype /Image /ColorSpace ' + icc + ' /Width 1 /Height 1 /BitsPerComponent 8')]] };
    // Sampled or computed colours are independent of the current paint
    // colour (ISO 32000-1, 8.6.7). A stencil uses the current fill.
    overprint('image', '/Fill gs /I Do', 'p', 'p', image);
    overprint('image-no-fill', '/Stroke gs /I Do', 'p', 'p', image);
    const stencil = { resources: '/XObject << /I 11 0 R >>', objects: [[11, stream(Buffer.alloc(1),
        '/Type /XObject /Subtype /Image /ImageMask true /Width 1 /Height 1 /BitsPerComponent 1')]] };
    overprint('stencil', '/Fill gs /C cs /I Do', 'f', 'p', stencil);
    overprint('stencil-no-fill', '/Stroke gs /C cs /I Do', 'p', 'p', stencil);
    overprint('indexed', '/Fill gs /C cs ' + fill, 'p', 'p', { colors: '/C [/Indexed ' + icc + ' 0 <00000000>]' });
    overprint('shading', '/Fill gs /S sh', 'p', 'p', {
        resources: '/Shading << /S << /ShadingType 2 /ColorSpace ' + icc + ' /Coords [0 0 1 1] '
            + '/Function << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [1 1 1 1] /N 1 >> >> >>',
    });
    overprint('combined-stroke', '/Stroke gs /C CS 0 0 1 1 re B', 'f');
    overprint('combined-fill', '/Fill gs /C cs 0 0 1 1 re B', 'f');
    overprint('fill-after-form', '/C cs /F Do /Fill gs ' + fill, 'f', 'f', {
        resources: '/XObject << /F 11 0 R >>', objects: [[11,
            stream('0 g', '/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << >>')]],
    });

    const tint = '<< /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >>';
    const changed = tint.replace('/N 1', '/N 2');
    const ink = (name = 'Ink', fn = tint, alternate = '/DeviceGray') => `[/Separation /${name} ${alternate} ${fn}]`;
    const device = (names, attributes = '', fn = tint) =>
        `[/DeviceN [${names}] /DeviceGray ${fn} ${attributes ? '<< ' + attributes + ' >>' : ''}]`;
    const defs = '/Colorants << /Ink ' + ink() + ' >>';
    const process = '/Process << /ColorSpace /DeviceCMYK /Components [/Cyan /Magenta /Yellow /Black] >>';
    function multi(label, space, expect, reference = expect, objects = []) {
        add('devicen-' + label, { colors: '/C ' + space, ops: '/C cs', objects }, expect, reference);
    }
    multi('unresolved-names', device('/Ink', defs).replace('[/Ink]', '99 0 R'), 'unup', 'pnpp');
    multi('unresolved-name', device('99 0 R', defs), 'pnup', 'pnfp');
    multi('spot', device('/Ink', defs), 'pnpp');
    multi('missing', device('/Ink'), 'pnfn');
    multi('empty', device('/Ink', '/Colorants << >>'), 'pnfn');
    multi('wrong-entry', device('/Ink', '/Colorants << /Other ' + ink('Other') + ' >>'), 'pnfp');
    // The correct dictionary key alone does not define the requested ink.
    multi('wrong-name', device('/Ink', '/Colorants << /Ink ' + ink('Other') + ' >>'), 'pnfp', 'pnpp');
    multi('indirect', device('/Ink', '/Colorants 9 0 R'), 'pnpp', 'pnpp',
        [[9, '<< /Ink 10 0 R >>'], [10, ink()]]);
    multi('unclassified', device('/All'), 'pnun', 'pnfn');
    multi('none', device('/None'), 'pnpn');
    multi('cyan', device('/Cyan'), 'pnpn');
    multi('case-sensitive', device('/cyan'), 'pnfn');
    multi('process', device('/Cyan', '/Subtype /NChannel ' + process), 'pnpn');
    multi('custom-process', device('/Ink', '/Subtype /NChannel /Process << /ColorSpace /DeviceGray /Components [/Ink] >>'), 'pnpn');
    multi('nchannel', device('/Ink', '/Subtype /NChannel ' + defs), 'pnpp');
    multi('nchannel-missing', device('/Ink', '/Subtype /NChannel ' + process), 'pnfn');
    const type4 = (count, body) => stream('{ ' + body + ' }',
        '/FunctionType 4 /Domain [' + '0 1 '.repeat(count) + '] /Range [0 1]');
    multi('cmyk', device('/Cyan /Magenta /Yellow /Black', '', '9 0 R'), 'pnpn', 'pnpn',
        [[9, type4(4, 'pop pop pop')]]);
    multi('none-limit', device('/None '.repeat(33), '', '9 0 R'), 'fnpn', 'fnpn',
        [[9, type4(33, 'pop '.repeat(32))]]);
    multi('mixed', device('/Cyan /Ink', '/Subtype /NChannel ' + process + ' ' + defs, '9 0 R'),
        'pnpp', 'pnpp', [[9, type4(2, 'pop')]]);
    multi('missing-second', device('/Ink /Other', defs, '9 0 R'), 'pnfp', 'pnfp', [[9, type4(2, 'pop')]]);
    for (const count of [32, 33]) {
        const names = Array.from({ length: count }, (_, i) => 'Ink' + i);
        const attributes = '/Colorants << ' + names.map(name => '/' + name + ' ' + ink(name)).join(' ') + ' >>';
        const expected = count === 32 ? 'pnpp' : 'fnpp';
        multi('limit-' + count, device('/' + names.join(' /'), attributes, '9 0 R'), expected, expected,
            [[9, type4(count, 'pop '.repeat(count - 1))]]);
    }

    function pair(label, first, second, expected, ref = expected, objects = []) {
        add('separation-' + label, { colors: '/A ' + first + ' /B ' + second, ops: '/A cs /B CS', objects },
            'nnn' + expected, 'nnn' + ref);
    }
    pair('unresolved-tint', ink(), ink('Ink', '99 0 R'), 'u', 'f');
    pair('identical', ink(), ink(), 'p');
    pair('different-names', ink(), ink('Other', changed), 'p');
    pair('different-tint', ink(), ink('Ink', changed), 'f');
    pair('same-result', ink(), ink('Ink', tint.replace(' /C0 [0]', '')), 'f');
    pair('different-space', ink(), ink('Ink', tint, '[/CalGray << /WhitePoint [0.95 1 1.09] >>]'), 'f');
    pair('dictionary-order', ink(), ink('Ink', '<< /N 1 /C1 [1] /C0 [0] /FunctionType 2 /Domain [0 1] >>'), 'p');
    pair('same-reference', '9 0 R', '9 0 R', 'p', 'p', [[9, ink()]]);
    // The rule explicitly ignores indirection and compression. These
    // examples still trigger a finding in veraPDF 1.30.2.
    pair('indirect-tint', ink(), ink('Ink', '9 0 R'), 'p', 'f', [[9, tint]]);
    pair('nested-reference', ink(), ink('Ink', tint.replace('/C0 [0]', '/C0 9 0 R')), 'p', 'f', [[9, '[0]']]);
    // The comparison concerns PDF objects after decoding. Equivalent
    // mathematical functions can still have different program bytes.
    const fn = '/FunctionType 4 /Domain [0 1] /Range [0 1]';
    const raw = stream('{ dup pop }', fn);
    const compressed = body => stream(deflateSync(Buffer.from(body)), fn + ' /Filter /FlateDecode');
    pair('same-stream', ink('Ink', '9 0 R'), ink('Ink', '10 0 R'), 'p', 'f',
        [[9, raw], [10, compressed('{ dup pop }')]]);
    pair('same-stream-uncompressed', ink('Ink', '9 0 R'), ink('Ink', '10 0 R'), 'p', 'p',
        [[9, raw], [10, raw]]);
    pair('different-stream', ink('Ink', '9 0 R'), ink('Ink', '10 0 R'), 'f', 'f',
        [[9, raw], [10, compressed('{ dup  pop }')]]);
    pair('stream-dictionary', ink('Ink', '9 0 R'), ink('Ink', '10 0 R'), 'f', 'f',
        [[9, raw], [10, raw.replace('/Range [0 1]', '/Range [0 2]')]]);
    add('separation-colorants', { colors: '/A ' + device('/Ink', defs) + ' /B ' + ink('Ink', changed),
        ops: '/A cs /B cs' }, 'pnpf');
    add('separation-unused', { colors: '/A ' + ink() + ' /B ' + ink('Ink', changed), ops: '/A cs' }, 'nnnp');
    const formColor = '/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /ColorSpace << /B ' + ink('Ink', changed) + ' >> >>';
    add('separation-form', { colors: '/A ' + ink(), ops: '/A cs /F Do', resources: '/XObject << /F 9 0 R >>',
        objects: [[9, stream('/B cs', formColor)]] }, 'nnnf');
    add('separation-pages', { colors: '/A ' + ink(), ops: '/A cs', objects: [
        [2, '<< /Type /Pages /Count 2 /Kids [3 0 R 11 0 R] >>'],
        [11, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 12 0 R '
            + '/Resources << /ColorSpace << /B ' + ink('Ink', changed) + ' >> >> >>'],
        [12, stream('/B cs')],
    ] }, 'nnnf');
    return cases;
}
