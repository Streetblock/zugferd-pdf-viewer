import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { assessGermanVat, createValidator } from '../src/xml-validator/node.mjs';
import { loadKositUblSamples } from './kosit-samples.mjs';
import { ublKositCases } from './kosit-ubl-cases.mjs';
import { readViewerReport } from './viewer-browser-cases.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const fixture = kind => readFile(new URL('fixtures/' + kind + '-xrechnung-ubl.xml', import.meta.url), 'utf8');

export async function uploadInvoiceXml(page, bytes) {
    await page.$eval('#file-input', (input, content) => {
        window.lastInvoiceHash = document.querySelector('#validation-hash').firstChild;
        const transfer = new DataTransfer();
        const body = Uint8Array.from(atob(content), c => c.charCodeAt(0));
        transfer.items.add(new File([body], 'xrechnung.xml', { type: 'application/xml' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, Buffer.from(bytes).toString('base64'));
    await page.waitForFunction(digest => document.querySelector('#validation-hash').firstChild !== window.lastInvoiceHash
        && document.querySelector('#validation-hash').textContent.includes(digest)
        && !document.querySelector('#download-report').disabled, { timeout: 60000 }, hash(bytes));
    const report = await readViewerReport(page);
    assert.equal(report.sourceSha256, hash(bytes));
    assert.equal(report.xmlSha256, report.sourceSha256);
    assert.equal(report.germanVat.sourceSha256, report.sourceSha256);
    assert.equal(report.xmlValidation.sourceSha256, report.sourceSha256);
    assert.equal(report.historicalXml, undefined);
    return report;
}

export async function uploadXRechnung(page, bytes) {
    const report = await uploadInvoiceXml(page, bytes);
    assert.equal(report.xmlReleases, undefined);
    return report;
}

async function downloadHash(page, selector) {
    await page.evaluate(() => { delete window.testDownload; });
    await page.click(selector);
    return page.evaluate(async () => window.InvoiceValidation.hash(await (await window.testDownload).arrayBuffer()));
}

export async function testUblViewer(page) {
    const validator = await createValidator();
    const text = id => page.$eval('#val-' + id, node => node.textContent);
    const invoice = await fixture('invoice'), credit = await fixture('creditnote');
    const cases = [...ublKositCases(invoice, 'ubl-invoice'), ...ublKositCases(credit, 'ubl-creditnote')];
    const official = await loadKositUblSamples();
    if (official) cases.push(...official.map(c => ({ ...c, status: 'valid', syntax: 'ubl-invoice' })));
    // Compare structured findings and stage counts without timestamps or serialized SVRL.
    const findings = r => r.issues.map(i => [i.stage, i.layer, i.rule, i.severity, i.originalFlag, i.location]);
    try {
        for (const { name, bytes, syntax, status } of cases) {
            const report = await uploadXRechnung(page, bytes);
            const actual = report.xmlValidation;
            const expected = await validator.validateXml(bytes, { release: 'both' });
            assert.equal(report.summary.status, status === 'valid' ? 'pass' : 'fail', name);
            assert.equal(report.syntax, syntax, name);
            assert.equal(actual.syntax, syntax, name);
            assert.equal(actual.status, expected.status, name);
            assert.equal(actual.schemaEntry, expected.schemaEntry, name);
            assert.equal(actual.rulesetSha256, expected.rulesetSha256, name);
            assert.equal(actual.schematron.fired, expected.schematron.fired, name);
            assert.deepEqual(findings(actual), findings(expected), name);
            assert.deepEqual(report.germanVat, await assessGermanVat(bytes), name);
            if (name === syntax + ' valid') {
                assert.equal(await text('inv-number'), 'TEST-2026-001');
                assert.equal(await text('payable'), '119,00 EUR');
                assert.equal(await text('invoice-type'), syntax === 'ubl-invoice' ? 'Rechnung (380)' : 'Kaufmännische Gutschrift (381)');
                assert.equal(await text('iban'), 'DE02100100100006820101');
                assert.equal(await downloadHash(page, '#download-xml'), hash(bytes));
            }
        }
        const note = Buffer.from('Beleg zur Rechnung mit ä und €');
        const attachment = '<cac:AdditionalDocumentReference><cbc:ID>Beleg</cbc:ID><cac:Attachment>' +
            '<cbc:EmbeddedDocumentBinaryObject filename="notiz.txt" mimeCode="text/plain">' + note.toString('base64') +
            '</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>';
        const attached = invoice.replace('<cac:AccountingSupplierParty>', attachment + '$&');
        const report = await uploadXRechnung(page, attached);
        assert.equal(report.xmlValidation.xsd.status, 'valid');
        assert.equal(JSON.stringify(report).includes(note.toString('base64')), false);
        await page.click('.attachment-open');
        await page.waitForSelector('.attachment-preview-text');
        assert.equal(await page.$eval('.attachment-preview-text', n => n.textContent), note.toString());
        assert.equal(await downloadHash(page, '#preview-download'), hash(note));
        await page.click('#preview-close');
        const other = await uploadXRechnung(page, credit.replace('xrechnung_3.0', 'xrechnung_2.3'));
        assert.equal(other.summary.status, 'unknown');
        assert.equal(other.xmlValidation.status, 'unsupported');
        assert.equal(await page.$('.attachment-row'), null);
        assert.equal((await uploadXRechnung(page, credit)).summary.status, 'pass');
        console.log('PASS UBL viewer, attachments, downloads and Node parity for 19 controls and ' +
            (official?.length ?? 0) + ' original KoSIT invoices.');
    } finally { validator.dispose(); }
}
