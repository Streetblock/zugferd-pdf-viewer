import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';
import { makePdfaFontFixture } from './pdfa-font-cases.mjs';

const rule = '6.2.2-2';
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');
const gray = '[/CalGray << /WhitePoint [0.95047 1 1.08883] >>]';
const calibrated = `/ColorSpace << /DefaultGray ${gray} >>`;

function stream(text, dictionary = '') {
    const length = Buffer.byteLength(text, 'latin1');
    return `<< ${dictionary} /Length ${length} >>\nstream\n${text}\nendstream`;
}

function form(text = 'q Q', resources = '<< >>') {
    return stream(text, '/Type /XObject /Subtype /Form /BBox [0 0 10 10]'
        + (resources ? ` /Resources ${resources}` : ''));
}

function pattern(resources) {
    return stream('/Inner Do', '/Type /Pattern /PatternType 1 /PaintType 1 /TilingType 1'
        + ` /BBox [0 0 10 10] /XStep 10 /YStep 10 /Resources ${resources}`);
}

function type3(resources) {
    return '<< /Type /Font /Subtype /Type3 /Name /ResourceTest'
        + ' /FontBBox [0 0 10 10] /FontMatrix [0.001 0 0 0.001 0 0]'
        + ' /Encoding << /Type /Encoding /Differences [65 /A] >>'
        + ` /FirstChar 65 /LastChar 65 /Widths [10] /Resources ${resources} /CharProcs << /A 11 0 R >> >>`;
}

function page(base, {
    text = 'q Q',
    resources = '',
    parent = '',
    entries = '',
    objects = [],
}) {
    return appendPdfRevision(base, new Map([
        [2, `<< /Type /Pages /Count 1 /Kids [3 0 R] ${parent} >>`],
        [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 8 0 R '
            + (resources ? `/Resources ${resources} ` : '') + entries + ' >>'],
        [8, stream(text)],
        ...objects,
    ]));
}

function fixture(name, bytes, status) {
    return { name, file: name, profile: '3u', bytes, expect: { [rule]: status } };
}

export function makePdfaResourceReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const cases = [
        ['resources-page-xobject.pdf', {
            text: 'q /Fm Do Q', resources: '<< /XObject << /Fm 10 0 R >> >>', objects: [[10, form()]],
        }, 'pass'],
        ['resources-indirect-local-dictionary.pdf', {
            text: 'q /Fm Do Q', resources: '11 0 R',
            objects: [[10, form()], [11, '<< /XObject << /Fm 10 0 R >> >>']],
        }, 'pass'],
        ['resources-page-inherited-only.pdf', {
            text: 'q /Fm Do Q', parent: '/Resources << /XObject << /Fm 10 0 R >> >>', objects: [[10, form()]],
        }, 'fail'],
        ['resources-form-local.pdf', {
            text: 'q /Fm Do Q', resources: '<< /XObject << /Fm 10 0 R >> >>',
            objects: [[10, form('/Inner Do', '<< /XObject << /Inner 11 0 R >> >>')], [11, form()]],
        }, 'pass'],
        ['resources-form-inherited-only.pdf', {
            text: 'q /Fm Do Q', resources: '<< /XObject << /Fm 10 0 R /Inner 11 0 R >> >>',
            objects: [[10, form('/Inner Do', '')], [11, form()]],
        }, 'fail'],
        ['resources-form-empty-local-dictionary.pdf', {
            text: 'q /Fm Do Q', resources: '<< /XObject << /Fm 10 0 R /Inner 11 0 R >> >>',
            objects: [[10, form('/Inner Do')], [11, form()]],
        }, 'fail'],
        ['resources-page-extgstate.pdf', {
            text: 'q /GS gs Q', resources: '<< /ExtGState << /GS << /Type /ExtGState /ca 1 >> >> >>',
        }, 'pass'],
        ['resources-color-space.pdf', {
            text: 'q /Paint cs 0.6 sc 0 0 2 2 re f Q', resources: `<< /ColorSpace << /Paint ${gray} >> >>`,
        }, 'pass'],
        ['resources-inline-named-color-space.pdf', {
            text: 'q BI /W 1 /H 1 /BPC 8 /CS /Paint /F /AHx ID\n80>\nEI Q',
            resources: `<< /ColorSpace << /Paint ${gray} >> >>`,
        }, 'pass'],
        ['resources-properties.pdf', {
            text: 'q /Span /Mark BDC EMC Q', resources: '<< /Properties << /Mark << /ActualText (Hello) >> >> >>',
        }, 'pass'],
        ['resources-annotation-local.pdf', {
            entries: '/Annots [10 0 R]', objects: [
                [10, '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [10 10 20 20] /P 3 0 R /AP << /N 11 0 R >> >>'],
                [11, form('/Inner Do', '<< /XObject << /Inner 12 0 R >> >>')],
                [12, form()],
            ],
        }, 'pass'],
        ['resources-annotation-inherited-only.pdf', {
            resources: '<< /XObject << /Inner 12 0 R >> >>',
            entries: '/Annots [10 0 R]', objects: [
                [10, '<< /Type /Annot /Subtype /Stamp /F 4 /Rect [10 10 20 20] /P 3 0 R /AP << /N 11 0 R >> >>'],
                [11, form('/Inner Do', '')],
                [12, form()],
            ],
        }, 'fail'],
        ['resources-pattern-local.pdf', {
            text: 'q /Pattern cs /Tile scn 0 0 10 10 re f Q',
            resources: '<< /Pattern << /Tile 10 0 R >> >>',
            objects: [
                [10, pattern('<< /XObject << /Inner 11 0 R >> >>')],
                [11, form()],
            ],
        }, 'pass'],
        ['resources-pattern-missing-xobject.pdf', {
            text: 'q /Pattern cs /Tile scn 0 0 10 10 re f Q',
            resources: '<< /Pattern << /Tile 10 0 R >> /XObject << /Inner 11 0 R >> >>',
            objects: [
                [10, pattern('<< >>')],
                [11, form()],
            ],
        }, 'fail'],
        ['resources-type3-local.pdf', {
            text: 'q BT /F 12 Tf (A) Tj ET Q',
            resources: `<< ${calibrated} /Font << /F 10 0 R >> >>`,
            objects: [
                [10, type3(`<< ${calibrated} /XObject << /Inner 12 0 R >> >>`)],
                [11, stream('10 0 d0 /Inner Do')],
                [12, form()],
            ],
        }, 'pass'],
    ];
    return [
        ...cases.map(([file, options, status]) => fixture(file, page(base, options), status)),
        fixture('resources-font-local.pdf',
            makePdfaFontFixture(xml, { font: 'cid', conformance: 'U' }), 'pass'),
        fixture('resources-font-inherited.pdf',
            makePdfaFontFixture(xml, { font: 'cid', placement: 'inherited', conformance: 'U' }), 'fail'),
    ];
}

