// Read only explicitly namespaced XML paths from the original invoice.
export { ns, all, leaf, attr, calendarDate, ciiDate };

const ns = {
    rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
    ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    udt: 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
    inv: 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2',
    cn: 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2',
    cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
    cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2'
};
const all = (node, path) => node?.find(path, ns) ?? [];
const leaf = node => node && !node.get('*') ? node.content.trim() : '';
const attr = (node, name) => node?.get('@' + name)?.content.trim() || '';

function calendarDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso.startsWith('0000')) return '';
    const parsed = new Date(iso + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? iso : '';
}

function ciiDate(node) {
    const date = leaf(node);
    if (attr(node, 'format') !== '102' || !/^\d{8}$/.test(date)) return '';
    return calendarDate(date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6));
}
