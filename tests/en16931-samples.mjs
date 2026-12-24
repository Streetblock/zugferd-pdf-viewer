// Inputs for the independent JVM comparisons. The original XML bytes stay
// in the pinned archives outside the repository. Never rewrite their BT-24.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { XmlDocument } from 'libxml2-wasm';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { cenAmountCases } from './cen-amount-cases.mjs';
import { cenCodeCases } from './cen-code-cases.mjs';
import { euPackage } from './cen-reference.mjs';
import { XR_ID } from './xrechnung-cases.mjs';

export const enId = 'urn:cen.eu:en16931:2017';
const comfort = 'urn:ferd:CrossIndustryDocument:invoice:1p0:comfort';
const peppol = enId + '#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';

async function ublPackage() {
    const file = process.env.CEN_UBL_ZIP ?? new URL('../../Referenzen/EU/en16931-ubl-1.3.17.zip', import.meta.url);
    const files = await readPinnedZip(await readFile(file), 'bf02a0e3f6cbe692a4a28e70be7bdcaded5612b4169b543e13d6cb4f33c29e92');
    const xslt = files.get('xslt/EN16931-UBL-validation.xslt');
    assert.equal(sha256(xslt), 'fc4e6cfa8596bba0c2abd19038a98960c6ee9fc1f44566787c115efd4f4aca7c');
    const examples = new Map([...files].filter(([name]) => /^examples\/[^/]+\.xml$/.test(name))
        .map(([name, bytes]) => [name.slice('examples/'.length, -4), bytes]));
    assert.equal(examples.size, 17);
    return { xslt, examples };
}

export async function loadEn16931Samples() {
    const samples = [];
    for (const [family, pack] of [['cii', await euPackage()], ['ubl', await ublPackage()]]) {
        for (const [id, bytes] of pack.examples) {
            const doc = XmlDocument.fromBuffer(bytes);
            try {
                const cii = family === 'cii';
                const syntax = cii ? 'cii' : doc.get('/*[local-name()="Invoice"]') ? 'ubl-invoice' : 'ubl-creditnote';
                const profileId = doc.get(cii
                    ? '/*/*[local-name()="ExchangedDocumentContext"]/*[local-name()="GuidelineSpecifiedDocumentContextParameter"]/*[local-name()="ID"]'
                    : '/*/*[local-name()="CustomizationID"]').content;
                samples.push({ id, bytes, syntax, profileId, xslt: pack.xslt });
            } finally { doc.dispose(); }
        }
    }
    const count = (syntax, profile) => samples.filter(s => s.syntax === syntax && s.profileId === profile).length;
    assert.deepEqual([count('cii', enId), count('ubl-invoice', enId), count('ubl-creditnote', enId),
        count('cii', comfort), count('ubl-invoice', peppol)], [12, 14, 1, 3, 2]);
    return samples;
}

export async function en16931Controls() {
    const samples = [];
    for (const syntax of ['cii', 'ubl-invoice', 'ubl-creditnote']) {
        const cii = syntax === 'cii';
        const filename = cii ? 'invoice-xrechnung' : syntax.slice(4) + '-xrechnung-ubl';
        const xml = (await readFile(new URL('fixtures/' + filename + '.xml', import.meta.url), 'utf8')).replace(XR_ID, enId);
        const add = (name, value, fatal = [], changes = {}) => samples.push({
            syntax, id: syntax + ' ' + name, bytes: Buffer.from(value), profileId: enId, fatal, ...changes
        });
        const product = scheme => cii
            ? xml.replace('<ram:Name>Testleistung', '<ram:GlobalID schemeID="' + scheme + '">1</ram:GlobalID>$&')
            : xml.replace('<cac:ClassifiedTaxCategory>', '<cac:StandardItemIdentification><cbc:ID schemeID="' + scheme
                + '">1</cbc:ID></cac:StandardItemIdentification>$&');
        const payable = cii ? '<ram:DuePayableAmount>' : '<cbc:PayableAmount currencyID="EUR">';
        add('valid', xml);
        add('without buyer reference', xml.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, ''));
        add('wrong payable', xml.replace(payable + '119.00', payable + '120.00'), ['BR-CO-16']);
        add('invalid decimal', xml.replace(payable + '119.00', payable + 'abc'), [], { xsdError: true });
        add('unknown unit', xml.replace('unitCode="C62"', 'unitCode="INVALID"'), ['BR-CL-23']);
        add('unknown product scheme', product('INVALID'), ['BR-CL-21']);
        add('advisory', cii
            ? xml.replace('</ram:PersonName>', '$&<ram:DepartmentName>Buchhaltung</ram:DepartmentName>')
            : xml.replace('<cbc:IssueDate>', '<cbc:CopyIndicator>false</cbc:CopyIndicator>$&'),
        [], { warning: cii ? 'CII-SR-465' : 'UBL-CR-004' });
        // These codes occur in the CEN 1.3.17 code lists but not in the
        // KoSIT release with 1.3.16. Pin the change for *each* syntax.
        add('new product scheme', product('0251'), [], { previousFatal: ['BR-CL-21'] });
        add('new endpoint scheme', xml.replace('schemeID="EM"', 'schemeID="9960"'), [], { previousFatal: ['BR-CL-25'] });
    }
    const invoice = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    for (const { id, xml, fatal } of [...cenAmountCases(invoice), ...cenCodeCases(invoice)]) {
        samples.push({ syntax: 'cii', id, bytes: Buffer.from(xml), profileId: enId, fatal });
    }
    assert.equal(new Set(samples.map(s => sha256(s.bytes))).size, samples.length, 'Duplicate or unchanged control');
    return samples;
}
