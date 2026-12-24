import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadFerd260Samples } from './ferd-samples.mjs';
import { makeTextPdf } from './hybrid-text-fixtures.mjs';
import { makeHybridPdf } from './pdf-fixtures.mjs';
import { readViewerReport } from './viewer-browser-cases.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

function documentXml(name, mime, bytes) {
    return '<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>' + name + '</ram:IssuerAssignedID>'
        + '<ram:TypeCode>916</ram:TypeCode><ram:AttachmentBinaryObject filename="' + name + '" mimeCode="' + mime + '">'
        + Buffer.from(bytes).toString('base64') + '</ram:AttachmentBinaryObject></ram:AdditionalReferencedDocument>';
}

async function upload(page, bytes, type) {
    await page.evaluate((data, type) => {
        const input = document.getElementById('file-input'), transfer = new DataTransfer();
        const body = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        transfer.items.add(new File([body], 'test.' + type, { type: 'application/' + type }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, Buffer.from(bytes).toString('base64'), type);
    await page.waitForFunction(expected => document.getElementById('validation-hash').textContent.includes(expected)
        && !document.getElementById('download-report').disabled, { timeout: 60000 }, hash(bytes));
}

async function download(page, selector, name, digest) {
    await page.evaluate(() => { delete window.testDownload; delete window.testDownloadName; });
    await page.click(selector);
    const actual = await page.evaluate(async () => [
        window.testDownloadName, await window.InvoiceValidation.hash(await (await window.testDownload).arrayBuffer()),
    ]);
    assert.deepEqual(actual, [name, digest]);
}

export async function testAttachments(page, xml) {
    const withDocuments = docs => xml.replace('</ram:ApplicableHeaderTradeAgreement>', docs + '$&');
    const hybrid = makeHybridPdf(withDocuments(documentXml('Kopie.png', 'image/png', png)),
        { extraName: 'Aufmass.png', extraMime: 'image#2fpng', extraContent: png });
    await upload(page, hybrid, 'pdf');
    assert.equal(await page.$$eval('.attachment-row', rows => rows.length), 1);
    assert.deepEqual(await page.$$eval('.attachment-source', els => els.map(el => el.textContent)), ['PDF', 'XML']);
    await page.click('.attachment-open');
    await page.waitForSelector('.attachment-preview-image');
    await page.click('#preview-zoom');
    assert.ok(await page.$('#preview-scroll.zoomed'));
    await download(page, '#preview-download', 'Aufmass.png', hash(png));
    await page.keyboard.press('Escape');
    await page.click('.attachment-details summary');
    await download(page, '.attachment-alias', 'Kopie.png', hash(png));

    const pdf = makeTextPdf(xml, 'split');
    const note = 'Menge <b>10</b> m²';
    await upload(page, withDocuments(documentXml('Beleg.pdf', 'application/pdf', pdf)
        + documentXml('Notiz.txt', 'text/plain', note)), 'xml');
    assert.deepEqual(await page.$$eval('.attachment-source', els => els.map(el => el.textContent)), ['XML', 'XML']);
    await page.click('.attachment-open');
    const waitForPage = n => page.waitForFunction(n => document.getElementById('preview-status').textContent ===
        'Seite ' + n + ' von 2', {}, n);
    await waitForPage(1);
    await page.click('#preview-next');
    await waitForPage(2);
    await page.click('#preview-prev');
    await waitForPage(1);
    await download(page, '#preview-download', 'Beleg.pdf', hash(pdf));
    await page.click('#preview-close');
    await page.click('.attachment-row:nth-child(2) .attachment-open');
    assert.equal(await page.$eval('.attachment-preview-text', el => el.firstChild.nodeValue), note);
    await page.$eval('#file-input', el => el.dispatchEvent(new Event('cancel')));
    assert.equal(await page.$('#attachment-dialog[open], #preview-scroll > *, #attachments:not([hidden]), .attachment-row'), null);
    console.log('PASS local attachment previews, page changes, alternate names, binary downloads and cancellation.');

    const path = process.env.FERD_SAMPLES_260_ZIP
        || fileURLToPath(new URL('../../Referenzen/FeRD/ZUGFeRD_2.6.0_DE.zip', import.meta.url));
    if (!process.env.FERD_SAMPLES_260_ZIP && !existsSync(path)) {
        console.log('SKIP optional XR03 browser check without the FeRD 2.6.0 archive.');
        return;
    }
    const { pdfs } = await loadFerd260Samples(path);
    await upload(page, pdfs.find(file => file.name.endsWith('/XR03_01_Elektron_fx.pdf')).bytes, 'pdf');
    assert.deepEqual(await page.$$eval('.attachment-row', rows => rows.map(row =>
        row.querySelectorAll('.attachment-origin').length)), [3, 2]);
    for (const [index, name, digest, type] of [
        [1, 'Aufmass.png', '318d3068477500098625635197fd24faf306fa0c2633ac94742154c11f37e670', 'image'],
        [2, 'ElektronRapport.pdf', '0c1001a690ad672ed93b2844c22e7b90decf73d3bb46775c146ba565a257090f', 'pdf'],
    ]) {
        const row = '.attachment-row:nth-child(' + index + ') ';
        await page.click(row + '.attachment-open');
        const canvas = await page.waitForSelector('.attachment-preview-' + type);
        // Missing JPX support could otherwise turn the scanned report into a white page.
        assert.ok(await canvas.evaluate(el => {
            const pixels = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
            for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i + 3] && pixels[i] < 180) return true;
            }
            return false;
        }), name);
        await page.click('#preview-close');
        await download(page, row + '.attachment-download', name, digest);
    }
    // Previewing or saving an attachment must never waive a format violation.
    const report = await readViewerReport(page);
    const { versions } = report.pdfValidation.hybrid;
    assert.deepEqual(await page.$$eval('#validation-hybrid span', badges => badges.map(b => b.dataset.status)),
        ['unknown', 'fail']);
    assert.equal(versions['2.5.2'].status, 'unknown');
    assert.equal(versions['2.6.0'].status, 'fail');
    for (const { rules } of Object.values(versions)) {
        assert.equal(rules.find(r => r.id === 'BR-HYBRID-02').status, 'unknown');
    }
    assert.equal(versions['2.6.0'].rules.find(r => r.id === 'BR-HYBRID-19').status, 'fail');
    assert.deepEqual(report.issues.filter(i => i.rule === 'BR-HYBRID-19').map(i => [i.release, i.severity]),
        [['2.6.0', 'error']]);
    assert.equal(report.checks.find(c => c.id === 'xml').status, 'pass');
    console.log('PASS FeRD XR03 previews and downloads preserve strict BR-HYBRID-19 and the separate XML verdict.');
}
