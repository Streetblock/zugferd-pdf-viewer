const HEADER_RULES = [['6.6.2.1-2', 'bytes'], ['6.6.2.1-3', 'encoding']];
const MAX_PROLOG_BYTES = 64 * 1024;
const METADATA_LOCATION = 'XMP-Metadatenströme';

function decodeProlog(bytes) {
    const [a, b, c, d] = bytes.subarray(0, 4);
    // UTF-32 is not exposed by TextDecoder. Avoid mistaking its LE BOM for UTF-16.
    if ((a === 0 && b === 0 && ((c === 0xfe && d === 0xff) || (c === 0 && d === 0x3c))) ||
        ((a === 0xff && b === 0xfe || a === 0x3c && b === 0) && c === 0 && d === 0)) return null;
    let encoding = 'utf-8';
    if (a === 0xff && b === 0xfe || a === 0x3c && b === 0) encoding = 'utf-16le';
    if (a === 0xfe && b === 0xff || a === 0 && b === 0x3c) encoding = 'utf-16be';
    return new TextDecoder(encoding).decode(bytes.subarray(0, MAX_PROLOG_BYTES));
}

function readAttributes(text) {
    // A processing instruction contains text. The XMP wrapper assigns that
    // text an attribute syntax independent of the RDF/XML inside the packet.
    const attributes = new Set();
    const attribute = /[ \t\r\n]+([^ \t\r\n"'=<>?]+)[ \t\r\n]*=[ \t\r\n]*(?:"[^"]*"|'[^']*')/y;
    while (true) {
        const start = attribute.lastIndex;
        const match = attribute.exec(text);
        if (!match) return /^[ \t\r\n]*$/.test(text.slice(start)) ? attributes : null;
        attributes.add(match[1]);
    }
}

function inspectProlog(bytes) {
    const text = bytes instanceof Uint8Array && decodeProlog(bytes);
    const forbidden = new Set();
    if (!text) return { complete: false, forbidden };
    const space = /[ \t\r\n]*/y;
    const startElement = /<[A-Za-z_:\p{L}]/uy;
    const instruction = /<\?([^ \t\r\n?]+)([ \t\r\n][\s\S]*)?$/;
    let offset = 0;
    let sawHeader = false;
    let complete = true;
    while (offset < text.length) {
        space.lastIndex = offset;
        space.exec(text);
        offset = space.lastIndex;
        if (text.startsWith('<!--', offset)) {
            const end = text.indexOf('-->', offset + 4);
            if (end === -1) break;
            offset = end + 3;
        } else if (text.startsWith('<?', offset)) {
            const end = text.indexOf('?>', offset + 2);
            if (end === -1) break;
            const match = instruction.exec(text.slice(offset, end));
            if (!match) break;
            if (match[1] === 'xpacket') {
                const attributes = readAttributes(match[2] ?? '');
                if (!attributes || attributes.has('end') || sawHeader) complete = false;
                sawHeader = true;
                if (attributes && !attributes.has('end')) {
                    for (const [, name] of HEADER_RULES) if (attributes.has(name)) forbidden.add(name);
                }
            }
            offset = end + 2;
        } else {
            // Stop at the root element. Comments, values and trailer PIs
            // cannot supply attributes for the XMP packet header.
            startElement.lastIndex = offset;
            return { complete: complete && startElement.test(text), forbidden };
        }
    }
    return { complete: false, forbidden };
}

export function inspectXmpPacketHeaders(packets, complete = false) {
    const failures = new Map();
    let unreadable = null;
    for (const { path, bytes } of packets) {
        const result = inspectProlog(bytes);
        const location = path ?? METADATA_LOCATION;
        if (!result.complete) unreadable ??= location;
        for (const name of result.forbidden) if (!failures.has(name)) failures.set(name, location);
    }
    return HEADER_RULES.map(([id, name]) => {
        if (failures.has(name)) return {
            id, status: 'fail', location: failures.get(name),
            detail: `Das Attribut ${name} ist im Kopf des XMP-Pakets unzulässig.`,
        };
        if (!complete || unreadable !== null) return {
            id, status: 'unknown', location: unreadable ?? METADATA_LOCATION,
            detail: 'Die Köpfe der XMP-Pakete konnten nicht vollständig geprüft werden.',
        };
        return { id, status: packets.length ? 'pass' : 'not-applicable', location: METADATA_LOCATION };
    });
}
