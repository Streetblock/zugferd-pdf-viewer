import { crc32, inspectSpreadsheet } from './hybrid-spreadsheets.mjs';

// §6.4 covers Filespec payloads, independently of BG-24 in the CII.
// Establish the format from bytes before considering any MIME declaration.
// These checks identify a format. They do not certify its internal contents.
const types = {
    pdf: ['application/pdf'], txt: ['text/plain'], csv: ['text/csv'],
    gif: ['image/gif'], tiff: ['image/tiff'], jpg: ['image/jpeg'],
    xml: ['application/xml', 'text/xml'], json: ['application/json'],
    xls: ['application/vnd.ms-excel'],
    xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ods: ['application/vnd.oasis.opendocument.spreadsheet'],
    // §6.4 calls the EDI file TXT. RFC 1767 also registers its own type.
    edifact: ['text/plain', 'application/edifact'],
};
const decoder = new TextDecoder('latin1');
const ascii = (bytes, start, end) => decoder.decode(bytes.subarray(start, end));

function pdf(bytes) {
    const tail = ascii(bytes, -2048);
    const match = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
    if (!match) return false;
    const offset = Number(match[1]);
    return offset > 0 && offset < bytes.length &&
        /^(?:xref\b|\d+\s+\d+\s+obj\b)/.test(ascii(bytes, offset, offset + 64));
}

function jpeg(bytes) {
    if (bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return false;
    let frame = false;
    for (let i = 2; i + 4 < bytes.length;) {
        if (bytes[i++] !== 0xff) return false;
        while (bytes[i] === 0xff) i++;
        const marker = bytes[i++];
        const length = bytes[i] * 256 + bytes[i + 1];
        if (length < 2 || i + length > bytes.length - 2) return false;
        if (marker === 0xda) return frame && length >= 6 && i + length < bytes.length - 2;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
            frame = length >= 11 && !!(bytes[i + 5] || bytes[i + 6]);
        }
        i += length;
    }
    return false;
}

function tiff(bytes, little) {
    if (bytes.length < 10) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const start = view.getUint32(4, little);
    if (start < 8 || start + 2 > bytes.length) return false;
    const count = view.getUint16(start, little);
    if (start + 6 + count * 12 > bytes.length) return false;
    const tags = new Set();
    for (let i = 0; i < count; i++) tags.add(view.getUint16(start + 2 + i * 12, little));
    return tags.has(256) && tags.has(257) && (tags.has(273) || tags.has(324));
}

// PNG §§5, 10 and 11.2. Check the critical chunks and all CRCs without
// inflating the image. Even a valid stream header does not prove pixel data.
const pngDepths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
function png(bytes) {
    if (bytes.length < 33) return false;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const depth = bytes[24], color = bytes[25];
    if (view.getInt32(16) <= 0 || view.getInt32(20) <= 0 || !pngDepths[color]?.includes(depth)
        || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] > 1) return false;
    let palette = false, previous, dataLength = null, zlib = 0;
    for (let i = 8; i + 12 <= bytes.length;) {
        const length = view.getUint32(i), end = i + 8 + length;
        if (length > 0x7fffffff || end + 4 > bytes.length) return false;
        const type = ascii(bytes, i + 4, i + 8);
        if (!/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(type)
            || crc32(bytes.subarray(i + 4, end)) !== view.getUint32(end)) return false;
        if (i === 8) {
            if (type !== 'IHDR' || length !== 13) return false;
        } else if (type === 'PLTE') {
            if (palette || dataLength !== null || color === 0 || color === 4
                || !length || length % 3 || length > 768 || color === 3 && length > 3 * (1 << depth)) return false;
            palette = true;
        } else if (type === 'IDAT') {
            if (color === 3 && !palette || dataLength !== null && previous !== 'IDAT') return false;
            dataLength ??= 0;
            // Even the two-byte zlib header may span multiple IDAT chunks.
            for (let j = 0; j < length && dataLength + j < 2; j++) zlib = (zlib << 8) | bytes[i + 8 + j];
            dataLength += length;
        } else if (type === 'IEND') {
            // RFC 1950: DEFLATE, window at most 32 KiB, no preset dictionary.
            const method = zlib >>> 8;
            return length === 0 && end + 4 === bytes.length && dataLength >= 8
                && (method & 15) === 8 && (method >>> 4) <= 7 && !(zlib & 32) && zlib % 31 === 0;
        } else if (type[0] <= 'Z') return false; // Duplicate IHDR or unrecognized critical chunk.
        previous = type;
        i = end + 4;
    }
    return false;
}

function gif(bytes) {
    if (bytes.length < 25 || !bytes.subarray(6, 8).some(Boolean) || !bytes.subarray(8, 10).some(Boolean)) return false;
    let i = 13 + (bytes[10] & 128 ? 6 << (bytes[10] & 7) : 0);
    let image = false;
    while (i < bytes.length) {
        const marker = bytes[i++];
        if (marker === 0x3b) return image && i === bytes.length;
        if (marker === 0x21) i++; // extension label
        else if (marker === 0x2c) {
            const packed = bytes[i + 8];
            i += 10 + (packed & 128 ? 6 << (packed & 7) : 0); // descriptor, palette, LZW code size
            if (!bytes[i]) return false;
            image = true;
        } else return false;
        while (bytes[i]) i += 1 + bytes[i];
        i++;
    }
    return false;
}

