import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';

const rule = '6.6.2.1-1';
const xmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');

function metadataStream(dict) {
    return `<< ${dict} /Length ${Buffer.byteLength(xmp)} >>\nstream\n${xmp}\nendstream`;
}

function catalogWithMetadata(value) {
    return `<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 7 0 R >> /AF [4 0 R] /Metadata ${value} >>`;
}

export function makePdfaMetadataStreamReferenceCases(xml) {
    const base = makePdf(xml, { xmp });
    const cases = [
        ['metadata-catalog-stream.pdf', makePdf(xml, { xmp, compressed: true }), 'pass'],
        ['metadata-catalog-missing.pdf', makePdf(xml, { xmp, missingXMP: true }), 'fail'],
        ['metadata-catalog-dictionary.pdf', appendPdfRevision(base, new Map([
            [6, '<< /Type /Metadata /Subtype /XML >>'],
        ])), 'fail'],
        ['metadata-catalog-wrong-type.pdf', appendPdfRevision(base, new Map([
            [6, metadataStream('/Type /Other /Subtype /XML')],
        ])), 'fail'],
        ['metadata-catalog-missing-subtype.pdf', appendPdfRevision(base, new Map([
            [6, metadataStream('/Type /Metadata')],
        ])), 'fail'],
    ];
    return cases.map(([file, bytes, status]) => ({
        name: file, file, bytes, profile: '3u', expect: { [rule]: status },
    }));
}

export function makePdfaMetadataStreamCases(xml) {
    const base = makePdf(xml, { xmp });
    return [
        {
            name: 'catalog metadata reference is unresolved',
            bytes: appendPdfRevision(base, new Map([[1, catalogWithMetadata('99 0 R')]])),
            profile: '3u',
            expect: { [rule]: 'unknown' },
        },
        {
            name: 'indirect metadata stream required names resolve to PDF names',
            bytes: appendPdfRevision(base, new Map([
                [6, metadataStream('/Type 8 0 R /Subtype 9 0 R')],
                [8, '/Metadata'], [9, '/XML'],
            ])),
            profile: '3u',
            expect: { [rule]: 'pass' },
        },
        {
            name: 'an unresolved subtype cannot hide an invalid metadata stream type',
            bytes: appendPdfRevision(base, new Map([[6, metadataStream('/Type (Metadata) /Subtype 99 0 R')]])),
            profile: '3u',
            expect: { [rule]: 'fail' },
        },
    ];
}
