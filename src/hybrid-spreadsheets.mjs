// Format recognition for BR-HYBRID-19, not a document validator. Never extract
// files, follow external relationships, or run spreadsheet formulas/macros.
const utf8 = new TextDecoder('utf-8', { fatal: true });
const maxPart = 1024 * 1024;
const ods = 'application/vnd.oasis.opendocument.spreadsheet';
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';

function requireStructure(condition) {
    if (!condition) throw new Error('Uncertain spreadsheet structure');
}

function reader(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { u16: i => view.getUint16(i, true), u32: i => view.getUint32(i, true) };
}

async function inflate(bytes, size) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const output = new Uint8Array(size);
    const input = stream.getReader();
    let used = 0;
    try {
        while (true) {
            const { done, value } = await input.read();
            if (done) break;
            output.set(value, used); // Reject any expansion beyond the bounded declared size.
            used += value.length;
        }
        requireStructure(used === size);
        return output;
    } finally { await input.cancel(); }
}

// ZIP members and PNG chunks use the same CRC-32 polynomial.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    return value;
});

export function crc32(bytes) {
    let crc = -1;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return ~crc >>> 0;
}

// ZIP APPNOTE §4.3. Trust neither detached local headers nor just the
// central directory. ZIP64, split archives and encrypted parts stay open.
function zipDirectory(bytes) {
    const { u16, u32 } = reader(bytes);
    const end = bytes.length - 22;
    let e = end;
    while (e >= 0 && e >= end - 65535 && !(u32(e) === 0x06054b50 && e + u16(e + 20) === end)) e--;
    requireStructure(e >= 0 && e >= end - 65535 && u32(e + 4) === 0);
    const count = u16(e + 10), start = u32(e + 16);
    requireStructure(count === u16(e + 8) && count <= 4096 && start + u32(e + 12) === e);
    const parts = new Map();
    let p = start;
    for (let i = 0; i < count; i++) {
        requireStructure(u32(p) === 0x02014b50 && u16(p + 34) === 0);
        const length = u16(p + 28), local = u32(p + 42), flags = u16(p + 8), method = u16(p + 10);
        const crc = u32(p + 16), compressed = u32(p + 20), size = u32(p + 24);
        requireStructure(length > 0 && length <= 1024 && !(flags & 0x41) && u32(local) === 0x04034b50);
        requireStructure(u16(local + 6) === flags && u16(local + 8) === method && u16(local + 26) === length);
        const name = utf8.decode(bytes.subarray(p + 46, p + 46 + length));
        requireStructure(!parts.has(name) && !name.includes('\0'));
        requireStructure(name === utf8.decode(bytes.subarray(local + 30, local + 30 + length)));
        if (!(flags & 8)) requireStructure(u32(local + 14) === crc && u32(local + 18) === compressed && u32(local + 22) === size);
        const data = local + 30 + length + u16(local + 28);
        requireStructure(data + compressed <= start);
        parts.set(name, { local, data, method, size, compressed, crc });
        p += 46 + length + u16(p + 30) + u16(p + 32);
    }
    requireStructure(p === e);
    let previousEnd = 0;
    for (const part of [...parts.values()].sort((a, b) => a.local - b.local)) {
        requireStructure(part.local >= previousEnd);
        previousEnd = part.data + part.compressed;
    }
    return parts;
}

const asciiLower = value => value.replace(/[A-Z]/g, ch => ch.toLowerCase());

// ECMA-376-2 §§7.2.3.2 and 7.2.3.5. Resolve the effective type of each
// actual part. A workbook type may be the default for .xml while styles,
// sheets and other XML parts have their own overrides.
function workbookPart(types, parts) {
    const defaults = new Map(), overrides = new Map();
    for (const el of types.children) {
        if (el.namespaceURI !== types.namespaceURI || !['Default', 'Override'].includes(el.localName)) continue;
        const override = el.localName === 'Override';
        const entries = override ? overrides : defaults;
        const key = asciiLower(el.getAttribute(override ? 'PartName' : 'Extension') || '');
        const type = asciiLower(el.getAttribute('ContentType') || '');
        requireStructure(key && type && !entries.has(key) && (!override || key.startsWith('/')));
        entries.set(key, type);
    }
    const workbooks = [];
    const conflicts = type => /macroenabled|vbaproject|wordprocessingml.*\.main|presentationml.*\.main/.test(type);
    const conflictingDefaults = new Set([...defaults.values()].filter(conflicts));
    let conflicting = [...overrides.values()].some(conflicts);
    for (const name of parts.keys()) {
        if (name === '[Content_Types].xml' || name.endsWith('/')) continue;
        const part = asciiLower('/' + name);
        const extension = /\.([^./]+)$/.exec(part)?.[1];
        const type = overrides.get(part) ?? defaults.get(extension);
        if (type === xlsx) workbooks.push(name);
        else if (conflictingDefaults.has(type)) conflicting = true;
    }
    // An override for an absent workbook must not prove a different package.
    requireStructure(workbooks.length <= 1);
    for (const [part, type] of overrides) {
        if (type === xlsx) requireStructure(workbooks.length && asciiLower('/' + workbooks[0]) === part);
    }
    if (!workbooks.length) return null;
    requireStructure(!conflicting);
    return workbooks[0];
}

