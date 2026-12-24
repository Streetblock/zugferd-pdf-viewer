// Project fixtures only. The official 2026-08-31 CIUS suite contains no UBL CreditNote.
export function ublKositCases(xml, syntax) {
    const cases = [];
    function add(label, text, status, rule, severity) {
        if (cases.length && text === xml) throw new Error('Unchanged UBL control: ' + label);
        cases.push({ name: syntax + ' ' + label, syntax, bytes: Buffer.from(text), status, rule, severity });
    }
    add('valid', xml, 'valid');
    add('impossible date', xml.replace('2026-09-11', '2026-02-29'), 'invalid', 'XSD');
    add('invalid decimal', xml.replace('>119.00</cbc:PayableAmount>', '>abc</cbc:PayableAmount>'), 'invalid', 'XSD');
    add('missing buyer reference', xml.replace(/<cbc:BuyerReference>[^<]+<\/cbc:BuyerReference>/, ''), 'invalid', 'BR-DE-15');
    add('missing seller phone', xml.replace(/<cbc:Telephone>[^<]+<\/cbc:Telephone>/, ''), 'invalid', 'BR-DE-6');
    add('wrong total', xml.replace('>119.00</cbc:TaxInclusiveAmount>', '>120.00</cbc:TaxInclusiveAmount>'), 'invalid', 'BR-CO-15');
    add('unit warning override', xml.replace('unitCode="C62"', 'unitCode="INVALID"'), 'valid', 'BR-CL-23', 'warning');
    add('identifier warning override', xml.replace('<cac:ClassifiedTaxCategory>',
        '<cac:StandardItemIdentification><cbc:ID schemeID="INVALID">1</cbc:ID></cac:StandardItemIdentification>$&'),
        'valid', 'BR-CL-21', 'warning');
    add('IBAN checksum', xml.replace('DE02100100100006820101', 'DE03100100100006820101'), 'valid', 'BR-DE-19', 'warning');
    if (syntax === 'ubl-invoice') {
        // Only the CIUS Invoice scenario upgrades UBL-CR-646 to an error.
        add('sub-invoice line error override', xml.replace('</cac:InvoiceLine>',
            '<cac:SubInvoiceLine><cbc:ID>1.1</cbc:ID><cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>'
            + '<cac:Item><cbc:Name>Detail</cbc:Name></cac:Item></cac:SubInvoiceLine>$&'), 'invalid', 'UBL-CR-646', 'error');
    }
    return cases;
}
