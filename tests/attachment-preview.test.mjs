import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { previewType, renderPreview } from '../src/attachment-preview.mjs';
import { makeHybridPdf } from './pdf-fixtures.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
const jpg = Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0001ffd9', 'hex');

test('Preview type uses the byte range, not a filename or declared MIME type', () => {
    for (const bytes of [png, gif, jpg]) {
        const embedded = Buffer.concat([Buffer.alloc(10), bytes, Buffer.alloc(20)]);
        assert.equal(previewType(embedded.subarray(10, -20)), 'image');
    }
    assert.equal(previewType(makeHybridPdf('<test/>')), 'pdf');
    assert.equal(previewType(Buffer.from('Menge,Preis\n10,13')), 'text');
    assert.equal(previewType(Buffer.from('\ufeff<Beleg>Größe</Beleg>', 'utf16le')), 'text');
    for (const bytes of [
        Buffer.alloc(0), png.subarray(0, 20), gif.subarray(0, 10), jpg.subarray(0, 6),
        Buffer.from([0xff, 0xd8, 0xff, 0xff, 0xff]), Buffer.from([0xc3, 0x28]),
        Buffer.from('%PDF-invalid'), Buffer.from('PK\x03\x04'), Buffer.alloc(1024 * 1024 + 1, 65),
        Buffer.from('<!doctype html><html></html>'), Buffer.from('<?xml version="1.0"?><svg/>'),
        Buffer.from('<iframe src="https://example.invalid"></iframe>'), Buffer.from('<script>alert(1)</script>'),
    ]) assert.equal(previewType(bytes), null);
});

test('Raster size checks include the GIF frame and run before image decoding', () => {
    for (const [source, offset] of [[png, 16], [gif, 6], [gif, 24], [jpg, 7]]) {
        const large = Buffer.from(source);
        large.fill(255, offset, offset + 4);
        assert.equal(previewType(large), null);
    }
});

test('Text preview never interprets XML, links or event handlers as markup', async t => {
    const dom = new JSDOM();
    t.after(() => dom.window.close());
    const container = dom.window.document.body;
    const source = '<notes><img src="missing" onerror="alert(1)"/><a href="other">Beleg</a></notes>';
    const controller = new AbortController();
    const viewer = await renderPreview(Buffer.from(source), container, controller.signal);
    assert.equal(viewer.pageCount, 1);
    assert.equal(container.firstChild.tagName, 'PRE');
    assert.equal(container.textContent, source);
    assert.equal(container.querySelector('img, a'), null);
    await assert.rejects(viewer.showPage(2), RangeError);
    controller.abort();
    assert.equal(container.childNodes.length, 0);
    await assert.rejects(viewer.showPage(1), { name: 'AbortError' });
    await assert.rejects(renderPreview(png, container, controller.signal), { name: 'AbortError' });
});

test('Aborting a pending bitmap releases it without replacing the next attachment', async t => {
    const dom = new JSDOM();
    t.after(() => dom.window.close());
    const container = dom.window.document.body;
    const controller = new AbortController();
    const pending = Promise.withResolvers();
    const previous = globalThis.createImageBitmap;
    t.after(() => {
        if (previous) globalThis.createImageBitmap = previous;
        else delete globalThis.createImageBitmap;
    });
    let closed = false;
    globalThis.createImageBitmap = blob => {
        assert.equal(blob.type, 'image/png');
        return pending.promise;
    };
    const loading = renderPreview(png, container, controller.signal);
    controller.abort();
    container.textContent = 'Nächste Anlage';
    pending.resolve({ width: 1, height: 1, close() { closed = true; } });
    await assert.rejects(loading, { name: 'AbortError' });
    assert.ok(closed);
    assert.equal(container.textContent, 'Nächste Anlage');
});
