import { inspectPdfAXmp } from './pdfa-xmp.mjs';
import { inspectXmpRdf } from './pdfa-xmp-rdf.mjs';

const SERIALIZATION = '6.6.2.1-4';
const ENCODING = '6.6.2.1-5';
const METADATA_LOCATION = 'XMP-Metadatenströme';
const MAX_DECLARATION_BYTES = 64 * 1024;
const DECLARATION_START = /^<\?xml(?=[ \t\r\n])/;
const XML_DECLARATION = /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(['"])(1\.[0-9]+)\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(['"])([A-Za-z][A-Za-z0-9._-]*)\3)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(['"])(yes|no)\5)?[ \t\r\n]*\?>/;
const XML_PARSER_ERROR_NS = 'http://www.mozilla.org/newlayout/xml/parsererror.xml';
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const XML_RESOURCE_LIMIT = /excessive depth|resource limit|out of memory/i;

function unicodeSignature(bytes) {
    const [a, b, c, d] = bytes.subarray(0, 4);
    if (a === 0xef && b === 0xbb && c === 0xbf) return 'utf-8';
    if ((a === 0xff && b === 0xfe && c === 0 && d === 0) || (a === 0x3c && b === 0 && c === 0 && d === 0)) return 'utf-32le';
    if (a === 0 && b === 0 && ((c === 0xfe && d === 0xff) || (c === 0 && d === 0x3c))) return 'utf-32be';
    if ((a === 0 && b === 0 && c === 0xff && d === 0xfe) || (a === 0xfe && b === 0xff && c === 0 && d === 0)) return 'ucs-4';
    if ((a === 0xff && b === 0xfe) || (a === 0x3c && b === 0)) return 'utf-16le';
    if ((a === 0xfe && b === 0xff) || (a === 0 && b === 0x3c)) return 'utf-16be';
    return null;
}

function declarationEncoding(text) {
    const name = XML_DECLARATION.exec(text)?.[4]?.toLowerCase();
    return name === 'utf8' ? 'utf-8' : name;
}

function decodeLatin1(bytes) {
    const chunks = [];
    for (let offset = 0; offset < bytes.length; offset += 8192) {
        chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
    }
    return chunks.join('');
}

function decodePacket(bytes) {
    const signature = unicodeSignature(bytes);
    let encoding = signature;
    if (!encoding) {
        const prefix = new TextDecoder('ascii').decode(bytes.subarray(0, MAX_DECLARATION_BYTES));
        if (bytes.length > MAX_DECLARATION_BYTES && DECLARATION_START.test(prefix) && !prefix.includes('?>')) {
            return { problem: 'Die XML-Deklaration überschreitet die Prüfgrenze.', status: 'unknown' };
        }
        encoding = declarationEncoding(prefix) ?? 'utf-8';
    }
    const utf8 = encoding === 'utf-8';
    let text;
    try {
        if (!signature && /^utf-(?:16|32)(?:le|be)?$/.test(encoding)) {
            return { utf8, problem: 'XML-Deklaration und Bytefolge verwenden verschiedene Kodierungen.', status: 'fail' };
        }
        if (['iso-8859-1', 'latin1'].includes(encoding)) text = decodeLatin1(bytes);
        else if (['ascii', 'us-ascii'].includes(encoding)) {
            if (bytes.some(byte => byte > 0x7f)) throw new TypeError('Invalid ASCII sequence');
            text = decodeLatin1(bytes);
        } else if (['utf-8', 'utf-16le', 'utf-16be', 'windows-1252'].includes(encoding)) {
            text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
        } else {
            return { utf8, problem: 'Die XML-Kodierung kann in dieser Prüfung nicht dekodiert werden.', status: 'unknown' };
        }
    } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        return { utf8: false, problem: 'Ungültige Bytefolge für die XML-Kodierung.', status: 'fail' };
    }
    const declared = declarationEncoding(text);
    if (signature && declared && declared !== signature && !(declared === 'utf-16' && signature.startsWith('utf-16'))) {
        return { utf8: false, problem: 'XML-Deklaration und Bytefolge verwenden verschiedene Kodierungen.', status: 'fail' };
    }
    if (signature?.startsWith('utf-16') && declared !== signature && (bytes[0] === 0x3c || bytes[0] === 0)) {
        return { utf8: false, problem: 'Die Byteordnungsmarke für UTF-16 ohne explizite Byte-Reihenfolge fehlt.', status: 'fail' };
    }
    const version = XML_DECLARATION.exec(text)?.[2];
    if (version && version !== '1.0') {
        return { utf8, problem: 'Die XMP-Serialisierung erfordert XML 1.0.', status: 'fail' };
    }
    return { text, utf8 };
}

class XmpXmlError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

