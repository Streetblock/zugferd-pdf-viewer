import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';

const bytesRule = '6.6.2.1-2';
const encodingRule = '6.6.2.1-3';
const documentXmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');
const objectXmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    + '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" dc:format="application/pdf"/>'
    + '</rdf:RDF></x:xmpmeta>';

function packet(xmp, attributes = '') {
    return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"${attributes}?>\n${xmp}\n<?xpacket end="w"?>`;
}

function stream(text, dict, compress = false) {
    const bytes = Buffer.from(text, 'utf8');
    const encoded = compress ? deflateSync(bytes) : bytes;
    return `<< ${dict} /Length ${encoded.length}${compress ? ' /Filter /FlateDecode' : ''} >>\nstream\n`
        + encoded.toString('latin1') + '\nendstream';
}

function metadata(text, compress) {
    return stream(text, '/Type /Metadata /Subtype /XML', compress);
}

function page(extra = '', resources = '<< >>') {
    return `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources ${resources} ${extra} >>`;
}

function makeCase(base, file, objects, statuses) {
    return {
        name: file, file, bytes: objects.length ? appendPdfRevision(base, new Map(objects)) : base, profile: '3u',
        expect: { [bytesRule]: statuses[0], [encodingRule]: statuses[1] },
    };
}

export function makePdfaXmpPacketReferenceCases(xml) {
    const base = makePdf(xml, { xmp: packet(documentXmp) });
    const pass = ['pass', 'pass'];
    return [
        makeCase(base, 'xmp-packet-headers-allowed.pdf', [
            [3, page('/Metadata 8 0 R')],
            [8, metadata('<?xml version="1.0" encoding="UTF-8"?>' + packet(objectXmp), true)],
        ], pass),
        makeCase(base, 'xmp-packet-bytes-in-catalog.pdf', [
            [6, metadata(packet(documentXmp, ' bytes="2048"'))],
        ], ['fail', 'pass']),
        makeCase(base, 'xmp-packet-encoding-on-page.pdf', [
            [3, page('/Metadata 8 0 R')],
            [8, metadata(packet(objectXmp, " encoding = 'UTF-8'"), true)],
        ], ['pass', 'fail']),
        makeCase(base, 'xmp-packet-bytes-on-form.pdf', [
            [3, page('/Contents 9 0 R', '<< /XObject << /F1 8 0 R >> >>')],
            [8, stream('q Q', '/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << >> /Metadata 10 0 R')],
            [9, stream('/F1 Do', '')],
            [10, metadata(packet(objectXmp, ' bytes=""'))],
        ], ['fail', 'pass']),
        makeCase(base, 'xmp-packet-unreferenced-stream.pdf', [
            [8, metadata(packet(objectXmp, ' bytes="2048"'))],
        ], pass),
    ];
}

export function makePdfaXmpPacketCases(xml) {
    const base = makePdf(xml, { xmp: packet(documentXmp) });
    return [
        makeCase(base, 'xmp-packet-unresolved-page-metadata', [[3, page('/Metadata 99 0 R')]], ['unknown', 'unknown']),
        makeCase(base, 'xmp-packet-definite-defect-with-unresolved-metadata', [
            [3, page('/Metadata 99 0 R')],
            [6, metadata(packet(documentXmp, ' bytes=""'))],
        ], ['fail', 'unknown']),
        makeCase(base, 'xmp-packet-decode-budget-reached', [
            [3, page('/Metadata 8 0 R')],
            [8, metadata(packet(objectXmp) + ' '.repeat(2 * 1024 * 1024), true)],
        ], ['unknown', 'unknown']),
    ];
}
