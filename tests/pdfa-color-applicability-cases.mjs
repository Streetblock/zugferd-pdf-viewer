import { appendPdfRevision, makePdf } from './pdf-fixtures.mjs';
import { makePdfaFontFixture } from './pdfa-font-cases.mjs';
import { revised } from './pdfa-font-dictionary-cases.mjs';

const deviceN = '6.1.13-9', colorants = '6.2.4.4-1', separation = '6.2.4.4-2', cmyk = '6.2.4.2-2';
const ids = [deviceN, colorants, separation, cmyk];
const tint = '<< /FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 1 >>';
const ink = '[/Separation /Ink /DeviceGray ' + tint + ']';
const multi = '[/DeviceN [/Ink] /DeviceGray ' + tint;
const channel = multi + ' << /Subtype /NChannel /Colorants << /Ink ' + ink + ' >> >>]';
const icc = '[/ICCBased 10 0 R]';

function stream(data, dictionary = '') {
    return `<< ${dictionary} /Length ${data.length} >>\nstream\n${data}\nendstream`;
}

// Only the header, component count and tag extents serve as evidence here.
// This is not a colour management profile for rendering or distribution.
function profile(signature = 'CMYK', components = 4) {
    const bytes = Buffer.alloc(152);
    bytes.writeUInt32BE(bytes.length);
    bytes[8] = 2;
    bytes.write('prtr' + signature, 12);
    bytes.write('acsp', 36);
    bytes.writeUInt32BE(1, 128);
    bytes.write('desc', 132);
    bytes.writeUInt32BE(144, 136);
    bytes.writeUInt32BE(8, 140);
    return stream(bytes.toString('latin1'), '/N ' + components);
}

export function makePdfaColorApplicabilityCases(xml) {
    const cases = [];
    // The local trigger and the number of veraPDF checks are independent.
    // In particular an unreadable branch cannot prove absence here.
    function add(label, { space = '/DeviceGray', ops = '/C cs', resources = '', page = '', objects = [] },
        { n = 0, sep = 0, iccCount = 0, uncertain = [], incomplete = false, missingInk = false } = {}) {
        const entries = new Map([
            [3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources <<
                /ColorSpace << /C ${space} >> ${resources} >> /Contents 8 0 R ${page} >>`],
            [8, stream(ops)], ...objects,
        ]);
        const referenceCounts = { [deviceN]: n, [colorants]: n, [separation]: sep, [cmyk]: iccCount };
        const expect = {}, applicability = {}, reference = {};
        for (const id of ids) {
            applicability[id] = uncertain.includes(id) ? 'unknown' : referenceCounts[id] ? 'applicable' : 'not-applicable';
            reference[id] = !referenceCounts[id] ? 'not-applicable' : missingInk && id === colorants ? 'fail' : 'pass';
            expect[id] = incomplete || uncertain.includes(id) ? 'unknown' : reference[id];
        }
        cases.push({ name: 'color-applicability-' + label + '.pdf', bytes: appendPdfRevision(makePdf(xml), entries),
            profile: '3b', comparisonProfile: '3b', expect, applicability, reference, referenceCounts });
    }

    add('unused', { space: channel, ops: 'q Q' });
    add('selected', { space: ink }, { sep: 1 });
    add('stroke', { space: multi + ']', ops: '/C CS' }, { n: 1, missingInk: true });
    add('nchannel', { space: channel }, { n: 1, sep: 1 });
    add('indexed', { space: '[/Indexed ' + ink + ' 0 <FF>]' }, { sep: 1 });
    add('indirect', { space: '9 0 R', objects: [[9, ink]] }, { sep: 1 });
    add('shading', { ops: '/S sh', resources: '/Shading << /S << /ShadingType 2 /ColorSpace ' + ink
        + ' /Coords [0 0 1 1] /Function ' + tint + ' >> >>' }, { sep: 1 });

    const form = { resources: '/XObject << /F 9 0 R >>', objects: [[9,
        stream('/C cs', '/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /ColorSpace << /C ' + channel + ' >> >>')]] };
    add('unused-form', { ...form, ops: 'q Q' });
    add('form', { ...form, ops: '/F Do' }, { n: 1, sep: 1 });
    add('image', { ops: '/Im Do', resources: '/XObject << /Im 9 0 R >>', objects: [[9, stream('x',
        '/Type /XObject /Subtype /Image /ColorSpace ' + ink + ' /Width 1 /Height 1 /BitsPerComponent 8')]] }, { sep: 1 });

    const objects = [[10, profile()]];
    add('rgb', { space: icc, objects: [[10, profile('RGB ', 3)]] });
    add('unused-cmyk', { space: icc, ops: 'q Q', objects });
    add('device-cmyk', { ops: '0 1 0 0 k' });
    add('icc-cmyk', { space: icc, objects }, { iccCount: 1 });
    add('default-cmyk', { space: '/DeviceGray /DefaultCMYK ' + icc, ops: '0 1 0 0 k', objects }, { iccCount: 1 });
    add('group-cmyk', { ops: 'q Q', page: '/Group << /S /Transparency /CS ' + icc + ' >>', objects }, { iccCount: 1 });
    add('alternate-cmyk', { space: ink.replace('/DeviceGray', icc), objects }, { sep: 1, iccCount: 1 });
    // veraPDF 1.30.2 selects the CMYK object on /N 4 even if the embedded
    // profile identifies RGB. A conflicting declaration leaves the trigger open.
    add('contradictory-icc', { space: icc, objects: [[10, profile('RGB ', 4)]] }, { iccCount: 1, uncertain: [cmyk] });
    add('missing-resource', { ops: '/Missing cs' }, { uncertain: ids });
    add('incomplete-after-selection', { space: ink, ops: '/C cs /Missing cs' },
        { sep: 1, uncertain: [deviceN, colorants, cmyk], incomplete: true });
    add('incomplete-before-selection', { space: channel, ops: '/Missing cs /C cs' },
        { n: 1, sep: 1, uncertain: [cmyk], incomplete: true });
    // A Type 3 glyph may select special colours even with invisible or
    // clipping-only rendering mode. Its colour program is outside our scan.
    for (const mode of [0, 3, 7]) {
        const base = makePdfaFontFixture(xml, { font: 'type3', mode });
        const bytes = revised(base, [[9, '/Resources << >>', '/Resources << /ColorSpace << /Ink ' + ink + ' >> >>']],
            [[12, stream('600 0 d0 /Ink cs 0.1 scn 10 10 30 30 re f')]]);
        const applicability = Object.fromEntries(ids.map(id => [id, 'unknown']));
        if (mode === 3) applicability['6.1.13-10'] = 'unknown';
        const referenceCounts = Object.fromEntries(Object.keys(applicability).map(id => [id, id === separation ? 3 : 0]));
        cases.push({ name: 'color-applicability-type3-' + mode + '.pdf', bytes, profile: '3b', comparisonProfile: '3b',
            applicability, referenceCounts, expect: { ...applicability },
            reference: Object.fromEntries(ids.map(id => [id, id === separation ? 'pass' : 'not-applicable'])) });
    }
    return cases;
}