// Only an INVOIC message denotes an invoice. Respect service characters
// from UNA and skip released segment terminators inside text fields.
function edifact(text) {
    let i = 0, component = ':', field = '+', release = '?', end = "'";
    if (text.startsWith('UNA')) {
        if (text.length < 9) return null;
        component = text[3]; field = text[4]; release = text[6]; end = text[8];
        i = 9;
    }
    let edi = false;
    while (i < text.length) {
        while (i < text.length && /\s/.test(text[i])) i++;
        const tag = text.slice(i, i + 3);
        if (!edi && !['UNB', 'UNG', 'UNH'].includes(tag)) return null;
        if (tag === 'UNH' && text[i + 3] === field) {
            let ref = i + 4, length = 0;
            while (ref < text.length && text[ref] !== field && text[ref] !== end && length < 14) {
                if (text[ref] === release) ref++;
                ref++; length++;
            }
            if (length && text[ref] === field && text.slice(ref + 1, ref + 7) === 'INVOIC'
                && [component, field, end].includes(text[ref + 7])) return 'invoice';
        }
        if (text[i + 3] === field && ['UNB', 'UNG', 'UNH'].includes(tag)) edi = true;
        if (!edi) return null;
        while (i < text.length) {
            const ch = text[i++];
            if (ch === end) break;
            if (ch === release) i++;
        }
    }
    return edi ? 'other' : null;
}

// A single string can be plain text or one CSV field. Require evidence
// of tabular structure before confirming CSV, including quoted fields.
function tabular(text, delimiter) {
    let columns = 0, fields = 1, rows = 0, quoted = false, closed = false, start = true;
    for (let i = 0; i <= text.length; i++) {
        const ch = text[i];
        if (quoted) {
            if (ch === '"') {
                if (text[i + 1] === '"') i++;
                else { quoted = false; closed = true; }
            }
        } else if (ch === delimiter) {
            fields++; start = true; closed = false;
        } else if (ch === '\r' || ch === '\n' || ch === undefined) {
            if (ch === undefined && start && fields === 1) break;
            if (columns && columns !== fields) return false;
            columns = fields;
            rows++; fields = 1; start = true; closed = false;
            if (ch === '\r' && text[i + 1] === '\n') i++;
        } else if (closed || ch === '"' && !start) return false;
        else { quoted = ch === '"'; start = false; }
    }
    return !quoted && columns > 1 && rows > 0 ? rows : 0;
}

export async function inspectFormat(bytes, content, parseXml) {
    const head = ascii(bytes, 0, 32);
    if (/^%PDF-\d\.\d[\r\n]/.test(head)) return pdf(bytes) ? 'pdf' : 'unknown';
    if (/^GIF8[79]a/.test(head)) return gif(bytes) ? 'gif' : 'unknown';
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpeg(bytes) ? 'jpg' : 'unknown';
    if (/^(II\*\0|MM\0\*)/.test(head)) return tiff(bytes, head[0] === 'I') ? 'tiff' : 'unknown';
    if (bytes[0] === 0x89 && head.startsWith('PNG\r\n\x1a\n', 1)) return png(bytes) ? 'png' : 'unsupported';
    if (/^AC10\d{2}\0/.test(head)) return 'dwg';
    if (/^(?:RIFF....WEBP|Rar!|7z\xbc|%![ \w-]*PS|\{\\rtf\d|MZ[\x90\0]|\x7fELF)/.test(head)) return 'unsupported';
    const sheet = await inspectSpreadsheet(bytes, parseXml);
    if (sheet) return sheet;
    if (content == null && /^(?:UNA|UNB|UNG|UNH)/.test(head)) content = decoder.decode(bytes);
    if (!content || /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(content)) return 'unknown';
    const text = content.trim();
    if (!text) return 'unknown';
    const edi = edifact(text);
    if (edi) return edi === 'invoice' ? 'invoic' : 'edifact';
    if (/^<(?:!doctype\s+html|html\b)/i.test(text)) return 'unsupported';
    if (text.startsWith('<')) return 'unknown'; // XML not accepted by the safe parser
    if (/^[{["\dtfn-]/.test(text)) {
        try {
            const value = JSON.parse(text);
            return value && typeof value === 'object' ? 'json' : 'scalar';
        } catch { /* ordinary text can start with one of these characters */ }
    }
    const rows = tabular(text, ',') || tabular(text, ';');
    return rows > 1 ? 'csv' : rows ? 'row' : 'txt';
}

export function formatEvidence(format, { key, stream }) {
    const mime = stream?.subtype?.type === 'name' ? stream.subtype.value : null;
    const [type, ...parameters] = mime?.toLowerCase().split(';').map(part => part.trim()) ?? [];
    // Disambiguate overlapping text formats only after examining the payload.
    if (format === 'scalar') format = type === 'application/json' ? 'json' : 'txt';
    if (format === 'row') format = type === 'text/csv' ? 'csv' : 'txt';
    if (format === 'invoic') format = 'edifact';
    let status;
    if (!stream?.bytes) status = 'unknown';
    else if (!type || ['unsupported', 'dwg', 'png'].includes(format)) status = 'fail';
    else if (format === 'unknown') status = 'unknown';
    else if (format === 'txt' && type === 'text/csv' || format === 'csv' && type === 'text/plain') status = 'unknown';
    else status = types[format]?.includes(type) ? 'pass' : 'fail';
    // The PDF/A syntax check is separate. Do not silently ignore unverified
    // parameters, or treat a matching media type as a proven mismatch.
    if (status === 'pass' && parameters.length) {
        status = 'unknown';
        if (parameters.length === 1 && /^(?:text\/|application\/xml$)/.test(type)
            && /^charset\s*=\s*(?:utf-8|"utf-8")$/.test(parameters[0])) {
            try {
                new TextDecoder('utf-8', { fatal: true }).decode(stream.bytes);
                status = 'pass';
            } catch { status = 'fail'; }
        }
    }
    return { key, format, mime, status };
}