function decodeXml(bytes) {
    let encoding = 'utf-8';
    if ((bytes[0] === 255 && bytes[1] === 254) || (bytes[0] === 60 && bytes[1] === 0)) encoding = 'utf-16le';
    else if ((bytes[0] === 254 && bytes[1] === 255) || (bytes[0] === 0 && bytes[1] === 60)) encoding = 'utf-16be';
    else {
        const header = new TextDecoder('ascii').decode(bytes.subarray(0, 200));
        encoding = header.match(/<\?xml[^>]*encoding\s*=\s*["']([^"']+)/i)?.[1] || encoding;
    }
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
}

// Expose just the DOM fields consumed by the shared rule engine, without a DOM dependency in Node.
function xmlElement(node, lib) {
    const attributes = node.attrs.map(attr => ({
        namespaceURI: attr.namespaceUri || null,
        localName: attr.name,
        prefix: attr.namespacePrefix || null,
        nodeType: 2,
        value: attr.value,
        textContent: attr.value,
    }));
    let childNodes;
    return {
        nodeType: 1,
        localName: node.name,
        namespaceURI: node.namespaceUri || null,
        prefix: node.namespacePrefix || null,
        attributes,
        get textContent() { return node.content; },
        get childNodes() {
            if (!childNodes) {
                childNodes = [];
                for (let child = node.firstChild; child; child = child.next) {
                    if (child instanceof lib.XmlElement) childNodes.push(xmlElement(child, lib));
                    else if (child instanceof lib.XmlText) childNodes.push({ nodeType: 3, textContent: child.content });
                    else if (child instanceof lib.XmlCData) childNodes.push({ nodeType: 4, textContent: child.content });
                    else if (child instanceof lib.XmlComment) childNodes.push({ nodeType: 8, textContent: child.content });
                    else childNodes.push({ nodeType: 7, textContent: child.content });
                }
            }
            return childNodes;
        },
        get children() { return this.childNodes.filter(child => child.nodeType === 1); },
        getAttributeNS(ns, name) {
            return attributes.find(attr => attr.namespaceURI === (ns || null) && attr.localName === name)?.value ?? null;
        },
        hasAttributeNS(ns, name) { return this.getAttributeNS(ns, name) !== null; },
    };
}

async function withXmpDocument(xml, inspect) {
    // Only actual declarations are excluded. Comments, CDATA and processing
    // instructions can mention their spelling without declaring anything.
    const markup = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|(<!(?:DOCTYPE|ENTITY)\b)/gi;
    for (const match of xml.matchAll(markup)) {
        if (match[1]) throw new XmpXmlError('XMP mit DTD oder Entitätsdeklaration wird nicht verarbeitet.', 'unknown');
    }
    if (typeof DOMParser === 'function') {
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        // Firefox produces a parser-error element. Chromium can insert an
        // XHTML diagnostic into the partial document instead.
        const error = doc.getElementsByTagNameNS(XML_PARSER_ERROR_NS, 'parsererror')[0]
            ?? Array.from(doc.getElementsByTagNameNS(HTML_NS, 'parsererror')).find(element =>
                element.firstElementChild?.localName === 'h3' && element.style?.whiteSpace === 'pre');
        if (error) throw new XmpXmlError('XMP lässt sich nicht als wohlgeformtes XML lesen.',
            XML_RESOURCE_LIMIT.test(error.textContent) ? 'unknown' : 'fail');
        return inspect(doc);
    }

    const lib = await import('libxml2-wasm');
    let doc;
    try {
        doc = lib.XmlDocument.fromBuffer(new TextEncoder().encode(xml), {
            encoding: 'utf-8',
            option: lib.ParseOption.XML_PARSE_NONET | lib.ParseOption.XML_PARSE_NO_XXE,
        });
    } catch (error) {
        if (!(error instanceof lib.XmlParseError)) throw error;
        throw new XmpXmlError('XMP lässt sich nicht als wohlgeformtes XML lesen.',
            XML_RESOURCE_LIMIT.test(error.message) ? 'unknown' : 'fail');
    }
    try {
        if (doc.dtd || doc.warnings?.length) throw new XmpXmlError('XMP ist nicht sicher als XML lesbar.', 'unknown');
        return inspect({ documentElement: doc.root && xmlElement(doc.root, lib) });
    } finally {
        doc.dispose();
    }
}

export async function inspectXmpBytes(bytes, profile) {
    return withXmpDocument(decodeXml(bytes), doc => inspectPdfAXmp(doc, profile));
}

export async function inspectXmpSerialization({ packets = [], complete = false } = {}) {
    const findings = new Map();
    const severity = { pass: 0, unknown: 1, fail: 2 };
    const note = (id, status, location, detail) => {
        if (!findings.has(id) || severity[status] > severity[findings.get(id).status]) {
            findings.set(id, { id, status, location, detail });
        }
    };
    for (const { path, bytes } of packets) {
        let decoded;
        let serialization;
        try {
            decoded = decodePacket(bytes);
            serialization = decoded.problem ? { status: decoded.status, detail: decoded.problem }
                : await withXmpDocument(decoded.text, inspectXmpRdf);
        } catch (error) {
            serialization = error instanceof XmpXmlError ? { status: error.status, detail: error.message }
                : { status: 'unknown', detail: 'Die XMP-Serialisierung konnte nicht vollständig geprüft werden.' };
        }
        note(SERIALIZATION, serialization.status, path, serialization.detail);
        if (decoded?.utf8 === false) {
            note(ENCODING, 'fail', path, 'Das Paket enthält eine unzulässige Bytefolge oder weist eine andere Kodierung als UTF-8 aus.');
        } else if (decoded?.utf8 === true && (serialization.status === 'pass' || serialization.readableGraphs)) {
            note(ENCODING, 'pass', path, 'Das lesbare XMP-Paket ist als UTF-8 kodiert.');
        } else if (decoded?.utf8 === true && typeof decoded.text === 'string' && serialization.status === 'fail') {
            note(ENCODING, 'unknown', path, 'Die Bytes dieses Pakets sind gültiges UTF-8. Die XMP-Serialisierung ist fehlerhaft.');
        } else {
            note(ENCODING, 'unknown', path, 'Die UTF-8-Kodierung eines lesbaren XMP-Pakets lässt sich nicht bestätigen.');
        }
    }
    for (const id of [SERIALIZATION, ENCODING]) {
        if (!complete) note(id, 'unknown', METADATA_LOCATION, 'Die Metadatenströme konnten nicht vollständig geprüft werden.');
        else if (!findings.has(id)) findings.set(id, { id, status: 'not-applicable', location: METADATA_LOCATION });
    }
    return [...findings.values()];
}
