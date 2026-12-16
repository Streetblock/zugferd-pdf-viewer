import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// No reliance on Tailwind or even the local CSS to hide a stale invoice.
export async function assertCleared(page, state) {
    const actual = await page.evaluate(() => {
        const get = id => document.getElementById(id);
        const visible = id => get(id).checkVisibility();
        const fields = document.querySelectorAll(
            '[id^="val-"], #validation-summary, #validation-hash, #validation-counts, #validation-checks, #validation-issues');
        return {
            invoice: visible('invoice-view'), loading: visible('loader'), drop: visible('drop-zone'),
            error: visible('error-box') && !!get('error-text').textContent,
            status: get('status-badge').dataset.status ?? null, summary: get('validation-summary').dataset.status ?? null,
            filled: [...fields].filter(el => el.textContent).map(el => el.id),
            disabled: get('download-report').disabled && get('download-xml').disabled,
            details: get('validation-details').open,
        };
    });
    assert.deepEqual(actual, {
        invoice: false, loading: state === 'loading', drop: state !== 'loading',
        error: state === 'error', status: { error: 'fail', loading: 'unknown' }[state] ?? null, summary: null,
        filled: [], disabled: true, details: false,
    }, state);
}

export async function testSelectionChanges(page, xml) {
    const upload = (data, name) => page.evaluate(([data, name]) => {
        const input = document.getElementById('file-input');
        const transfer = new DataTransfer();
        transfer.items.add(new File([data], name, { type: 'application/xml' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, [data, name]);
    const waitForPass = () => page.waitForFunction(() =>
        document.getElementById('validation-summary').dataset.status === 'pass'
        && !document.getElementById('download-report').disabled);
    const cancel = () => page.$eval('#file-input', el => el.dispatchEvent(new Event('cancel')));
    await assertCleared(page, 'initial');

    // A fake encoding declaration in a comment must not change the displayed ID.
    const prolog = xml.replace(/^<\?xml.*?\?>/, '<?xml version="1.0"?>\n<!-- <?xml version="1.0" encoding="ISO-8859-1"?> -->')
        .replace('TEST-2026-001', 'RE-Müller');
    await upload(prolog, 'comment.xml');
    await waitForPass();
    assert.equal(await page.$eval('#val-inv-number', el => el.innerText), 'RE-Müller');
    await page.click('#download-report');
    const report = await page.evaluate(async () => JSON.parse(await (await window.testDownload).text()));
    assert.equal(report.xmlValidation.sourceSha256, createHash('sha256').update(prolog).digest('hex'));
    await page.click('#download-xml');
    assert.equal(await page.evaluate(async () => (await window.testDownload).text()), prolog);

    await page.evaluate(() => {
        document.querySelector('#validation-details').open = true;
        for (const sheet of document.styleSheets) sheet.disabled = true;
    });
    await upload('<bad', 'broken.xml');
    await page.waitForFunction(() => !!document.getElementById('error-text').textContent);
    await assertCleared(page, 'error');
    await page.evaluate(() => { for (const sheet of document.styleSheets) sheet.disabled = false; });

    // Hold a real File read across a second selection. Late errors must not overwrite it.
    await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function () {
            File.prototype.arrayBuffer = read;
            return new Promise((resolve, reject) => {
                window.rejectOldRead = () => reject(new Error('Late read failure'));
            });
        };
    });
    await upload(xml, 'slow.xml');
    await assertCleared(page, 'loading');
    // Even if preliminary decoding disagrees, the final view must use the
    // validator's XML, not an earlier preview of the same bytes.
    await page.evaluate(() => {
        const validation = window.InvoiceValidation;
        const decode = validation.decode;
        validation.decode = bytes => {
            validation.decode = decode;
            return decode(bytes).replace('TEST-2026-001', 'WRONG-PREVIEW');
        };
    });
    await upload(xml, 'current.xml');
    await waitForPass();
    await page.evaluate(() => window.rejectOldRead());
    assert.equal(await page.$eval('#val-filename', el => el.innerText), 'current.xml');
    assert.equal(await page.$eval('#val-inv-number', el => el.innerText), 'TEST-2026-001');
    assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), 'pass');
    assert.equal(await page.$eval('#error-box', el => el.checkVisibility()), false);
    await cancel();
    await assertCleared(page, 'cancelled');
    console.log('PASS XML display, original download, failed file without CSS, stale read and cancellation.');
}
