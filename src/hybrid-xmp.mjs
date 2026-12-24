import {
    RDF, XMP_META, PDFA, EXT, SCHEMA, PROPERTY, is, children, properties, significantText, shape, listItem
} from './xmp-values.mjs';

// §6.3.1 and the supplied XMP template agree in both releases. The shorter
// spellings in the 2.5.2 rule table and workbook do not identify this schema.
export const FX = 'urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#';
export const invoiceFields = ['DocumentType', 'DocumentFileName', 'Version', 'ConformanceLevel'];

function unique(nodes, ns, name) {
    const matches = nodes.filter(node => is(node, ns, name));
    return matches.length === 1 ? matches[0] : null;
}

function literal(nodes, ns, name, allowUri = false) {
    const node = unique(nodes, ns, name);
    if (!node) return null;
    const { kind, value } = shape(node);
    return kind === 'text' || (allowUri && kind === 'uri') ? value : null;
}

function records(node, type) {
    if (!node) return null;
    const array = shape(node);
    if (array.kind !== 'array' || array.name !== type || significantText(array.container)
        || !array.items.every(item => is(item, RDF, 'li'))) return null;
    return array.items.map(listItem);
}

function propertyError(fields) {
    const items = records(unique(fields, SCHEMA, 'property'), 'Seq');
    if (!items || items.length !== invoiceFields.length) return 'Die Eigenschaftsliste muss die vier Factur-X-Felder genau einmal enthalten.';
    const required = new Set(invoiceFields);
    for (const item of items) {
        if (!item) return 'Ein Eintrag der Eigenschaftsliste ist nicht lesbar.';
        const fields = properties(item);
        const name = literal(fields, PROPERTY, 'name');
        if (!required.delete(name)) return 'Ein Eigenschaftsname fehlt, ist doppelt oder unbekannt.';
        if (literal(fields, PROPERTY, 'valueType') !== 'Text' || literal(fields, PROPERTY, 'category') !== 'external'
            || !literal(fields, PROPERTY, 'description')?.trim()) {
            return `Für ${name} sind der Typ Text, die Kategorie external und eine Beschreibung erforderlich.`;
        }
    }
    return null;
}

function extension(nodes) {
    const bag = records(unique(nodes, EXT, 'schemas'), 'Bag');
    const missing = reason => ({ valid: false, identified: false, reason });
    if (!bag) return missing('Ein eindeutiges pdfaExtension:schemas mit rdf:Bag fehlt.');
    // Bind all fields to one declaration. Never borrow a property, URI or
    // preferred prefix from another PDF/A extension in the same Bag.
    const candidates = [], byTitle = [];
    for (const item of bag) {
        if (!item) continue;
        const fields = properties(item);
        const uri = literal(fields, SCHEMA, 'namespaceURI', true);
        const prefix = literal(fields, SCHEMA, 'prefix');
        const title = literal(fields, SCHEMA, 'schema');
        if (uri === FX || prefix === 'fx') candidates.push({ fields, uri, prefix, title });
        else if (/factur-x/i.test(title || '')) byTitle.push({ fields, uri, prefix, title });
    }
    // A vendor can mention Factur-X in an unrelated extension's title.
    const matches = candidates.length ? candidates : byTitle;
    if (!matches.length) return missing('Das Factur-X-Erweiterungsschema fehlt.');
    if (matches.length > 1) return missing('Mehrere Factur-X-Erweiterungsschemata sind deklariert.');
    const [{ fields, uri, prefix, title }] = matches;
    const reason = !title?.trim() || !uri?.trim() || !prefix?.trim()
        ? 'Schemaname, URI oder Präfix fehlt oder ist nicht eindeutig.' : propertyError(fields);
    return { valid: !reason, identified: true, uri, prefix, reason };
}

export function readDocumentXmp(doc, invoiceNamespaces) {
    const root = doc.documentElement;
    const graphs = is(root, RDF, 'RDF') ? [root]
        : root.namespaceURI === XMP_META && ['xmpmeta', 'xapmeta'].includes(root.localName)
            ? children(root).filter(node => is(node, RDF, 'RDF')) : [];
    if (!graphs.length) throw new Error('Das XMP enthält kein RDF-Dokument.');
    // FNFE E04 and E14 store PDF/A identification and the invoice in
    // separate graphs. Never combine competing invoice declarations.
    const invoiceNode = node => is(node, EXT, 'schemas')
        || (invoiceNamespaces.includes(node.namespaceURI) && invoiceFields.includes(node.localName));
    let anonymous = false;
    const groups = graphs.map(graph => children(graph).flatMap(node => {
        if (!is(node, RDF, 'Description') || node.getAttributeNS(RDF, 'about')
            || node.hasAttributeNS(RDF, 'nodeID') || node.hasAttributeNS(RDF, 'ID')) return [];
        const fields = properties(node);
        // RDF descriptions without a subject may denote distinct blank nodes.
        if (!node.hasAttributeNS(RDF, 'about') && fields.some(invoiceNode)) anonymous = true;
        return fields;
    }));
    const relevant = groups.filter(group => group.some(invoiceNode));
    if (relevant.length > 1) throw new Error('Mehrere RDF-Blöcke enthalten Rechnungsfelder oder Erweiterungsschemata.');
    const nodes = anonymous ? [] : relevant[0] ?? [];
    const identification = groups.filter(group => group.some(node => node.namespaceURI === PDFA + 'id/'));
    return {
        graphCount: graphs.length,
        extension: anonymous ? null : extension(nodes),
        hasInvoice(ns) { return nodes.some(node => node.namespaceURI === ns && invoiceFields.includes(node.localName)); },
        // Reject multiple, structured or URI-valued instances. Keep whitespace
        // and case for exact codelist and filename comparisons.
        value(ns, name) {
            if (ns !== PDFA + 'id/') return literal(nodes, ns, name);
            return identification.length === 1 ? literal(identification[0], ns, name) : null;
        }
    };
}

