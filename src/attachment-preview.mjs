import { loadPdfRuntime, openPdfDocument } from './pdfa-validation.mjs';

// Display limits are independent of validation and never modify the original download.
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_TEXT = 1024 * 1024;
const MAX_IMAGE_PIXELS = 16_000_000;
const MAX_PAGES = 100;
const safeSize = (w, h) => w > 0 && h > 0 && w <= 16384 && h <= 16384 && w * h <= MAX_IMAGE_PIXELS;

function jpegSize(view) {
    for (let i = 2; i + 4 <= view.byteLength;) {
        if (view.getUint8(i++) !== 0xff) return false;
        while (i < view.byteLength && view.getUint8(i) === 0xff) i++;
        if (i + 3 > view.byteLength) return false;
        const marker = view.getUint8(i++);
        const length = view.getUint16(i);
        if (length < 2 || i + length > view.byteLength || marker === 0xda || marker === 0xd9) return false;
        if (marker >= 0xc0 && marker <= 0xc3) {
            return length >= 11 && safeSize(view.getUint16(i + 5), view.getUint16(i + 3));
        }
        i += length;
    }
    return false;
}

function gifSize(view) {
    const width = view.getUint16(6, true), height = view.getUint16(8, true);
    if (!safeSize(width, height)) return false;
    const flags = view.getUint8(10);
    let i = 13 + (flags & 128 ? 6 << (flags & 7) : 0);
    // createImageBitmap displays only the first frame. Check that it fits too.
    while (i + 10 <= view.byteLength) {
        const marker = view.getUint8(i++);
        if (marker === 0x2c) {
            const w = view.getUint16(i + 4, true), h = view.getUint16(i + 6, true);
            return safeSize(w, h) && view.getUint16(i, true) + w <= width && view.getUint16(i + 2, true) + h <= height;
        }
        if (marker !== 0x21) return false;
        i++; // extension label
        while (i < view.byteLength && view.getUint8(i)) i += 1 + view.getUint8(i);
        i++;
    }
    return false;
}

function identify(bytes) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_BYTES) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const start = String.fromCharCode(...bytes.subarray(0, 16));
    if (start.startsWith('%PDF-')) return /^%PDF-\d\.\d[\r\n]/.test(start) ? { type: 'pdf' } : null;
    if (start.startsWith('\x89PNG\r\n\x1a\n')) {
        return bytes.length >= 33 && view.getUint32(8) === 13 && start.endsWith('IHDR')
            && safeSize(view.getUint32(16), view.getUint32(20)) ? { type: 'image', mime: 'image/png' } : null;
    }
    if (/^GIF8[79]a/.test(start)) return bytes.length >= 25 && gifSize(view) ? { type: 'image', mime: 'image/gif' } : null;
    if (start.startsWith('\xff\xd8')) return jpegSize(view) ? { type: 'image', mime: 'image/jpeg' } : null;
    if (bytes.length > MAX_TEXT) return null;
    const encoding = start.startsWith('\xff\xfe') ? 'utf-16le' : start.startsWith('\xfe\xff') ? 'utf-16be' : 'utf-8';
    try {
        const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
        if (!text.trim() || /[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]/.test(text)
            || /<(?:!doctype\s+(?:html|svg)\b|(?:[\w.-]+:)?(?:html|svg|script|iframe|object|embed)\b)/i.test(text)) return null;
        return { type: 'text', text };
    } catch { return null; }
}

export function previewType(bytes) {
    return identify(bytes)?.type ?? null;
}

function displayScale({ width, height }, desired) {
    if (!(width > 0 && height > 0 && Number.isFinite(width * height))) throw new Error('Ungültige Seitengröße.');
    return Math.min(desired, 4096 / Math.max(width, height), Math.sqrt(6_000_000 / (width * height)));
}

function canvasFor(container, { width, height }, type, label) {
    const canvas = container.ownerDocument.createElement('canvas');
    canvas.className = 'attachment-preview-' + type;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', label);
    canvas.width = Math.ceil(width);
    canvas.height = Math.ceil(height);
    return canvas;
}

async function renderPdf(bytes, container, signal) {
    const runtime = await loadPdfRuntime();
    signal.throwIfAborted();
    // Only the private copy may be transferred to the worker. Render into
    // canvas without an annotation, form, scripting or navigation layer.
    const task = openPdfDocument(runtime, new Uint8Array(bytes), { preview: true, stopAtErrors: true, maxImageSize: MAX_IMAGE_PIXELS });
    let painting, current, busy = false;
    function close() {
        signal.removeEventListener('abort', close);
        painting?.cancel();
        current?.remove();
        void task.destroy().catch(() => {});
    }
    signal.addEventListener('abort', close, { once: true });
    try {
        const pdf = await task.promise;
        const pageCount = pdf.numPages;
        if (pageCount < 1 || pageCount > MAX_PAGES) throw new Error('Die PDF-Vorschau unterstützt bis zu 100 Seiten.');
        async function showPage(number) {
            signal.throwIfAborted();
            if (!Number.isInteger(number) || number < 1 || number > pageCount) throw new RangeError('Ungültige Seitenzahl.');
            if (busy) throw new Error('Die Seite wird noch geladen.');
            busy = true;
            let page;
            try {
                page = await pdf.getPage(number);
                signal.throwIfAborted();
                const scale = displayScale(page.getViewport({ scale: 1 }), 2);
                const viewport = page.getViewport({ scale });
                const canvas = canvasFor(container, viewport, 'pdf', 'Seite ' + number + ' von ' + pageCount);
                painting = page.render({ canvas, viewport, annotationMode: runtime.AnnotationMode.DISABLE });
                await painting.promise;
                signal.throwIfAborted();
                // PDF.js can complete a page while silently omitting an image
                // whose decoder failed. A scan would then appear to be blank.
                for (const [, data] of page.objs) {
                    if (data === null) throw new Error('Das PDF enthält ein nicht darstellbares Bild.');
                }
                container.replaceChildren(canvas);
                current = canvas;
            } finally {
                painting = null;
                busy = false;
                page?.cleanup();
            }
        }
        await showPage(1);
        return { pageCount, showPage };
    } catch (error) {
        if (!signal.aborted) close();
        throw error;
    }
}

export async function renderPreview(bytes, container, signal) {
    signal.throwIfAborted();
    const format = identify(bytes);
    if (!format) throw new Error('Für diese Datei ist keine Vorschau verfügbar.');
    if (format.type === 'pdf') return renderPdf(bytes, container, signal);
    let child;
    if (format.type === 'image') {
        const bitmap = await createImageBitmap(new Blob([bytes], { type: format.mime }));
        try {
            signal.throwIfAborted();
            if (!safeSize(bitmap.width, bitmap.height)) throw new Error('Das Bild ist zu groß für die Vorschau.');
            const scale = displayScale(bitmap, 1);
            child = canvasFor(container, { width: bitmap.width * scale, height: bitmap.height * scale }, 'image', 'Bildvorschau');
            child.getContext('2d').drawImage(bitmap, 0, 0, child.width, child.height);
        } finally { bitmap.close(); }
    } else {
        child = container.ownerDocument.createElement('pre');
        child.className = 'attachment-preview-text';
        child.textContent = format.text;
    }
    container.replaceChildren(child);
    signal.addEventListener('abort', () => child.remove(), { once: true });
    return { pageCount: 1, async showPage(number) {
        signal.throwIfAborted();
        if (number !== 1) throw new RangeError('Ungültige Seitenzahl.');
    } };
}