async function inspectZip(bytes, parseXml) {
    const parts = zipDirectory(bytes);
    async function read(name) {
        const { method, size, data, compressed, crc } = parts.get(name);
        requireStructure(size <= maxPart && compressed <= maxPart && (method === 0 || method === 8));
        const raw = bytes.subarray(data, data + compressed);
        const payload = method === 0 ? raw : await inflate(raw, size);
        requireStructure(payload.length === size && crc32(payload) === crc);
        return utf8.decode(payload);
    }
    async function root(name) {
        const text = await read(name);
        requireStructure(!/<!DOCTYPE|<!ENTITY/.test(text));
        const doc = parseXml ? parseXml(text) : new DOMParser().parseFromString(text, 'application/xml');
        requireStructure(!doc.doctype && !doc.querySelector('parsererror'));
        return doc.documentElement;
    }
    if (parts.has('mimetype')) {
        requireStructure(!parts.has('[Content_Types].xml'));
        if ((await read('mimetype')) !== ods) return 'unsupported';
        const mime = parts.get('mimetype');
        requireStructure(mime.local === 0 && mime.method === 0);
        const manifest = await root('META-INF/manifest.xml');
        const manifestNs = 'urn:oasis:names:tc:opendocument:xmlns:manifest:1.0';
        requireStructure(manifest.localName === 'manifest' && manifest.namespaceURI === manifestNs);
        const entries = [...manifest.getElementsByTagNameNS(manifestNs, 'file-entry')]
            .filter(el => el.getAttributeNS(manifestNs, 'full-path') === '/');
        requireStructure(entries.length === 1 && entries[0].getAttributeNS(manifestNs, 'media-type') === ods);
        const content = await root('content.xml');
        const ns = 'urn:oasis:names:tc:opendocument:xmlns:office:1.0';
        requireStructure(content.namespaceURI === ns && content.localName === 'document-content');
        const body = [...content.children].find(el => el.namespaceURI === ns && el.localName === 'body');
        requireStructure(body && [...body.children].some(el => el.namespaceURI === ns && el.localName === 'spreadsheet'));
        return 'ods';
    }
    if (!parts.has('[Content_Types].xml')) {
        return parts.has('xl/workbook.xml') || parts.has('content.xml') ? 'unknown' : 'unsupported';
    }
    const types = await root('[Content_Types].xml');
    requireStructure(types.localName === 'Types' && types.namespaceURI === 'http://schemas.openxmlformats.org/package/2006/content-types');
    const part = workbookPart(types, parts);
    if (!part) return 'unsupported';
    const rels = await root('_rels/.rels');
    requireStructure(rels.localName === 'Relationships' && rels.namespaceURI === 'http://schemas.openxmlformats.org/package/2006/relationships');
    const targets = [...rels.children].filter(el => el.namespaceURI === rels.namespaceURI && el.localName === 'Relationship'
        && ['http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
            'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument'].includes(el.getAttribute('Type')));
    requireStructure(targets.length === 1 && [null, 'Internal'].includes(targets[0].getAttribute('TargetMode'))
        && asciiLower((targets[0].getAttribute('Target') || '').replace(/^\//, '')) === asciiLower(part));
    const workbook = await root(part);
    const ns = workbook.namespaceURI;
    requireStructure(workbook.localName === 'workbook' && ['http://schemas.openxmlformats.org/spreadsheetml/2006/main',
        'http://purl.oclc.org/ooxml/spreadsheetml/main'].includes(ns));
    requireStructure(workbook.getElementsByTagNameNS(ns, 'sheet').length > 0);
    return 'xlsx';
}

// MS-CFB §§2.2–2.6. Only inspect the root storage's directory tree. An XLS
// object embedded in Word must not make the entire Word file look like XLS.
function inspectCfb(bytes) {
    const { u16, u32 } = reader(bytes);
    const sectorSize = 2 ** u16(30), version = u16(26), fats = u32(44);
    requireStructure((version === 3 && sectorSize === 512) || (version === 4 && sectorSize === 4096));
    requireStructure(u16(28) === 0xfffe && bytes.length % sectorSize === 0 && u32(56) === 4096);
    requireStructure(fats > 0 && fats <= 109 && u32(72) === 0);
    const sector = id => {
        requireStructure((id + 2) * sectorSize <= bytes.length);
        return (id + 1) * sectorSize;
    };
    function next(id) {
        const table = Math.floor(id * 4 / sectorSize);
        requireStructure(table < fats);
        return u32(sector(u32(76 + 4 * table)) + id * 4 % sectorSize);
    }
    const dirs = [], seen = new Set();
    for (let id = u32(48); id !== 0xfffffffe; id = next(id)) {
        requireStructure(!seen.has(id) && dirs.length < 1024);
        dirs.push(sector(id));
        seen.add(id);
    }
    requireStructure(bytes[dirs[0] + 66] === 5);
    const pending = [u32(dirs[0] + 76)], visited = new Set();
    const decode = new TextDecoder('utf-16le', { fatal: true });
    let workbook;
    while (pending.length) {
        const id = pending.pop();
        if (id === 0xffffffff) continue;
        requireStructure(!visited.has(id) && id < dirs.length * sectorSize / 128 && visited.size < 4096);
        visited.add(id);
        const offset = dirs[Math.floor(id * 128 / sectorSize)] + id * 128 % sectorSize;
        pending.push(u32(offset + 68), u32(offset + 72));
        if (bytes[offset + 66] !== 2) continue;
        const length = u16(offset + 64);
        requireStructure(length >= 2 && length <= 64 && !(length % 2) && u16(offset + length - 2) === 0);
        const name = decode.decode(bytes.subarray(offset, offset + length - 2));
        if (name === 'EncryptedPackage') return 'unknown';
        if (name === 'WordDocument' || name === 'PowerPoint Document') return 'unsupported';
        if (name !== 'Workbook' && name !== 'Book') continue;
        requireStructure(!workbook);
        workbook = offset;
    }
    if (!workbook) return 'unknown';
    function chain(id, size) {
        requireStructure(size > 0 && size <= bytes.length);
        const offsets = [];
        for (let left = size; left > 0; left -= sectorSize) {
            requireStructure(!seen.has(id));
            seen.add(id);
            offsets.push(sector(id));
            id = next(id);
        }
        requireStructure(id === 0xfffffffe);
        return offsets;
    }
    const size = u32(workbook + 120), start = u32(workbook + 116);
    requireStructure(size >= 16 && !u32(workbook + 124));
    let bof;
    if (size >= 4096) {
        bof = chain(start, size)[0];
    } else {
        // Small workbooks use 64-byte sectors inside the root mini stream.
        const root = dirs[0], rootSize = u32(root + 120);
        requireStructure(u16(32) === 6 && !u32(root + 124));
        const pool = chain(u32(root + 116), rootSize);
        const fat = chain(u32(60), u32(64) * sectorSize);
        const mini = new Set();
        let id = start;
        for (let left = size; left > 0; left -= 64) {
            requireStructure(!mini.has(id) && (id + 1) * 64 <= rootSize && id * 4 < fat.length * sectorSize);
            mini.add(id);
            bof ??= pool[Math.floor(id * 64 / sectorSize)] + id * 64 % sectorSize;
            id = u32(fat[Math.floor(id * 4 / sectorSize)] + id * 4 % sectorSize);
        }
        requireStructure(id === 0xfffffffe);
    }
    // MS-XLS §2.4.21 BOF of a BIFF5/8 workbook globals substream.
    requireStructure(u16(bof) === 0x0809 && [8, 16].includes(u16(bof + 2))
        && [0x0500, 0x0600].includes(u16(bof + 4)) && u16(bof + 6) === 5);
    return 'xls';
}

export async function inspectSpreadsheet(bytes, parseXml) {
    if (bytes.length < 4) return null;
    const { u32 } = reader(bytes);
    try {
        if ([0x04034b50, 0x06054b50, 0x08074b50].includes(u32(0))) return await inspectZip(bytes, parseXml);
        if (u32(0) === 0xe011cfd0 && u32(4) === 0xe11ab1a1) return inspectCfb(bytes);
        return null;
    } catch {
        // Unsupported features and malformed or truncated structures cannot
        // supply a trustworthy format, even when the file extension looks right.
        return 'unknown';
    }
}
