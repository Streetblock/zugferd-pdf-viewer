import { sha256 } from './pdfa-validation.mjs';
import { formatEvidence, inspectFormat } from './hybrid-formats.mjs';
import { checkSupplements } from './hybrid-supplements.mjs';

const CII = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const RAM = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const CBC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
const string = field => field?.type === 'string' ? field.value : '';
const invoiceName = name => /^(factur-x|zugferd-invoice|xrechnung)\.xml$/i.test(name);

// Do not return an arbitrary XML or a download when no safe choice exists.
function selectionError(message, status = 'fail', cause) {
    const error = new Error(`BR-HYBRID-16 (2.6.0) · ${message}`, { cause });
    return Object.assign(error, { rule: 'BR-HYBRID-16', release: '2.6.0', status });
}

function wrongPrimary(format) {
    return selectionError('BR-HYBRID-20 · Eine ' + format + '-Darstellung darf nicht als primäre Rechnungs-XML bezeichnet werden.');
}

function one(parent, namespace, name) {
    if (!parent) return null;
    const matches = [...parent.children].filter(n => n.namespaceURI === namespace && n.localName === name);
    return matches.length === 1 ? matches[0] : null;
}

function identifier(node) {
    return node && !node.children.length ? node.textContent.trim() || null : null;
}

// Detection only, never parse a document rejected by the safe XML reader.
// The byte fallback covers an unsupported encoding and wide XML signatures.
function possibleInvoice(bytes, content) {
    const text = content ?? new TextDecoder().decode(bytes.subarray(0, 4096)).replaceAll('\0', '');
    return /^\s*<\?xml\s/.test(text) || (/^\s*</.test(text)
        && /<(?:[^\s<>/:]+:)?CrossIndustryInvoice(?:[\s/>]|$)/.test(text));
}

function requireUniqueStream(file, distinct) {
    if (distinct > 1) throw selectionError('Widersprüchliche XML-Streams hinter den Dateiverweisen. Keine eindeutige Rechnungsquelle.');
    if (!distinct || file.embeddedFiles.some(entry => !entry.stream?.bytes)) {
        throw selectionError('Ein XML-Dateiverweis ist nicht lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.', 'unknown');
    }
}

export async function selectInvoice(evidence, parseXml, decodeXml) {
    const namedFiles = new Set();
    const xmlFiles = new Set();
    for (const { key, fileId } of evidence.nameTreeEntries ?? []) {
        if (!/\.xml$/i.test(string(key))) continue;
        if (!fileId) throw selectionError('Ein XML-Verweis im Namensbaum ist nicht lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.', 'unknown');
        xmlFiles.add(fileId);
        if (invoiceName(string(key))) namedFiles.add(fileId);
    }
    const hashes = new Map();
    const roles = new Map();
    let selected;
    for (const file of evidence.files) {
        const filename = string(file.unicodeFilename) || string(file.filename);
        const role = { kind: 'supporting', formats: [], representations: new Set() };
        roles.set(file.id, role);
        const recognized = namedFiles.has(file.id) || invoiceName(filename) || invoiceName(string(file.filename));
        const xmlName = xmlFiles.has(file.id) || [filename, string(file.filename)].some(name => /\.xml$/i.test(name));
        // A Filespec can point to different content through F, UF or platform-specific keys.
        // Inspect every distinct payload until we can rule out a second invoice or prove a conflict.
        const streams = new Map();
        for (const entry of file.embeddedFiles) {
            const bytes = entry.stream?.bytes;
            const xmlType = /(?:\/|\+)xml(?:\s*;|$)/i.test(entry.stream?.subtype?.value ?? '');
            if (!bytes) {
                if (xmlName || xmlType) throw selectionError('Ein XML-Dateiverweis ist nicht lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.', 'unknown');
                role.formats.push(formatEvidence('unknown', entry));
                continue;
            }
            if (!hashes.has(bytes)) hashes.set(bytes, await sha256(bytes));
            const hash = hashes.get(bytes);
            if (!streams.has(hash)) streams.set(hash, { bytes, xmlType, refs: [] });
            const payload = streams.get(hash);
            payload.xmlType ||= xmlType;
            payload.refs.push(entry);
        }
        if (recognized || (xmlName && !streams.size)) requireUniqueStream(file, streams.size);
        for (const [xmlSha256, { bytes, xmlType, refs }] of streams) {
            let content, doc;
            try {
                content = decodeXml(bytes);
                doc = parseXml(content);
            } catch (error) {
                const format = await inspectFormat(bytes, content, parseXml);
                if (recognized && format === 'invoic') throw wrongPrimary('EDIFACT');
                if (recognized) throw selectionError(error.message, 'unknown', error);
                // Unsupported encodings must not make another potential invoice disappear.
                // Ordinary non-XML attachments (including plain text) are still allowed.
                const definiteOther = ['pdf', 'gif', 'tiff', 'jpg', 'png', 'xls', 'xlsx', 'ods', 'invoic', 'edifact', 'json'].includes(format);
                if ((xmlName || xmlType) && !definiteOther || possibleInvoice(bytes, content)) {
                    throw selectionError('Ein weiterer XML-Anhang ist nicht sicher lesbar. Die Rechnungsquelle ist nicht eindeutig prüfbar.', 'unknown', error);
                }
                role.formats.push(...refs.map(entry => formatEvidence(format, entry)));
                if (format === 'invoic') role.representations.add('edifact');
                continue;
            }
            const root = doc.documentElement;
            if (root.localName !== 'CrossIndustryInvoice' || root.namespaceURI !== CII) {
                role.formats.push(...refs.map(entry => formatEvidence('xml', entry)));
                if (['Invoice', 'CreditNote'].includes(root.localName)
                    && root.namespaceURI === `urn:oasis:names:specification:ubl:schema:xsd:${root.localName}-2`) {
                    if (recognized) throw wrongPrimary('UBL');
                    role.representations.add('ubl');
                    role.invoiceId = identifier(one(root, CBC, 'ID'));
                } else if (role.kind === 'supporting') role.kind = 'supporting-xml';
                if (recognized) throw selectionError('Der als primär bezeichnete Anhang enthält keine CII-Rechnung.');
                continue;
            }
            requireUniqueStream(file, streams.size);
            if (selected) throw selectionError('Mehrere mögliche Rechnungs-XML-Anhänge gefunden. Keine eindeutige Datenquelle. Prüfung abgebrochen.');
            role.kind = 'primary';
            role.invoiceId = identifier(one(one(root, CII, 'ExchangedDocument'), RAM, 'ID'));
            selected = { filename, bytes, content, file, doc, xmlSha256 };
        }
        if (role.representations.size) role.kind = role.representations.has('ubl') ? 'ubl' : 'edifact';
        role.distinctStreams = streams.size;
    }
    if (!selected) throw selectionError('Kein lesbarer Rechnungs-XML-Anhang gefunden. Die PDF-Einbettung konnte nicht geprüft werden.');
    return { selected, hashes, roles };
}

