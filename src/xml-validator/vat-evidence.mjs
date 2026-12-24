// Syntax-specific access stays here. Return scalar evidence only, never nodes
// owned by the libxml document or reconstructed/synthetic XML.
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
function one(node, path) {
    const matches = all(node, path);
    return matches.length === 1 ? matches[0] : null;
}
const leaf = node => node && !node.get('*') ? node.content.trim() : '';
const value = (node, path) => leaf(one(node, path));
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

function period(range, startName, endName, readDate) {
    const start = all(range, startName);
    const end = all(range, endName);
    const from = start.length === 1 && readDate(start[0]);
    const to = end.length === 1 && readDate(end[0]);
    if (from && to && from <= to) return 'present';
    if ((from && !end.length) || (to && !start.length)) return 'review';
    return 'missing';
}

const ciiPeriod = parent => period(one(parent, 'ram:BillingSpecifiedPeriod'), 'ram:StartDateTime', 'ram:EndDateTime',
    node => ciiDate(one(node, 'udt:DateTimeString')));
const ublPeriod = parent => period(one(parent, 'cac:InvoicePeriod'), 'cbc:StartDate', 'cbc:EndDate', node => calendarDate(leaf(node)));

function addressStatus(name, alias, line, city, postcode, country) {
    if (name && line && city && postcode && /^[A-Z]{2}$/.test(country)) return 'present';
    return (name || alias) && (line || city || postcode) ? 'review' : 'missing';
}

function checkScope(seller, buyer, selected, lines, groups) {
    if (!selected && (seller.country !== 'DE' || buyer.country !== 'DE')) {
        return 'BT-40 und BT-55 ergeben kein eindeutiges Länderpaar DE/DE. Bei deutscher Anwendung die Prüfung oben einschalten.';
    }
    if (lines.length > 5000 || groups.length > 256) {
        return 'Das Prüflimit von 5.000 Positionen oder 256 Steuergruppen ist überschritten.';
    }
}

// Only skip a group heading when we can trace an actual detail to it.
// Parents can follow their children. Duplicate IDs and cycles must not hide a line.
function billedLines(lines) {
    const groups = new Map();
    const rows = lines.map((node, i) => {
        const document = one(node, 'ram:AssociatedDocumentLineDocument');
        const id = value(document, 'ram:LineID');
        const kind = value(document, 'ram:LineStatusReasonCode');
        const row = { node, index: i + 1, kind, parent: value(document, 'ram:ParentLineID') };
        if (id) groups.set(id, groups.has(id) || kind !== 'GROUP' ? null : row);
        return row;
    });
    const headings = new Set();
    const cyclic = new Set();
    for (const row of rows) {
        if (row.kind !== 'DETAIL') continue;
        const path = new Set();
        let parent = groups.get(row.parent);
        while (parent && !headings.has(parent) && !cyclic.has(parent) && !path.has(parent)) {
            path.add(parent);
            parent = groups.get(parent.parent);
        }
        const target = cyclic.has(parent) || path.has(parent) ? cyclic : headings;
        for (const item of path) target.add(item);
    }
    return rows.filter(row => !headings.has(row));
}

function ciiParty(party) {
    const address = one(party, 'ram:PostalTradeAddress');
    const country = value(address, 'ram:CountryID');
    const line = ['LineOne', 'LineTwo', 'LineThree'].some(k => value(address, 'ram:' + k));
    const city = value(address, 'ram:CityName');
    const postcode = value(address, 'ram:PostcodeCode');
    const name = value(party, 'ram:Name');
    const alias = value(party, 'ram:SpecifiedLegalOrganization/ram:TradingBusinessName');
    return {
        country, addressStatus: addressStatus(name, alias, line, city, postcode, country),
        vatId: !!value(party, 'ram:SpecifiedTaxRegistration/ram:ID[@schemeID="VA"]'),
        taxId: !!value(party, 'ram:SpecifiedTaxRegistration/ram:ID[@schemeID="FC"]')
    };
}

