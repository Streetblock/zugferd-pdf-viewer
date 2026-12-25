import { appendPdfRevision, makePdf } from './pdf-fixtures.mjs';

const gray = '[/CalGray << /WhitePoint [0.95047 1 1.08883] >>]';
const defaults = '/ColorSpace << /DefaultGray ' + gray + ' >>';
const image = '/Type /XObject /Subtype /Image /Width 1 /Height 1';
const form = '/Type /XObject /Subtype /Form /BBox [0 0 1 1]';
const stream = (dict, data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
const picture = (extra = '', bits = 8) =>
    stream(`${image} /ColorSpace ${gray} /BitsPerComponent ${bits} ${extra}`, bits === 16 ? 'aa' : 'a');
const stencil = (extra = '') => stream(image + ' /ImageMask true ' + extra, 'a');
const drawing = (extra = '') => stream(form + ' /Resources << >> ' + extra, 'q Q');
const inline = (extra, bits = 8) => `BI /W 1 /H 1 /CS /G /BPC ${bits} ${extra} /F /AHx ID 61> EI`;

export function makePdfaXObjectCases(xml) {
    const base = makePdf(xml);
    const cases = [];
    function add(name, object, expect, { content = '/X Do', second, page = '', resources } = {}) {
        const entries = new Map([
            [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 8 0 R ${page}
                /Resources << ${defaults} ${resources ?? (object ? '/XObject << /X 9 0 R >>' : '')} >> >>`],
            [8, stream('', content)],
        ]);
        if (object) entries.set(9, object);
        if (second) entries.set(10, second);
        cases.push({ name, bytes: appendPdfRevision(base, entries), expect });
    }
    const clean = { '6.2.8-1': 'pass', '6.2.8-2': 'pass', '6.2.8-3': 'pass', '6.2.8-4': 'pass' };
    const interpolation = { '6.2.8-3': 'fail' };
    const badForm = { '6.2.9-1': 'fail' };
    const ps = stream('/Type /XObject /Subtype /PS', ' ');
    for (const bits of [1, 2, 4, 8, 16]) {
        add(`image-${bits}-bits`, picture('/Interpolate false', bits), { ...clean, '6.2.9-3': 'pass' });
    }
    add('image-alternates', picture('/Alternates []'), { '6.2.8-1': 'fail' });
    add('image-opi', picture('/OPI << >>'), { '6.2.8-2': 'fail' });
    add('image-interpolate', picture('/Interpolate true'), interpolation);
    add('image-indirect-interpolate', picture('/Interpolate 10 0 R'), interpolation, { second: 'true' });
    add('image-rendering-intent', picture('/Intent /AbsoluteColorimetric'), { '6.2.6-1': 'pass' });
    add('image-unknown-rendering-intent', picture('/Intent /Invalid'), { '6.2.6-1': 'fail' });
    add('image-bits-12', picture('', 12), { '6.2.8-4': 'fail' });
    add('mask-implicit-depth', stencil(), { '6.2.8-5': 'pass' });
    add('mask-explicit-depth', stencil('/BitsPerComponent 1'), { '6.2.8-5': 'pass' });
    // ISO 32000-1, Table 89 and §8.9.6.2 require one bit for painted stencils
    // too. veraPDF 1.30.2 only reports 6.2.8-5 on the explicit /Mask below,
    // accepting the 8-bit direct and inline stencils in this corpus.
    add('mask-depth-8', stencil('/BitsPerComponent 8'), { '6.2.8-5': 'fail' });
    add('image-explicit-mask', picture('/Mask 10 0 R'), { '6.2.8-5': 'fail' }, { second: stencil('/BitsPerComponent 2') });
    add('image-soft-mask', picture('/SMask 10 0 R'), interpolation, {
        page: '/Group << /S /Transparency /CS /DeviceGray >>',
        second: stream(image + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Interpolate true', 'a'),
    });
    add('form-valid', drawing(), { '6.2.9-1': 'pass', '6.2.9-2': 'pass', '6.2.9-3': 'pass' });
    add('form-opi', drawing('/OPI << >>'), badForm);
    add('form-ps-key', drawing('/PS (test)'), badForm);
    add('form-ps-subtype', drawing('/Subtype2 /PS'), badForm);
    add('form-reference', drawing('/Ref << /F (remote.pdf) /Page 0 >>'), { '6.2.9-2': 'fail' });
    add('postscript-object', ps, { '6.2.9-3': 'fail' });
    add('image-unused', picture('/Interpolate true'), { '6.2.8-3': 'not-applicable' }, { content: 'q Q' });
    add('postscript-unused', ps, { '6.2.9-3': 'not-applicable' }, { content: 'q Q' });
    add('form-unused', drawing('/OPI << >>'), { '6.2.9-1': 'not-applicable' }, { content: 'q Q' });
    const nested = stream(form + ' /Resources << /XObject << /Im 10 0 R >> >>', '/Im Do');
    add('image-in-form', nested, interpolation, { second: picture('/Interpolate true') });
    add('image-in-unused-form', nested, { '6.2.8-3': 'not-applicable' }, {
        second: picture('/Interpolate true'), content: 'q Q',
    });
    add('appearance-form', drawing('/OPI << >>'), badForm, {
        content: 'q Q', resources: '', page: '/Annots [10 0 R]',
        second: '<< /Type /Annot /Subtype /Stamp /Rect [1 1 11 11] /F 4 /AP << /N 9 0 R >> >>',
    });
    add('inline-image-valid', null, { '6.2.8-3': 'pass', '6.2.8-4': 'pass' }, { content: inline('/I false') });
    add('inline-image-interpolate', null, interpolation, { content: inline('/I true') });
    add('inline-image-long-key', null, interpolation, { content: inline('/Interpolate true') });
    add('inline-image-intent', null, { '6.2.6-1': 'fail' }, { content: inline('/Intent /Unsupported') });
    add('inline-mask-bits', null, { '6.2.8-5': 'fail' }, { content: 'BI /W 1 /H 1 /IM true /BPC 8 /F /AHx ID 61> EI' });
    add('inline-image-bits', null, { '6.2.8-4': 'fail' }, { content: inline('', 3) });
    add('image-after-inline', picture('/Interpolate true'), interpolation, { content: inline('/I false') + ' /X Do' });
    add('inline-ambiguous', null, { '6.2.8-3': 'unknown' }, { content: inline('/I false /Interpolate true') });
    add('inline-in-unused-form', stream(form + ' /Resources << >>', inline('/I true')), {
        '6.2.8-3': 'not-applicable',
    }, { content: 'q Q' });
    add('image-in-form-after-inline', nested, interpolation, {
        second: picture('/Interpolate true'), content: inline('/I false') + ' /X Do',
    });
    add('image-unresolved', picture('/Interpolate 44 0 R'), { '6.2.8-3': 'unknown' });
    return cases;
}
