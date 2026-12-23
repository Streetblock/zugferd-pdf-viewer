import { appendPdfRevision, makeHybridPdf } from './pdf-fixtures.mjs';

// Use the very same pixels for the logo and the full-page image. The size
// on the page, not the number of samples in the image stream, matters here.
const scan = 'q 200 0 0 200 0 0 cm /Im Do Q';
const visible = 'BT /F1 10 Tf 10 100 Td (TEST-2026-001 119,00 EUR) Tj ET';
const streams = {
    visible,
    scan,
    ocr: scan + ' ' + visible.replace('10 Tf', '10 Tf 3 Tr'),
    mixed: scan + ' ' + visible,
    skew: scan.replace('200 0 0 200', '200 200 -2 2'),
    collapsed: scan.replace('200 0 0 200', '200 200 200 200'),
    lineClip: '0 0 m 200 200 l W n ' + visible,
    covered: visible + ' 1 g 0 0 200 200 re f',
    longerId: visible.replace('TEST-2026-001', 'TEST-2026-0019'),
    negative: visible.replace('119,00', '- 119,00'),
    logo: 'q 16 0 0 16 170 170 cm /Im Do Q ' + visible,
    form: '/Fm Do',
    blank: '',
    paths: '10 10 100 80 re f',
    clipped: '0 0 10 10 re W n ' + visible,
    offPage: '1 0 0 1 400 400 cm ' + visible,
    zeroFont: visible.replace('10 Tf', '0 Tf'),
    zeroScale: visible.replace('10 Tf', '10 Tf 0 Tz'),
    clipOnly: visible.replace('10 Tf', '10 Tf 7 Tr'),
    degenerate: '1 0 0 0 0 100 cm ' + visible,
    transparent: '/Invisible gs ' + visible,
    layer: '/OC /Hidden BDC ' + visible + ' EMC',
    unreadable: visible + ' /Missing Do',
    header: 'BT /F1 10 Tf 10 100 Td (Page 1) Tj ET',
    split: 'BT /F1 10 Tf 10 100 Td [(TEST-2026-) 10 (001)] TJ ET',
};

function stream(data, entries = '') {
    return `<< /Length ${data.length} ${entries} >>\nstream\n${data}\nendstream`;
}

export function makeTextPdf(xml, mode = 'visible') {
    if (!Object.hasOwn(streams, mode)) throw new Error('Unknown presentation fixture ' + mode);
    const objects = new Map([[8, stream(streams[mode])]]);
    const gray = '/ColorSpace << /DefaultGray [/CalGray << /WhitePoint [0.95047 1 1.08883] >>] >>';
    const font = '/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> >>';
    let resources = gray + (mode === 'scan' ? '' : ' ' + font);
    if (streams[mode].includes('/Im Do')) {
        resources += ' /XObject << /Im 9 0 R >>';
        objects.set(9, stream('\x00\xff\xff\x00', '/Type /XObject /Subtype /Image /ColorSpace /DeviceGray /Width 2 /Height 2 /BitsPerComponent 8'));
    }
    if (mode === 'form') {
        objects.set(9, stream(visible, `/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Resources << ${resources} >>`));
        resources = gray + ' /XObject << /Fm 9 0 R >>';
    }
    if (mode === 'transparent') resources += ' /ExtGState << /Invisible << /ca 0 /CA 0 >> >>';
    if (mode === 'layer') {
        objects.set(1, '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 7 0 R >> /AF [4 0 R] /Metadata 6 0 R '
            + '/OCProperties << /OCGs [9 0 R] /D << /Name (Layers) /Order [9 0 R] /OFF [9 0 R] >> >> >>');
        objects.set(9, '<< /Type /OCG /Name (Hidden) >>');
        resources += ' /Properties << /Hidden 9 0 R >>';
    }
    const page = contents => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents ${contents} 0 R /Resources << ${resources} >> >>`;
    objects.set(3, page(8));
    if (mode === 'split') {
        objects.set(2, '<< /Type /Pages /Count 2 /Kids [3 0 R 9 0 R] >>');
        objects.set(9, page(10));
        objects.set(10, stream('BT /F1 10 Tf 10 100 Td (1.119,00 EUR) Tj ET'));
    }
    return appendPdfRevision(makeHybridPdf(xml), objects);
}