function readCii(root, selected) {
    const header = one(root, 'rsm:ExchangedDocument');
    const transaction = one(root, 'rsm:SupplyChainTradeTransaction');
    const agreement = one(transaction, 'ram:ApplicableHeaderTradeAgreement');
    const settlement = one(transaction, 'ram:ApplicableHeaderTradeSettlement');
    if (!header || !agreement || !settlement || ['Seller', 'Buyer'].some(role =>
        all(agreement, 'ram:' + role + 'TradeParty').length > 1)) {
        return { problem: 'Für die Prüfung wird eine eindeutige CII-Rechnung mit Kopf, Vereinbarung und Abrechnung benötigt.' };
    }
    const seller = ciiParty(one(agreement, 'ram:SellerTradeParty'));
    const buyer = ciiParty(one(agreement, 'ram:BuyerTradeParty'));
    const lines = all(transaction, 'ram:IncludedSupplyChainTradeLineItem');
    const groups = all(settlement, 'ram:ApplicableTradeTax');
    const problem = checkScope(seller, buyer, selected, lines, groups);
    if (problem) return { problem };
    const totals = one(settlement, 'ram:SpecifiedTradeSettlementHeaderMonetarySummation');
    const currency = value(settlement, 'ram:InvoiceCurrencyCode');
    const delivery = one(transaction, 'ram:ApplicableHeaderTradeDelivery');
    return {
        seller, buyer, currency,
        profile: value(root, 'rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID'),
        number: value(header, 'ram:ID'), type: value(header, 'ram:TypeCode'),
        issueDate: ciiDate(one(header, 'ram:IssueDateTime/udt:DateTimeString')),
        notes: all(header, 'ram:IncludedNote/ram:Content').map(leaf).filter(Boolean),
        gross: value(totals, 'ram:GrandTotalAmount'), net: value(totals, 'ram:TaxBasisTotalAmount'),
        prepaid: value(totals, 'ram:TotalPrepaidAmount'),
        sums: all(totals, 'ram:TaxTotalAmount').filter(n => currency && attr(n, 'currencyID') === currency).map(leaf),
        taxes: groups.map(group => ({
            category: value(group, 'ram:TypeCode') === 'VAT' ? value(group, 'ram:CategoryCode') : '',
            basis: value(group, 'ram:BasisAmount'), rate: value(group, 'ram:RateApplicablePercent'),
            amount: value(group, 'ram:CalculatedAmount'), reason: value(group, 'ram:ExemptionReason'),
            code: value(group, 'ram:ExemptionReasonCode')
        })),
        date: ciiDate(one(delivery, 'ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime/udt:DateTimeString')),
        range: ciiPeriod(settlement),
        point: groups.some(g => ciiDate(one(g, 'ram:TaxPointDate/udt:DateString'))),
        billed: billedLines(lines).map(({ node, index, kind }) => {
            const product = one(node, 'ram:SpecifiedTradeProduct');
            const quantity = one(node, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity');
            return {
                index, description: kind !== 'GROUP' && (value(product, 'ram:Name') || value(product, 'ram:Description')),
                quantity: leaf(quantity), unit: attr(quantity, 'unitCode'),
                period: ciiPeriod(one(node, 'ram:SpecifiedLineTradeSettlement'))
            };
        })
    };
}

function ublParty(party) {
    const address = one(party, 'cac:PostalAddress');
    const country = value(one(address, 'cac:Country'), 'cbc:IdentificationCode');
    const line = value(address, 'cbc:StreetName') || value(address, 'cbc:AdditionalStreetName') ||
        value(address, 'cac:AddressLine/cbc:Line');
    const name = value(one(party, 'cac:PartyLegalEntity'), 'cbc:RegistrationName');
    const alias = value(party, 'cac:PartyName/cbc:Name');
    // BT-31 / BT-48 require VAT. A separate local registration (BT-32)
    // can use a non-VAT scheme. Never use a legal registration ID here.
    const registrations = all(party, 'cac:PartyTaxScheme').map(node => ({
        scheme: value(one(node, 'cac:TaxScheme'), 'cbc:ID').toUpperCase(),
        id: value(node, 'cbc:CompanyID')
    }));
    const vat = registrations.filter(r => r.scheme === 'VAT');
    const local = registrations.filter(r => r.scheme && r.scheme !== 'VAT');
    return {
        country, addressStatus: addressStatus(name, alias, line, value(address, 'cbc:CityName'), value(address, 'cbc:PostalZone'), country),
        vatId: vat.length === 1 && !!vat[0].id, taxId: local.length === 1 && !!local[0].id
    };
}

function readUbl(root, credit, selected) {
    const supplier = all(root, 'cac:AccountingSupplierParty');
    const customer = all(root, 'cac:AccountingCustomerParty');
    const totals = one(root, 'cac:LegalMonetaryTotal');
    const breakdown = all(root, 'cac:TaxTotal[cac:TaxSubtotal]');
    if (!totals || supplier.length > 1 || customer.length > 1 || breakdown.length > 1 ||
        [supplier[0], customer[0]].some(p => all(p, 'cac:Party').length > 1)) {
        return { problem: 'Für die UBL-Prüfung werden eindeutige Parteien, Rechnungssummen und Steuergruppen benötigt.' };
    }
    const seller = ublParty(one(supplier[0], 'cac:Party'));
    const buyer = ublParty(one(customer[0], 'cac:Party'));
    const lines = all(root, credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine');
    const groups = all(breakdown[0], 'cac:TaxSubtotal');
    const problem = checkScope(seller, buyer, selected, lines, groups);
    if (problem) return { problem };
    const currency = value(root, 'cbc:DocumentCurrencyCode');
    const inCurrency = node => currency && attr(node, 'currencyID') === currency;
    const amount = (parent, path) => {
        const node = one(parent, path);
        return inCurrency(node) ? leaf(node) : '';
    };
    // Only the VAT total with the breakdown can prove BT-110. A second
    // TaxTotal in the accounting currency (BT-111) cannot replace it.
    const sums = amount(breakdown[0], 'cbc:TaxAmount')
        ? all(root, 'cac:TaxTotal/cbc:TaxAmount').filter(inCurrency).map(leaf) : [];
    return {
        seller, buyer, currency,
        number: value(root, 'cbc:ID'), type: value(root, credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode'),
        issueDate: calendarDate(value(root, 'cbc:IssueDate')),
        notes: all(root, 'cbc:Note').map(leaf).filter(Boolean),
        gross: amount(totals, 'cbc:TaxInclusiveAmount'), net: amount(totals, 'cbc:TaxExclusiveAmount'),
        prepaid: amount(totals, 'cbc:PrepaidAmount'), sums,
        taxes: groups.map(group => {
            const category = one(group, 'cac:TaxCategory');
            const scheme = value(one(category, 'cac:TaxScheme'), 'cbc:ID').toUpperCase();
            return {
                category: scheme === 'VAT' ? value(category, 'cbc:ID') : '',
                basis: amount(group, 'cbc:TaxableAmount'), rate: value(category, 'cbc:Percent'),
                amount: amount(group, 'cbc:TaxAmount'), reason: value(category, 'cbc:TaxExemptionReason'),
                code: value(category, 'cbc:TaxExemptionReasonCode')
            };
        }),
        date: calendarDate(value(one(root, 'cac:Delivery'), 'cbc:ActualDeliveryDate')),
        range: ublPeriod(root), point: !!calendarDate(value(root, 'cbc:TaxPointDate')),
        billed: lines.map((node, i) => {
            const item = one(node, 'cac:Item');
            const quantity = one(node, credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity');
            return {
                index: i + 1, description: value(item, 'cbc:Name') || value(item, 'cbc:Description'),
                quantity: leaf(quantity), unit: attr(quantity, 'unitCode'), period: ublPeriod(node)
            };
        })
    };
}

export function readVatEvidence(doc, selected) {
    const cii = one(doc, '/rsm:CrossIndustryInvoice');
    if (cii) return readCii(cii, selected);
    const invoice = one(doc, '/inv:Invoice');
    if (invoice) return readUbl(invoice, false, selected);
    const credit = one(doc, '/cn:CreditNote');
    if (credit) return readUbl(credit, true, selected);
    return { problem: 'Unterstützt werden CII-Rechnungen sowie UBL Invoice und CreditNote.' };
}

// Fields for the optional B2G context also apply outside the German VAT scope.
export function buyerFields(doc, syntax) {
    if (syntax) {
        const root = one(doc, syntax === 'ubl-invoice' ? '/inv:Invoice' : '/cn:CreditNote');
        return { reference: value(root, 'cbc:BuyerReference'),
            buyerCountry: value(root, 'cac:AccountingCustomerParty/cac:Party/cac:PostalAddress/cac:Country/cbc:IdentificationCode') };
    }
    const agreement = one(doc, '/rsm:CrossIndustryInvoice/rsm:SupplyChainTradeTransaction/ram:ApplicableHeaderTradeAgreement');
    return { reference: value(agreement, 'ram:BuyerReference'),
        buyerCountry: value(agreement, 'ram:BuyerTradeParty/ram:PostalTradeAddress/ram:CountryID') };
}
