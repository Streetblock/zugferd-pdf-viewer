// Read RDF/XML values without assigning PDF/A or invoice-specific severity.
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const XML = 'http://www.w3.org/XML/1998/namespace';
const XMLNS = 'http://www.w3.org/2000/xmlns/';
const XMP_META = 'adobe:ns:meta/';
const PDFA = 'http://www.aiim.org/pdfa/ns/';
const EXT = PDFA + 'extension/';
const SCHEMA = PDFA + 'schema#';
const PROPERTY = PDFA + 'property#';

const is = (node, ns, name) => node?.namespaceURI === ns && node.localName === name;
const children = node => Array.from(node?.children || []);
const attributes = node => Array.from(node?.attributes || []);
const isPropertyAttribute = attr => ![RDF, XML, XMLNS].includes(attr.namespaceURI);
const properties = node => [...attributes(node).filter(isPropertyAttribute), ...children(node)];
const significantText = node => Array.from(node?.childNodes || []).some(child => (child.nodeType === 3 || child.nodeType === 4) && /\S/.test(child.textContent || ''));

function shape(node) {
    if (node.nodeType === 2) return { kind: 'text', value: node.value };
    const nested = children(node);
    const resource = node.getAttributeNS(RDF, 'resource');
    if (attributes(node).some(isPropertyAttribute) || ['parseType', 'nodeID', 'datatype'].some(key => node.hasAttributeNS(RDF, key))) {
        return { kind: 'opaque' };
    }
    if (resource != null) return nested.length || significantText(node) ? { kind: 'opaque' } : { kind: 'uri', value: resource };
    if (!nested.length) return { kind: 'text', value: node.textContent || '' };
    if (nested.length === 1 && !significantText(node) && ['Bag', 'Seq', 'Alt'].some(name => is(nested[0], RDF, name))) {
        return { kind: 'array', name: nested[0].localName, items: children(nested[0]), container: nested[0] };
    }
    return { kind: 'opaque' };
}

function listItem(item) {
    if (item.getAttributeNS(RDF, 'parseType') === 'Resource' && !significantText(item)) return item;
    const nested = children(item);
    if (!item.hasAttributeNS(RDF, 'parseType') && !significantText(item) &&
        nested.length === 1 && is(nested[0], RDF, 'Description')) return nested[0];
    return null;
}

export {
    RDF, XML, XMP_META, PDFA, EXT, SCHEMA, PROPERTY, is, children, attributes,
    isPropertyAttribute, properties, significantText, shape, listItem
};
