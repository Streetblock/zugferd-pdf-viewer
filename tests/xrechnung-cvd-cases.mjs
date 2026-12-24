// Synthetic CVD examples, independent of KoSIT's two published invoices.
import { readFileSync } from 'node:fs';
import { XR_ID } from './xrechnung-cases.mjs';

export const CVD_ID = XR_ID + '#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9';
const fixtures = { cii: 'invoice-xrechnung', 'ubl-invoice': 'invoice-xrechnung-ubl', 'ubl-creditnote': 'creditnote-xrechnung-ubl' };

export function cvdFixture(syntax) {
    if (!Object.hasOwn(fixtures, syntax)) throw new Error('Unsupported CVD syntax: ' + syntax);
    const file = new URL('fixtures/' + fixtures[syntax] + '.xml', import.meta.url);
    const xml = readFileSync(file, 'utf8').replace(XR_ID, CVD_ID);
    if (syntax === 'cii') {
        return xml.replace('</ram:ApplicableHeaderTradeAgreement>',
            '<ram:ContractReferencedDocument><ram:IssuerAssignedID>CVD-VERTRAG-1</ram:IssuerAssignedID></ram:ContractReferencedDocument>'
            + '<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>CVD-VERGABE-1</ram:IssuerAssignedID><ram:TypeCode>50</ram:TypeCode></ram:AdditionalReferencedDocument>$&')
            .replace('</ram:SpecifiedTradeProduct>',
                '<ram:ApplicableProductCharacteristic><ram:Description>cva</ram:Description><ram:Value>clean</ram:Value></ram:ApplicableProductCharacteristic>'
                + '<ram:DesignatedProductClassification><ram:ClassCode listID="CVD">M2</ram:ClassCode></ram:DesignatedProductClassification>$&');
    }
    const contract = '<cac:ContractDocumentReference><cbc:ID>CVD-VERTRAG-1</cbc:ID></cac:ContractDocumentReference>';
    const tender = '<cac:OriginatorDocumentReference><cbc:ID>CVD-VERGABE-1</cbc:ID></cac:OriginatorDocumentReference>';
    // The UBL entry schemas require opposite orders for BT-12 and BT-17.
    return xml.replace('<cac:AccountingSupplierParty>', (syntax === 'ubl-invoice' ? tender + contract : contract + tender) + '$&')
        .replace('<cac:ClassifiedTaxCategory>',
            '<cac:CommodityClassification><cbc:ItemClassificationCode listID="CVD">M2</cbc:ItemClassificationCode></cac:CommodityClassification>$&')
        .replace('</cac:Item>', '<cac:AdditionalItemProperty><cbc:Name>cva</cbc:Name><cbc:Value>clean</cbc:Value></cac:AdditionalItemProperty>$&');
}
