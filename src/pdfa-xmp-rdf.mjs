import { independentGraphs } from './pdfa-xmp.mjs';

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const XML = 'http://www.w3.org/XML/1998/namespace';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const META = 'adobe:ns:meta/';
const SYNTAX = new Set([
    'RDF', 'Description', 'li', 'ID', 'about', 'parseType', 'resource', 'nodeID', 'datatype',
    'aboutEach', 'aboutEachPrefix', 'bagID',
]);
const SUBJECT = ['about', 'ID', 'nodeID'];
const PROPERTY_ATTRIBUTES = ['ID', 'nodeID', 'parseType', 'resource', 'datatype'];
const CONTAINERS = new Set(['Bag', 'Seq', 'Alt']);
const LIMIT = 8192;
const MAX_DEPTH = 32;
const RDF_SPACE = /^[ \t\r\n]*$/;
const RANK = { pass: 0, unknown: 1, fail: 2 };

const isRdf = (node, name) => node.namespaceURI === RDF && node.localName === name;
const nameOf = node => `{${node.namespaceURI}}${node.localName}`;

class RdfInspection {
    finding = { status: 'pass', detail: 'Die XMP/RDF-Struktur entspricht den geprüften Serialisierungsformen.' };
    remaining = LIMIT;

    note(status, detail) {
        if (RANK[status] > RANK[this.finding.status]) this.finding = { status, detail };
    }

    take(count, depth) {
        this.remaining -= count;
        if (this.remaining >= 0 && depth <= MAX_DEPTH) return true;
        this.note('unknown', 'Der Umfang der XMP/RDF-Struktur überschreitet das Prüflimit.');
        return false;
    }

    content(node, depth) {
        const nodes = node.childNodes;
        if (!this.take(nodes.length + node.attributes.length, depth)) return null;
        const elements = [];
        const syntax = new Map();
        const attributes = [];
        let text = false;
        let significantText = false;
        for (const child of nodes) {
            if (child.nodeType === 1) elements.push(child);
            if (child.nodeType === 3 || child.nodeType === 4) {
                text ||= Boolean(child.textContent);
                significantText ||= !RDF_SPACE.test(child.textContent ?? '');
            }
        }
        for (const attr of node.attributes) {
            if (attr.namespaceURI === XMLNS) continue;
            if (attr.namespaceURI === XML) {
                if (!['lang', 'base'].includes(attr.localName)) {
                    this.note('unknown', 'Besondere XML-Attribute innerhalb von RDF sind in dieser Prüfstufe offen.');
                }
                continue;
            }
            if (attr.namespaceURI === RDF && SYNTAX.has(attr.localName)) syntax.set(attr.localName, attr.value);
            else attributes.push(attr);
        }
        return { elements, syntax, attributes, text, significantText };
    }

    hasRdf(root) {
        const pending = [root];
        while (pending.length) {
            const node = pending.pop();
            if (isRdf(node, 'RDF')) return true;
            const children = node.children;
            if (!this.take(children.length, 0)) return null;
            for (const child of children) pending.push(child);
        }
        return false;
    }

    inspect(document) {
        const root = document?.documentElement;
        if (!root) {
            this.note('unknown', 'Das XML-Dokumentelement konnte nicht geprüft werden.');
            return;
        }
        if (isRdf(root, 'RDF')) {
            this.graph(root);
            return;
        }
        if (root.namespaceURI === META && ['xmpmeta', 'xapmeta'].includes(root.localName)) {
            const wrapper = this.content(root, 0);
            if (!wrapper) return;
            const { elements, significantText } = wrapper;
            if (elements.length && elements.every(element => isRdf(element, 'RDF')) && !significantText) {
                for (const element of elements) {
                    this.graph(element);
                    if (this.remaining < 0) break;
                }
                // XMP September 2005 p. 22 recommends one rdf:RDF ("should").
                // RDF/XML 2004 permits independent grammar entries. Do not
                // combine subjects, split declarations or duplicate names.
                if (elements.length > 1 && this.finding.status === 'pass') {
                    if (independentGraphs(root, elements)) {
                        this.finding.detail = 'Die RDF-Blöcke sind einzeln lesbar und enthalten voneinander unabhängige Dokumenteigenschaften.';
                        return;
                    }
                    this.note('unknown', 'Die einzelnen RDF-Blöcke sind lesbar. Ihre gemeinsame XMP-Struktur bleibt offen.');
                    this.finding.readableGraphs = true;
                }
                return;
            }
        }
        const hasRdf = this.hasRdf(root);
        if (hasRdf === false) this.note('fail', 'Im XML fehlt das für XMP erforderliche rdf:RDF-Element.');
        if (hasRdf === true) this.note('unknown', 'Die XML-Hülle enthält RDF in einer hier nicht ausgewerteten Anordnung.');
    }