const levels = ['MINIMUM', 'BASIC WL', 'BASIC', 'EN 16931', 'EXTENDED', 'XRECHNUNG'];
const legacyVersions = ['1p0', '2p0', '2p1', '2p2'];

export function xmpProfile(profile) {
    if (profile === 'BASIC-WL') return 'BASIC WL';
    if (profile === 'XRechnung 3.0 (CII)') return 'XRECHNUNG';
    return levels.includes(profile) ? profile : null;
}

// A historical BT-24 can establish the XRechnung family and version even
// when no matching XML validator is installed.
const xr30 = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
export function xRechnungVersion(profileId) {
    // Additional CII scenarios in the KoSIT configuration. Recognising these
    // names for the envelope must not select the CIUS XML rules for them.
    if (profileId === xr30 + '#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0'
        || profileId === xr30 + '#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9') return '3.0';
    return /^urn:cen\.eu:en16931:2017#compliant#urn:(?:xeinkauf\.de:kosit|xoev-de:kosit:standard):xrechnung_([0-9]+\.[0-9]+)$/.exec(profileId)?.[1];
}

export function checkHybridXmp(record, context, metadata) {
    const { extension, DocumentType, ConformanceLevel, Version } = metadata;
    const available = !!extension;
    const field = (number, valid, message) => record(number, 'metadata', available ? valid : null,
        available ? message : 'Die Factur-X-Metadaten sind nicht eindeutig auswertbar.');
    field('03', extension?.valid, extension?.reason || 'Das Erweiterungsschema beschreibt die vier erforderlichen Factur-X-Felder.');
    const declared = extension?.identified;
    const unavailable = 'Das Factur-X-Erweiterungsschema lässt sich nicht eindeutig zuordnen.';
    field('04', declared ? extension.uri === FX : null, declared ? `Die Schema-URI muss „${FX}“ lauten.` : unavailable);
    field('05', declared ? extension.prefix === 'fx' : null, declared ? 'Das deklarierte Schemapräfix muss „fx“ lauten.' : unavailable);
    field('06', DocumentType === 'INVOICE', 'fx:DocumentType muss auch bei Gutschriften „INVOICE“ lauten.');
    field('07', levels.includes(ConformanceLevel), `Zulässige Werte für fx:ConformanceLevel sind ${levels.join(', ')}.`);

    // §7.7 uses the XRechnung major.minor version, not the generic FX
    // codelist. The XML guideline (not the claimed XMP level) selects it.
    const xr = xRechnungVersion(context.profileId);
    if (xr) {
        field('09', Version === xr, `Für diese XRechnung muss fx:Version gemäß § 7.7 „${xr}“ lauten.`);
        record('10', 'metadata', 'not-applicable', 'XRechnung folgt der eigenen Versionskonvention gemäß § 7.7.');
    } else {
        const listed = Version === '1.0' || legacyVersions.includes(Version);
        field('09', listed, 'fx:Version muss „1.0“ oder ein gelisteter Altwert (1p0, 2p0, 2p1, 2p2) sein.');
        if (metadata.namespace && metadata.namespace !== FX) {
            record('10', 'metadata', 'not-applicable', 'Die ältere ZUGFeRD-Konvention folgt eigenen Versionsvorgaben.');
        } else {
            field('10', listed ? Version === '1.0' : null, listed ? 'Für die aktuelle Factur-X-Konvention wird fx:Version „1.0“ empfohlen.'
                : 'Keine gelistete Factur-X-Version für den Vergleich erkennbar.');
        }
    }
    const expected = xr ? 'XRECHNUNG' : xmpProfile(context.profile);
    if (available && expected && levels.includes(ConformanceLevel)) {
        field('15', ConformanceLevel === expected, `Das XMP-Profil sollte zum XML passen. Dafür wird „${expected}“ erwartet.`);
    } else {
        record('15', 'metadata', null, 'XML- und XMP-Profil lassen sich nicht eindeutig vergleichen.');
    }
}
