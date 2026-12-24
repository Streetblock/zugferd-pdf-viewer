import { previewType, renderPreview } from './attachment-preview.mjs';
export { collectInvoiceAttachments } from './invoice-attachments.mjs';

const get = id => document.getElementById(id);
const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
};

const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
function size(bytes) {
    if (bytes < 1024) return bytes + ' Byte';
    if (bytes < 1024 * 1024) return number.format(bytes / 1024) + ' KiB';
    return number.format(bytes / (1024 * 1024)) + ' MiB';
}

// Treat names and MIME declarations as invoice data, never as paths, markup or
// navigation targets. Keep the original bytes even for unsupported file types.
export function downloadName(value) {
    const raw = value || '';
    let name = raw.slice(Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\')) + 1).normalize('NFC')
        .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff:*?"<>|]/gu, '_')
        .replace(/^[. ]+/, '');
    let end = name.length;
    while (end && (name[end - 1] === '.' || name[end - 1] === ' ')) end--;
    name = name.slice(0, end);
    if (!name) return 'Anlage.bin';
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = '_' + name;
    if (!/\.(?:pdf|txt|gif|tiff?|jpe?g|png|csv|xml|json|xls|xlsx|ods|edi)$/i.test(name)) name += '.bin';
    // Fit common filesystem limits without dropping the extension.
    if (name.length > 100 || new TextEncoder().encode(name).length > 240) {
        const head = Array.from(name.slice(0, 90)).slice(0, 43).join('');
        const tail = Array.from(name.slice(-34)).slice(-16).join('');
        name = head + '…' + tail;
    }
    return name;
}

function action(label, className, click) {
    const button = element('button', className, label);
    button.type = 'button';
    button.addEventListener('click', click);
    return button;
}

export class AttachmentView {
    constructor(download) {
        this.download = download;
        this.dialog = get('attachment-dialog');
        this.scroll = get('preview-scroll');
        get('preview-close').addEventListener('click', () => this.close());
        // Escape and native close requests must release the worker too. A close
        // event can arrive after the next preview has already opened.
        this.dialog.addEventListener('close', () => {
            if (!this.dialog.open) this.release();
        });
        get('preview-zoom').addEventListener('click', () => {
            const zoomed = this.scroll.classList.toggle('zoomed');
            get('preview-zoom').textContent = zoomed ? 'Einpassen' : 'Vergrößern';
        });
    }

    clear() {
        this.close();
        get('attachments').hidden = true;
        get('attachment-list').replaceChildren();
        get('attachment-count').textContent = '';
        get('attachment-issues').hidden = true;
        get('attachment-issues').textContent = '';
    }

    render({ files, issues }) {
        this.clear();
        if (!files.length && !issues.length) return;
        const list = get('attachment-list');
        for (const file of files) list.append(this.row(file));
        get('attachment-count').textContent = String(files.length);
        get('attachment-issues').textContent = issues.join('\n');
        get('attachment-issues').hidden = !issues.length;
        get('attachments').hidden = false;
    }

    row({ bytes, sources, sha256 }) {
        const name = downloadName(sources.find(s => s.filename)?.filename);
        const save = filename => this.download(new Blob([bytes], { type: 'application/octet-stream' }), filename);
        const type = previewType(bytes);
        const row = element('li', 'attachment-row');
        const info = element('div', 'attachment-info');
        const title = type ? action(name, 'attachment-open', () => this.open(name, bytes, () => save(name)))
            : element('strong', 'attachment-name', name);
        if (type) {
            title.setAttribute('aria-haspopup', 'dialog');
            title.title = 'Vorschau öffnen';
        }
        const meta = element('div', 'attachment-meta');
        for (const kind of ['pdf', 'xml']) {
            const count = sources.filter(s => s.kind === kind).length;
            if (count) meta.append(element('span', 'attachment-source', (count > 1 ? count + '× ' : '') + kind.toUpperCase()));
        }
        meta.append(element('span', '', size(bytes.length)));
        if (!type) meta.append(element('span', '', 'Keine Vorschau verfügbar'));
        info.append(title, meta);
        const button = action('Herunterladen', 'viewer-button attachment-download', () => save(name));
        button.setAttribute('aria-label', name + ' herunterladen');
        const details = element('details', 'attachment-details');
        details.append(element('summary', '', sources.length > 1 ? 'Herkunft · ' + sources.length + ' identische Einbettungen' : 'Herkunft'));
        for (const source of sources) {
            const original = downloadName(source.filename);
            const ref = [source.kind === 'pdf' ? 'PDF' : 'XML (BG-24)', source.reference, original,
                source.description === source.filename ? '' : source.description, source.mime].filter(Boolean).join(' · ');
            const item = element('div', 'attachment-origin');
            item.append(element('span', '', ref));
            if (original !== name) {
                item.append(action('Als ' + original + ' herunterladen', 'attachment-alias', () => save(original)));
            }
            details.append(item);
        }
        details.append(element('p', 'mono', 'SHA-256 · ' + sha256));
        row.append(info, button, details);
        return row;
    }

    close() {
        if (this.dialog.open) this.dialog.close();
        this.release();
    }

    release() {
        this.controller?.abort();
        this.controller = null;
        this.scroll.replaceChildren();
        this.scroll.classList.remove('zoomed');
        get('preview-title').textContent = '';
        get('preview-status').textContent = '';
        get('preview-pages').hidden = true;
        get('preview-zoom').hidden = true;
        get('preview-zoom').textContent = 'Vergrößern';
    }

    async open(name, bytes, save) {
        this.close();
        this.controller = new AbortController();
        const { signal } = this.controller;
        // A detached container cannot overwrite another attachment on late completion.
        const body = element('div', 'preview-body');
        this.scroll.replaceChildren(body);
        this.scroll.scrollTo(0, 0);
        const status = get('preview-status'), previous = get('preview-prev'), next = get('preview-next');
        get('preview-title').textContent = name;
        get('preview-download').addEventListener('click', save, { signal });
        status.textContent = 'Vorschau wird geladen …';
        this.dialog.showModal();
        const failed = () => {
            if (signal.aborted) return;
            body.replaceChildren();
            get('preview-pages').hidden = true;
            get('preview-zoom').hidden = true;
            status.textContent = 'Vorschau nicht möglich. Die Anlage kann weiterhin heruntergeladen werden.';
        };
        try {
            const preview = await renderPreview(bytes, body, signal);
            if (signal.aborted) return;
            let page = 1;
            const update = () => {
                const multiple = preview.pageCount > 1;
                status.textContent = multiple ? 'Seite ' + page + ' von ' + preview.pageCount : size(bytes.length);
                get('preview-pages').hidden = !multiple;
                previous.disabled = page <= 1;
                next.disabled = page >= preview.pageCount;
                get('preview-zoom').hidden = !body.querySelector('canvas');
                this.scroll.scrollTo(0, 0);
            };
            const go = async target => {
                previous.disabled = next.disabled = true;
                status.textContent = 'Seite wird geladen …';
                try {
                    await preview.showPage(target);
                    if (signal.aborted) return;
                    page = target;
                    update();
                } catch { failed(); }
            };
            previous.addEventListener('click', () => go(page - 1), { signal });
            next.addEventListener('click', () => go(page + 1), { signal });
            update();
        } catch { failed(); }
    }
}