    graph(node) {
        const graph = this.content(node, 0);
        if (!graph) return;
        if (graph.significantText || graph.attributes.length || graph.syntax.size) {
            this.note('fail', 'rdf:RDF enthält Text oder Attribute, die dort nach der RDF/XML-Grammatik unzulässig sind.');
            return;
        }
        const names = new Set();
        const subjects = new Set();
        for (const description of graph.elements) {
            if (!isRdf(description, 'Description')) {
                this.note('fail', 'Direkt in rdf:RDF sind bei XMP nur rdf:Description-Knoten zulässig.');
                return;
            }
            const subject = description.getAttributeNS(RDF, 'about');
            if (subject !== null) subjects.add(subject);
            if (subjects.size > 1) {
                this.note('fail', 'Die rdf:Description-Knoten verwenden unterschiedliche rdf:about-Werte.');
                return;
            }
            this.node(description, 1, subject === null ? new Set() : names);
        }
    }

    node(node, depth, topNames = null) {
        if (!node.namespaceURI || node.namespaceURI === RDF && !isRdf(node, 'Description') && SYNTAX.has(node.localName)) {
            this.note('fail', 'Ein RDF-Knoten verwendet einen unzulässigen Elementnamen.');
            return;
        }
        const content = this.content(node, depth);
        if (!content) return;
        const { elements, syntax, attributes, significantText } = content;
        if (significantText || syntax.size > 1 || [...syntax.keys()].some(key => !SUBJECT.includes(key))) {
            this.note('fail', 'Ein RDF-Knoten enthält unzulässigen Text oder unvereinbare RDF-Attribute.');
            return;
        }
        if (syntax.has('ID') || syntax.has('nodeID')) {
            this.note('unknown', 'RDF-Knoten mit rdf:ID oder rdf:nodeID werden nicht normalisiert.');
        }
        const array = node.namespaceURI === RDF && CONTAINERS.has(node.localName);
        if (!array && !isRdf(node, 'Description')) {
            this.note('unknown', 'Ein typisierter RDF-Knoten liegt außerhalb der geprüften XMP-Formen.');
            return;
        }
        const typed = attributes.some(attr => isRdf(attr, 'type')) || elements.some(element => isRdf(element, 'type'));
        this.properties(content, depth, { topNames, array, typed });
    }

    properties(content, depth, { topNames = null, array = false, typed = false } = {}) {
        const names = topNames ?? new Set();
        for (const property of [...content.attributes, ...content.elements]) {
            const isElement = property.nodeType === 1;
            const listItem = array && isElement && isRdf(property, 'li');
            if (!property.namespaceURI || (property.namespaceURI === RDF && SYNTAX.has(property.localName) &&
                !(isRdf(property, 'li') && isElement && (listItem || typed)))) {
                this.note('fail', 'Eine RDF-Eigenschaft ist nicht qualifiziert oder benutzt einen unzulässigen RDF-Namen.');
                continue;
            }
            if (topNames && isRdf(property, 'value')) {
                this.note('fail', 'rdf:value kann innerhalb einer qualifizierten Eigenschaft stehen, jedoch nicht auf oberster XMP-Ebene.');
                continue;
            }
            if (!listItem && (array || isRdf(property, 'li') || property.namespaceURI === RDF &&
                !['type', 'value'].includes(property.localName))) {
                this.note('unknown', 'Eine Eigenschaft verwendet eine nicht ausgewertete RDF-Abkürzung oder Containerform.');
                continue;
            }
            const name = nameOf(property);
            if (!listItem && names.has(name)) {
                this.note('fail', 'Eine RDF-Eigenschaft oder ein Strukturfeld ist innerhalb desselben XMP-Knotens mehrfach definiert.');
                continue;
            }
            if (!listItem) names.add(name);
            if (isElement) this.property(property, depth + 1);
        }
    }

    property(node, depth) {
        const content = this.content(node, depth);
        if (!content) return;
        const { elements, syntax, attributes, text, significantText } = content;
        if ([...syntax.keys()].some(key => !PROPERTY_ATTRIBUTES.includes(key))) {
            this.note('fail', 'Eine RDF-Eigenschaft enthält ein unzulässiges RDF-Attribut.');
            return;
        }
        if (syntax.has('parseType')) {
            if (syntax.get('parseType') !== 'Resource' || attributes.length || significantText ||
                [...syntax.keys()].some(key => key !== 'parseType' && key !== 'ID')) {
                this.note('fail', 'Die Verwendung von rdf:parseType entspricht keiner zulässigen XMP-Serialisierung.');
                return;
            }
            if (syntax.has('ID')) this.note('unknown', 'Die Reifikation mit rdf:ID wird nicht ausgewertet.');
            this.properties(content, depth);
            return;
        }
        const resource = syntax.has('resource');
        const nodeId = syntax.has('nodeID');
        const datatype = syntax.has('datatype');
        const empty = resource || nodeId || attributes.length > 0;
        if (resource && nodeId || empty && (elements.length || text || datatype) ||
            elements.length > 1 || elements.length && (significantText || datatype)) {
            this.note('fail', 'Die RDF-Eigenschaft kombiniert unvereinbare Text-, Knoten- oder Attributformen.');
            return;
        }
        if (nodeId || datatype || syntax.has('ID')) {
            this.note('unknown', 'Eine RDF-Eigenschaft verwendet eine nicht ausgewertete Knotenkennung, Reifikation oder Typangabe.');
        }
        if (attributes.length) this.properties({ attributes, elements: [] }, depth);
        if (elements.length) this.node(elements[0], depth + 1);
    }
}

export function inspectXmpRdf(document) {
    const inspection = new RdfInspection();
    inspection.inspect(document);
    return inspection.finding;
}
