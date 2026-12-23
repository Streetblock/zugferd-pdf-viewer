import { readFile } from 'node:fs/promises';
import { makeHybridPdf as makePdf, xmpFor } from './pdf-fixtures.mjs';
import { makePdfaFontFixture } from './pdfa-font-cases.mjs';
import { cases as xmlCases } from './xml-cases.mjs';

export async function ferdNegativeCases() {
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const missingNumber = xmlCases.find(test => test.name === 'missing invoice number');
    const wrongTotal = xmlCases.find(test => test.name === 'wrong total');

    return [
        {
            name: 'XML XSD: missing invoice number',
            bytes: makePdf(missingNumber.edit(xml)),
            expected: { xml: 'invalid', embedding: 'pass', metadata: 'pass', pdfA: 'partial', xmlRule: 'XSD' },
        },
        {
            name: 'XML Schematron: incorrect invoice total',
            bytes: makePdf(wrongTotal.edit(xml)),
            expected: { xml: 'invalid', embedding: 'pass', metadata: 'pass', pdfA: 'partial', xmlRule: wrongTotal.rule },
        },
        {
            name: 'PDF/A: used font without embedding',
            bytes: makePdfaFontFixture(xml, { invoiceMime: 'text#2fxml' }),
            expected: { xml: 'valid', embedding: 'pass', metadata: 'pass', pdfA: 'invalid', pdfRule: '6.2.11.4.1-1' },
        },
        {
            name: 'Hybrid: invoice attachment declares text/plain',
            bytes: makePdf(xml, { mime: 'text#2fplain' }),
            expected: { xml: 'valid', embedding: 'fail', metadata: 'pass', pdfA: 'partial', hybridRule: 'PDF-MIME' },
        },
        {
            name: 'Hybrid: XMP profile disagrees with XML',
            bytes: makePdf(xml, { xmp: xmpFor('EXTENDED') }),
            expected: { xml: 'valid', embedding: 'pass', metadata: 'unknown', pdfA: 'partial', hybridWarning: 'BR-HYBRID-15' },
        },
        {
            name: 'Hybrid: two possible invoice attachments',
            bytes: makePdf(xml, { duplicate: true }),
            extractionError: /Mehrere mögliche Rechnungs-XML-Anhänge/,
        },
    ];
}