// §6.2: bind both catalogue paths to the *same* Filespec. Neither duplicate
// references to an object nor identical bytes in two objects change its identity.
export function inspectAttachments(evidence, primary, roles, inspection, xmpFilename, add, descriptions) {
    const af = evidence.associatedFiles ?? [];
    const tree = evidence.nameTreeEntries;
    const files = evidence.files.map(file => {
        const role = roles.get(file.id);
        const names = [string(file.filename), string(file.unicodeFilename)];
        const keys = tree.filter(n => n.fileId === file.id && n.key?.type === 'string').map(n => n.key.value);
        const filename = names[1] || names[0];
        // The optional PDF.js name map loses collisions. Only use its /Desc
        // as a hint for an unambiguous key and matching raw file name.
        const description = keys.filter(key => tree.filter(n => n.key?.value === key).length === 1)
            .map(key => descriptions?.get(key)).find(row => row?.rawFilename === filename && row.description)?.description;
        return {
            id: file.id, filename, kind: role.kind,
            ...(file === primary ? {} : { formats: role.formats, representations: [...role.representations], description }),
            catalogReferences: af.filter(a => a.fileId === file.id).length,
            nameTreeKeys: keys, xmpTarget: !!xmpFilename && names.includes(xmpFilename),
            conflictingNames: !!names[0] && !!names[1] && names[0] !== names[1],
            readable: !!role.distinctStreams && file.embeddedFiles.every(e => e.stream?.bytes),
        };
    });
    const invoice = files.find(item => item.id === primary.id);
    const problems = [];
    function defect(rule, message) {
        problems.push(message);
        add('embedding', rule, message);
    }
    const incomplete = evidence.parser?.recoveryMode || evidence.parser?.xrefSectionsComplete !== true
        || evidence.issues.some(i => !i.path.startsWith('/Metadata') &&
            ['tree-limit', 'entry-limit', 'byte-limit', 'unreadable-object', 'encrypted-stream-unavailable'].includes(i.code));
    if (primary.type?.type !== 'name' || primary.type.value !== 'Filespec') defect('PDF-FILESPEC', 'Der Dateiverweis benötigt /Type /Filespec.');
    if (!string(primary.filename) || string(primary.filename) !== string(primary.unicodeFilename)) {
        defect('PDF-FILENAME', 'F und UF müssen die gleiche, lesbare XML-Datei bezeichnen.');
    }
    if (!invoice.catalogReferences && !incomplete) defect('PDF-AF', 'Die Rechnungs-XML fehlt im /AF des Dokumentkatalogs.');
    if (!invoice.nameTreeKeys.length && !incomplete) defect('PDF-NAME-TREE', 'Die Rechnungs-XML fehlt im Namensbaum /Names/EmbeddedFiles.');
    const collision = tree.some(entry => entry.fileId !== primary.id && invoice.nameTreeKeys.includes(entry.key?.value));
    if (collision) defect('PDF-NAME-TREE-CONFLICT', 'Ein Namensbaumschlüssel der Rechnung verweist auf unterschiedliche Dateien.');
    if (!primary.embeddedFiles.some(e => e.key === 'F')) defect('PDF-EF-F', 'Der Standardverweis /EF/F auf die Rechnungs-XML fehlt.');
    const mimeTypes = new Set();
    for (const { key, stream } of primary.embeddedFiles) {
        if (stream.type?.type !== 'missing' && !(stream.type?.type === 'name' && stream.type.value === 'EmbeddedFile')) {
            defect('PDF-STREAM-TYPE', `EF/${key} hat einen ungültigen Streamtyp.`);
        }
        mimeTypes.add(stream.subtype?.type === 'name' ? stream.subtype.value : null);
    }
    if ([...mimeTypes].some(mime => !['text/xml', 'application/xml'].includes(mime))) {
        defect('PDF-MIME', 'Der MIME-Typ der Rechnungs-XML fehlt oder ist falsch.');
    }

    const counts = inspection?.counts;
    const extra = files.filter(item => item !== invoice);
    const otherTargets = extra.filter(item => item.xmpTarget);
    const conflicts = [], open = [];
    if (otherTargets.length) conflicts.push('fx:DocumentFileName verweist auf einen weiteren Anhang.');
    if (collision) open.push('Der Namensbaum ordnet die Rechnung nicht eindeutig zu.');
    const inventoryIncomplete = incomplete || evidence.issues.some(i => !i.path.startsWith('/Metadata')) || !counts
        || counts.fileSpecifications !== files.length || inspection.checks.some(c => c.status === 'unknown');
    if (inventoryIncomplete) {
        open.push('Die erfassten Dateiverweise oder Anhangsdaten sind unvollständig.');
    }
    const primaryNumber = roles.get(primary.id).invoiceId;
    for (const item of extra) {
        const role = roles.get(item.id);
        if (!item.readable) open.push('Ein weiterer Anhang ist nicht vollständig lesbar.');
        if (item.kind === 'ubl') {
            if (item.conflictingNames || item.filename !== 'factur-xubl.xml' || role.distinctStreams !== 1 || !primaryNumber || !role.invoiceId) {
                open.push('Die zusätzliche UBL-Darstellung lässt sich nicht eindeutig derselben Rechnung zuordnen.');
            } else if (role.invoiceId !== primaryNumber) {
                conflicts.push('Die als ergänzende UBL-Darstellung bezeichnete Datei trägt eine andere Rechnungsnummer.');
            }
        } else if (item.kind === 'edifact' || ['factur-xubl.xml', 'factur-xedifact.edi'].includes(item.filename)) {
            open.push('Die Zuordnung einer möglichen weiteren Rechnungsdarstellung muss geprüft werden.');
        }
    }
    return {
        primaryId: primary.id, files, mimeTypes: [...mimeTypes], problems, incomplete, inventoryIncomplete,
        conflicts, open: [...new Set(open)], uninspectedContentPaths: counts?.contentPathsUninspected ?? null,
    };
}

export function checkAttachments(record, modern, attachments, application) {
    const { problems, incomplete, mimeTypes, conflicts, open } = attachments;
    const errors = [...problems];
    // 2.5.2 §6.2 p.30, 2.6.0 §6.2 p.25 and change log p.56.
    if (!modern && mimeTypes.includes('application/xml')) {
        errors.push('2.5.2 verlangt text/xml. application/xml ist erst ab 2.6.0 zugelassen.');
    }
    record('12', 'embedding', errors.length ? false : incomplete ? null : true,
        errors.length ? errors.join(' ') : incomplete ? 'Die Dokumentzuordnung ist nicht vollständig prüfbar.'
            : 'Katalog-AF und Namensbaum verweisen auf dieselbe eingebettete Rechnungs-XML mit zulässigem MIME-Typ.');
    checkSupplements(record, modern, attachments, application);
    if (modern) {
        record('16', 'embedding', conflicts.length ? false : open.length ? null : true,
            conflicts.length || open.length ? [...conflicts, ...open].join(' ')
                : 'Unter den erfassten Anhängen ist genau eine primäre CII-Rechnung erkennbar. Der inhaltliche Vergleich bleibt offen.');
    }
}