export function makePdfaResourceCases(xml) {
    const base = makePdf(xml, { xmp });
    const cases = [
        ['shared content is checked against each owning page resource dictionary', {
            text: 'q /Fm Do Q', resources: '<< /XObject << /Fm 10 0 R >> >>', objects: [
                [2, '<< /Type /Pages /Count 2 /Kids [3 0 R 13 0 R] /Resources << /XObject << /Fm 10 0 R >> >> >>'],
                [10, form()],
                [13, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Contents 8 0 R >>'],
            ],
        }, 'fail'],
        ['a device color must not borrow a default color space from the page tree', {
            text: 'q 0.6 g 0 0 2 2 re f Q', parent: `/Resources << ${calibrated} >>`,
        }, 'fail'],
        ['a Form may paint with a color already selected in the caller', {
            text: 'q 0.6 g /Fm Do Q', resources: `<< ${calibrated} /XObject << /Fm 10 0 R >> >>`,
            objects: [[10, form('0 0 2 2 re f', '')]],
        }, 'pass'],
        ['a Form cannot select a page-only default color space', {
            text: 'q /Fm Do Q', resources: `<< ${calibrated} /XObject << /Fm 10 0 R >> >>`,
            objects: [[10, form('0.6 g 0 0 2 2 re f', '')]],
        }, 'fail'],
        ['selecting a page-only default in a Form already needs explicit resources', {
            text: 'q /Fm Do Q', resources: `<< ${calibrated} /XObject << /Fm 10 0 R >> >>`,
            objects: [[10, form('0.6 g', '')]],
        }, 'fail'],
        ['a shown Type 3 glyph requires resources in its owning font', {
            text: 'q BT /F 12 Tf (A) Tj ET Q',
            resources: `<< ${calibrated} /Font << /F 10 0 R >> /XObject << /Inner 12 0 R >> >>`,
            objects: [
                [10, type3(`<< ${calibrated} >>`)],
                [11, stream('10 0 d0 /Inner Do')],
                [12, form()],
            ],
        }, 'fail'],
        ['path setup requires no resource dictionary', {
            text: 'q 0 0 m 5 5 l h n Q',
        }, 'not-applicable'],
        ['a predefined inline color name does not need a named definition', {
            text: 'q BI /W 1 /H 1 /BPC 8 /CS /G /F /AHx ID\n80>\nEI Q',
            resources: `<< ${calibrated} >>`,
        }, 'not-applicable'],
        ['an invoked XObject without a definition is a violation', {
            text: 'q /Missing Do Q', resources: '<< /XObject << /Fm 10 0 R >> >>', objects: [[10, form()]],
        }, 'fail'],
        ['a used ExtGState without any definition is a violation', {
            text: 'q /GS gs Q', resources: '<< >>',
        }, 'fail'],
        ['marked content using an undefined property name is a violation', {
            text: 'q /Span /Mark BDC EMC Q', resources: '<< >>',
        }, 'fail'],
        ['an inline image using an undefined color name is a violation', {
            text: 'q BI /W 1 /H 1 /BPC 8 /CS /Missing /F /AHx ID\n80>\nEI Q', resources: '<< >>',
        }, 'fail'],
        ['an unresolvable local resource dictionary leaves the requirement open', {
            text: 'q /Fm Do Q', resources: '99 0 R',
        }, 'unknown'],
        ['an unresolvable XObject definition leaves the requirement open', {
            text: 'q /Fm Do Q', resources: '<< /XObject << /Fm 99 0 R >> >>',
        }, 'unknown'],
        ['an XObject defined in a different resource category cannot be painted', {
            text: 'q /Fm Do Q', resources: '<< /Properties << /Fm << >> >> >>',
        }, 'fail'],
        ['a null XObject value is equivalent to an absent definition', {
            text: 'q /Fm Do Q', resources: '<< /XObject << /Fm null >> >>',
        }, 'fail'],
        ['an uninvoked Form need not provide resources for unused content', {
            resources: '<< /XObject << /Fm 10 0 R >> >>', objects: [[10, form('/Missing Do')]],
        }, 'not-applicable'],
        ['names inside property literals do not independently require resources', {
            text: 'q /Span << /ActualText (/Missing) >> BDC EMC Q',
        }, 'not-applicable'],
    ];
    return cases.map(([name, options, status]) => fixture(name, page(base, options), status));
}
