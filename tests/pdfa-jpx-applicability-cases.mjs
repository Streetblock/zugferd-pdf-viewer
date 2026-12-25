import { appendPdfRevision, makePdf } from './pdf-fixtures.mjs';
import { jpxAlphaSampleBytes } from './pdfa-jpx-alpha-cases.mjs';

const ids = [1, 2, 3, 4, 5].map(n => '6.2.8.3-' + n);
const values = value => Object.fromEntries(ids.map(id => [id, value]));
const rgb = '[/CalRGB << /WhitePoint [0.95047 1 1.08883] >>]';
const image = '/Type /XObject /Subtype /Image /Width 1 /Height 1 /BitsPerComponent 8';
const stream = (dict, data) => `<< ${dict} /Length ${data.length} >>\nstream\n${data}\nendstream`;
const jp2 = jpxAlphaSampleBytes('rgb');
const picture = (filter = '/JPXDecode', data = jp2.toString('latin1')) =>
    stream(`${image} /ColorSpace ${rgb} /Filter ${filter}`, data);
const form = stream('/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /Im 10 0 R >> >>', '/Im Do');

export function makePdfaJpxApplicabilityCases(xml) {
    const base = makePdf(xml);
    const cases = [];
    function add(label, state, { object = picture(), second, third, content = '/X Do',
        page = '', resources, expect = {}, count = state === 'applicable' ? 1 : 0,
        status = state === 'applicable' ? 'pass' : state } = {}) {
        const entries = new Map([
            [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 8 0 R ${page}
                /Resources << ${resources ?? (object ? '/XObject << /X 9 0 R >>' : '')} >> >>`],
            [8, stream('', content)],
        ]);
        if (object) entries.set(9, object);
        if (second) entries.set(10, second);
        if (third) entries.set(11, third);
        cases.push({ name: 'jpx-applicability-' + label + '.pdf', bytes: appendPdfRevision(base, entries),
            profile: '3b', comparisonProfile: '3b', applicability: values(state), referenceCounts: values(count),
            expect: { ...values(status), ...expect } });
    }
    add('direct', 'applicable');
    add('indirect', 'applicable', { object: picture('10 0 R'), second: '/JPXDecode' });
    add('array', 'applicable', { object: picture('[/ASCIIHexDecode /JPXDecode]', jp2.toString('hex') + '>') });
    add('array-indirect', 'applicable', { object: picture('[10 0 R]'), second: '/JPXDecode' });
    add('form', 'applicable', { object: form, second: picture() });
    add('pattern', 'applicable', { content: '/Pattern cs /P scn 0 0 1 1 re f', resources: '/Pattern << /P 9 0 R >>',
        object: stream('/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1 /BBox [0 0 1 1] /XStep 1 /YStep 1 ' +
            '/Resources << /XObject << /Im 10 0 R >> >>', '/Im Do'), second: picture() });
    add('unused-form', 'not-applicable', { object: form, second: picture(), content: 'q Q' });
    add('unused-image', 'not-applicable', { content: 'q Q' });
    add('appearance', 'applicable', { content: 'q Q', resources: '', object: form, second: picture(),
        page: '/Annots [11 0 R]', third: '<< /Type /Annot /Subtype /Stamp /Rect [1 1 11 11] /F 4 /AP << /N 9 0 R >> >>' });
    add('soft-mask', 'applicable', { object: stream(image + ' /ColorSpace ' + rgb + ' /SMask 10 0 R', 'abc'),
        second: stream(image + ' /ColorSpace /DeviceGray /Filter /JPXDecode', jpxAlphaSampleBytes('la').toString('latin1')),
        page: '/Group << /S /Transparency /CS ' + rgb + ' >>' });
    // veraPDF 1.30.2 visits neither of these as JPEG2000. A prohibited inline
    // filter still declares the encoding (6.1.10-1), and the thumbnail is an
    // explicit page reference. Only the thumbnail provides a reliable stream.
    add('inline', 'applicable', { object: null, count: 0, status: 'unknown', resources: '/ColorSpace << /DefaultRGB ' + rgb + ' >>',
        content: 'BI /W 1 /H 1 /CS /RGB /BPC 8 /F [/AHx /JPXDecode] ID ' + jp2.toString('hex') + '> EI',
        expect: { '6.1.10-1': 'fail' } });
    add('thumbnail', 'applicable', { content: 'q Q', resources: '', page: '/Thumb 9 0 R', count: 0 });
    add('plain', 'not-applicable', { object: stream(image + ' /ColorSpace ' + rgb, 'abc') });
    add('comment', 'not-applicable', { object: null, content: '% /Filter /JPXDecode\nq Q' });
    add('unknown-filter', 'unknown', { object: picture('99 0 R') });
    add('ambiguous-alias', 'unknown', { object: picture('/JPX'), expect: { '6.1.7.2-1': 'fail' } });
    add('missing-resource', 'unknown', { object: null, expect: { '6.2.2-2': 'fail' } });
    add('incomplete-content', 'unknown', { content: 'q Q /X' });
    add('present-despite-gap', 'applicable', { content: '/X Do /Bad', status: 'unknown' });
    return cases;
}
