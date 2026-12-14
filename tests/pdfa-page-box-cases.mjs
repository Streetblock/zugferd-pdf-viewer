import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';

const rule = '6.1.13-11';
const media = '/MediaBox [0 0 100 100]';
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');

function fixture(base, name, { boxes = media, parent = '', extraObjects = [] }, status) {
    const bytes = appendPdfRevision(base, new Map([
        [2, `<< /Type /Pages /Count 1 /Kids [3 0 R] ${parent} >>`],
        [3, `<< /Type /Page /Parent 2 0 R /Resources << >> ${boxes} >>`],
        ...extraObjects,
    ]));
    return { name, file: name, profile: '3u', bytes, expect: { [rule]: status } };
}

export function makePdfaPageBoxReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const documents = [
        ['page-box-defaults.pdf', {}, 'pass'],
        ['page-box-minimum.pdf', { boxes: '/MediaBox [0 0 3 3]' }, 'pass'],
        ['page-box-maximum.pdf', { boxes: '/MediaBox [0 0 14400 14400]' }, 'pass'],
        ['page-box-width-below-minimum.pdf', { boxes: '/MediaBox [0 0 2.99 100]' }, 'fail'],
        ['page-box-height-below-minimum.pdf', { boxes: '/MediaBox [0 0 100 2.99]' }, 'fail'],
        ['page-box-width-above-maximum.pdf', { boxes: '/MediaBox [0 0 14400.01 100]' }, 'fail'],
        ['page-box-height-above-maximum.pdf', { boxes: '/MediaBox [0 0 100 14400.01]' }, 'fail'],
        ['page-box-all-five.pdf', {
            boxes: `${media} /CropBox [0 0 90 90] /BleedBox [2 2 75 75] /TrimBox [5 5 60 60] /ArtBox [8 8 50 50]`,
        }, 'pass'],
        ['page-box-crop-too-small.pdf', { boxes: `${media} /CropBox [0 0 2 100]` }, 'fail'],
        ['page-box-bleed-too-small.pdf', { boxes: `${media} /BleedBox [0 0 2 100]` }, 'fail'],
        ['page-box-trim-too-small.pdf', { boxes: `${media} /TrimBox [0 0 2 100]` }, 'fail'],
        ['page-box-art-too-small.pdf', { boxes: `${media} /ArtBox [0 0 2 100]` }, 'fail'],
        ['page-box-visible-crop-edge.pdf', { boxes: `${media} /CropBox [99 99 104 104]` }, 'pass'],
        ['page-box-oversized-bleed-outside-media.pdf', { boxes: `${media} /BleedBox [-15000 -15000 15000 15000]` }, 'fail'],
        ['page-box-inherited-media.pdf', { boxes: '', parent: '/MediaBox [0 0 2 100]' }, 'fail'],
        ['page-box-inherited-crop.pdf', { parent: '/CropBox [0 0 2 100]' }, 'fail'],
        ['page-box-explicit-crop-overrides-parent.pdf', {
            boxes: `${media} /CropBox [0 0 5 5]`, parent: '/CropBox [0 0 2 100]',
        }, 'pass'],
        ['page-box-null-crop-inherits.pdf', {
            boxes: `${media} /CropBox null`, parent: '/CropBox [0 0 2 100]',
        }, 'fail'],
        ['page-box-noninheritable-paper-boxes.pdf', {
            parent: '/BleedBox [0 0 2 100] /TrimBox [0 0 2 100] /ArtBox [0 0 2 100]',
        }, 'pass'],
        ['page-box-indirect-array.pdf', { boxes: `${media} /CropBox 8 0 R`, extraObjects: [[8, '[0 0 3 100]']] }, 'pass'],
        ['page-box-inverted-negative-origins.pdf', { boxes: '/MediaBox [-3 -2 -6 -14402]' }, 'pass'],
        ['page-box-with-userunit-at-limits.pdf', { boxes: '/MediaBox [0 0 3 14400] /Rotate 90 /UserUnit 5' }, 'pass'],
        ['page-box-userunit-does-not-rescale.pdf', { boxes: '/MediaBox [0 0 2 100] /UserUnit 50' }, 'fail'],
        ['page-box-known-violation-and-unreadable.pdf', {
            boxes: `${media} /CropBox [0 0 2 10] /ArtBox 81 0 R`,
        }, 'fail'],
    ];
    return documents.map(([file, options, status]) => fixture(base, file, options, status));
}

export function makePdfaPageBoxCases(xml) {
    const base = makePdf(xml, { xmp });
    const documents = [
        ['noninteger coordinates exactly three units apart meet the lower limit', {
            boxes: '/MediaBox [1.1 1.1 4.1 4.1]',
        }, 'pass'],
        ['noninteger coordinates exactly 14400 units apart meet the upper limit', {
            boxes: '/MediaBox [1984.06 0 16384.06 100]',
        }, 'pass'],
        ['missing mandatory MediaBox leaves the page boundary check open', { boxes: '' }, 'unknown'],
        ['an unreadable inherited MediaBox leaves the page boundary check open', {
            boxes: '', parent: '/MediaBox 81 0 R',
        }, 'unknown'],
        ['a malformed rectangle name does not authorize default CropBox use', {
            boxes: `${media} /CropBox /Broken`,
        }, 'unknown'],
        ['a rectangle with too few coordinates leaves the page boundary check open', {
            boxes: `${media} /CropBox [0 1]`,
        }, 'unknown'],
        ['an unresolved coordinate leaves the page boundary check open', {
            boxes: `${media} /CropBox [0 0 81 0 R 100]`,
        }, 'unknown'],
        ['indirect numeric coordinates can be resolved', {
            boxes: `${media} /CropBox [0 0 8 0 R 9 0 R]`, extraObjects: [[8, '3'], [9, '100']],
        }, 'pass'],
        ['indirect null CropBox is absent and can inherit', {
            boxes: `${media} /CropBox 8 0 R`, parent: '/CropBox [0 0 2 100]', extraObjects: [[8, 'null']],
        }, 'fail'],
    ];
    return documents.map(([name, options, status]) => fixture(base, name, options, status));
}
