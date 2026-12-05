import { makePdf, xmpFor } from './pdf-fixtures.mjs';

const identificationNamespace = 'http://www.aiim.org/pdfa/ns/id/';
const alias = `xmlns:alias="${identificationNamespace}"`;
const baseXmp = xmpFor().replace('pdfaid:conformance="B"', 'pdfaid:conformance="U"');

function addIdentificationChild(xmp, child, namespaces = '') {
    return xmp.replace('/></rdf:RDF>', `${namespaces}>${child}</rdf:Description></rdf:RDF>`);
}

export function makePdfaIdentificationPrefixCases(xml) {
    const cases = [
        ['alternate prefix on part attribute', 'pdfaid-part-attribute-alias.pdf',
            baseXmp.replace('pdfaid:part="3"', `${alias} alias:part="3"`), '6.6.4-4'],
        ['alternate prefix on conformance child', 'pdfaid-conformance-element-alias.pdf',
            addIdentificationChild(baseXmp.replace(' pdfaid:conformance="U"', ''),
                '<alias:conformance>U</alias:conformance>', ` ${alias}`), '6.6.4-5'],
        ['alternate prefix on optional amd attribute', 'pdfaid-amd-attribute-alias.pdf',
            baseXmp.replace('pdfaid:part="3"', `pdfaid:part="3" ${alias} alias:amd="1:2012"`), '6.6.4-6'],
        ['alternate prefix on optional corr child', 'pdfaid-corr-element-alias.pdf',
            addIdentificationChild(baseXmp, '<alias:corr>1:2012</alias:corr>', ` ${alias}`), '6.6.4-7'],
        ['canonical prefixes on optional properties', 'pdfaid-canonical-optional.pdf',
            baseXmp.replace('pdfaid:part="3"', 'pdfaid:part="3" pdfaid:amd="1:2012" pdfaid:corr="1:2012"')],
        ['identification child in the default namespace', 'pdfaid-default-namespace-child.pdf',
            addIdentificationChild(baseXmp.replace(' pdfaid:part="3"', ''),
                `<part xmlns="${identificationNamespace}">3</part>`)],
    ];
    return cases.map(([name, file, xmp, failure]) => ({
        name,
        file,
        bytes: makePdf(xml, { xmp }),
        expect: Object.fromEntries(['6.6.4-4', '6.6.4-5', '6.6.4-6', '6.6.4-7']
            .map(rule => [rule, rule === failure ? 'fail' : 'pass'])),
    }));
}

export function makeAmbiguousPdfaIdentification(xml) {
    const xmp = addIdentificationChild(baseXmp, '<alias:part>3</alias:part>', ` ${alias}`);
    return makePdf(xml, { xmp });
}
