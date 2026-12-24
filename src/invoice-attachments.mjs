import { sha256 } from './pdfa-validation.mjs';

const CII = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const RAM = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const UBL = 'urn:oasis:names:specification:ubl:schema:xsd:';
const CAC = UBL + 'CommonAggregateComponents-2';
const CBC = UBL + 'CommonBasicComponents-2';
const MAX_XML_ATTACHMENTS = 512;
const MAX_ENCODED_CHARS = 20 * 1024 * 1024;

// Keep raw payloads separate from the serializable validation report. Filespec
// identity survives name collisions, repeated AF entries and shared streams.
export function pdfAttachmentPayloads(evidence, attachments, hashes) {
    const payloads = [];
    const metadata = new Map(attachments.files.map(item => [item.id, item]));
    for (const file of evidence.files) {
        if (file.id === attachments.primaryId) continue;
        const item = metadata.get(file.id);
        const distinct = new Map();
        for (const { key, stream } of file.embeddedFiles) {
            const bytes = stream?.bytes;
            if (!bytes) continue;
            const digest = hashes.get(bytes);
            if (!distinct.has(digest)) distinct.set(digest, { bytes, key, mime: stream.subtype?.type === 'name' ? stream.subtype.value : '' });
        }
        if (!item.readable) payloads.push({ issue: 'Ein PDF-Anhang konnte nicht vollständig gelesen werden.' });
        for (const [digest, { bytes, key, mime }] of distinct) {
            const reference = file.ref || file.id;
            payloads.push({ bytes, sha256: digest, source: {
                kind: 'pdf', filename: item.filename || item.nameTreeKeys[0] || '', mime,
                description: item.description || '', reference: distinct.size > 1 ? reference + ' /EF/' + key : reference,
            } });
        }
    }
    return payloads;
}

function* children(parent, ns, name) {
    for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
        if (child.namespaceURI === ns && child.localName === name) yield child;
    }
}

function scalar(node, name, ns = RAM) {
    let value;
    for (const element of children(node, ns, name)) {
        if (element.firstElementChild || value !== undefined) return '';
        value = element.textContent.trim();
    }
    return value || '';
}

// Only BG-24, BT-125. A BT-124 URI is never a request to fetch a file.
function attachment(binary, description, reference) {
    return { binary, source: { kind: 'xml', filename: binary.getAttribute('filename') || '',
        mime: binary.getAttribute('mimeCode') || '', description, reference } };
}

function* embeddedDocuments(doc) {
    const root = doc?.documentElement;
    if (['Invoice', 'CreditNote'].includes(root?.localName) && root.namespaceURI === UBL + root.localName + '-2') {
        for (const ref of children(root, CAC, 'AdditionalDocumentReference')) {
            // Typed references (e.g. 130 for an invoiced object) are not supporting documents.
            if (!children(ref, CBC, 'DocumentTypeCode').next().done) continue;
            const description = scalar(ref, 'DocumentDescription', CBC), reference = scalar(ref, 'ID', CBC);
            for (const container of children(ref, CAC, 'Attachment')) {
                for (const binary of children(container, CBC, 'EmbeddedDocumentBinaryObject')) {
                    yield attachment(binary, description, reference);
                }
            }
        }
        return;
    }
    if (root?.namespaceURI !== CII || root.localName !== 'CrossIndustryInvoice') return;
    for (const trade of children(root, CII, 'SupplyChainTradeTransaction')) {
        for (const agreement of children(trade, RAM, 'ApplicableHeaderTradeAgreement')) {
            for (const ref of children(agreement, RAM, 'AdditionalReferencedDocument')) {
                if (scalar(ref, 'TypeCode') !== '916') continue;
                const description = scalar(ref, 'Name'), reference = scalar(ref, 'IssuerAssignedID');
                for (const binary of children(ref, RAM, 'AttachmentBinaryObject')) {
                    yield attachment(binary, description, reference);
                }
            }
        }
    }
}

function decodeBase64(text) {
    // atob alone tolerates missing padding, non-zero trailing bits and extra
    // whitespace. Only XML whitespace is insignificant in xs:base64Binary.
    const encoded = text.replace(/[ \t\r\n]+/g, '');
    if (!encoded || encoded.length % 4) return null;
    let binary;
    try { binary = atob(encoded); } catch { return null; }
    if (btoa(binary) !== encoded) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

// One local payload per digest. Preserve *all* source names and references,
// including cases where one name denotes different bytes in PDF and XML.
export async function collectInvoiceAttachments(doc, pdfAttachments = []) {
    const files = new Map(), issues = new Set();
    function add(bytes, digest, source) {
        if (!files.has(digest)) files.set(digest, { bytes, sha256: digest, sources: [] });
        files.get(digest).sources.push(source);
    }
    for (const { bytes, sha256: digest, source, issue } of pdfAttachments) {
        if (issue) issues.add(issue);
        else add(bytes, digest, source);
    }
    let count = 0, remaining = MAX_ENCODED_CHARS;
    for (const { binary, source } of embeddedDocuments(doc)) {
        const text = binary.textContent;
        remaining -= text.length;
        if (++count > MAX_XML_ATTACHMENTS || remaining < 0) {
            issues.add('Das Leselimit für XML-Anhänge ist erreicht. Weitere Anlagen bleiben ungeprüft.');
            break;
        }
        const bytes = !binary.firstElementChild && decodeBase64(text);
        if (!bytes) {
            issues.add('XML-Anhang ' + count + ' enthält keine lesbaren Base64-Daten.');
            continue;
        }
        add(bytes, await sha256(bytes), source);
    }
    return { files: [...files.values()], issues: [...issues] };
}
