import { historicalProfiles } from './historical-profiles.mjs';

// Presence in an EN 16931 CII document, never a decision on the taxable event,
// the applicable law or entitlement to input tax. See docs/german-vat.md.
const rulesAsOf = '2026-12-24';
const ns = {
    rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
    ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    udt: 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100'
};
const all = (node, path) => node?.find(path, ns) ?? [];
function one(node, path) {
    const matches = all(node, path);
    return matches.length === 1 ? matches[0] : null;
}
const leaf = node => node && !node.get('*') ? node.content.trim() : '';
const value = (node, path) => leaf(one(node, path));
const attr = (node, name) => node?.get('@' + name)?.content.trim() || '';
const decimal = s => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s);
const nonzero = s => decimal(s) && /[1-9]/.test(s);
const fieldStatus = found => found ? 'present' : 'missing';
const para = n => '§ 14 Abs. 4 Nr. ' + n + ' UStG';

function calendarDate(node) {
    const date = leaf(node);
    if (attr(node, 'format') !== '102' || !/^\d{8}$/.test(date) || date.startsWith('0000')) return '';
    const iso = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6);
    const parsed = new Date(iso + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(iso) ? date : '';
}
function period(parent) {
    const range = one(parent, 'ram:BillingSpecifiedPeriod');
    const start = calendarDate(one(range, 'ram:StartDateTime/udt:DateTimeString'));
    const end = calendarDate(one(range, 'ram:EndDateTime/udt:DateTimeString'));
    if (start && end && start <= end) return 'present';
    if ((start && !range.get('ram:EndDateTime', ns)) || (end && !range.get('ram:StartDateTime', ns))) return 'review';
    return 'missing';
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

// Compare decimal digits exactly, even on XML that has failed the technical checks.
function withinLimit(gross) {
    if (!decimal(gross) || gross.startsWith('-')) return false;
    const [integer, fraction = ''] = gross.replace(/^\+?0*/, '').split('.');
    return integer.length < 3 || (integer.length === 3 &&
        (integer < '250' || (integer === '250' && !/[1-9]/.test(fraction))));
}

function partyInfo(party) {
    const address = one(party, 'ram:PostalTradeAddress');
    const country = value(address, 'ram:CountryID');
    const line = ['LineOne', 'LineTwo', 'LineThree'].some(k => value(address, 'ram:' + k));
    const city = value(address, 'ram:CityName');
    const postcode = value(address, 'ram:PostcodeCode');
    const name = value(party, 'ram:Name');
    const alias = value(party, 'ram:SpecifiedLegalOrganization/ram:TradingBusinessName');
    const full = name && line && city && postcode && /^[A-Z]{2}$/.test(country);
    return {
        country, addressStatus: full ? 'present' : (name || alias) && (line || city || postcode) ? 'review' : 'missing',
        vatId: !!value(party, 'ram:SpecifiedTaxRegistration/ram:ID[@schemeID="VA"]'),
        taxId: !!value(party, 'ram:SpecifiedTaxRegistration/ram:ID[@schemeID="FC"]')
    };
}

export function unassessedVat(scopeDetail) {
    return { rulesAsOf, status: 'not-assessed', scope: 'undetermined', scopeDetail, checks: [] };
}

export function assessVatDocument(doc, selected) {
    const root = one(doc, '/rsm:CrossIndustryInvoice');
    const header = one(root, 'rsm:ExchangedDocument');
    const transaction = one(root, 'rsm:SupplyChainTradeTransaction');
    const agreement = one(transaction, 'ram:ApplicableHeaderTradeAgreement');
    const settlement = one(transaction, 'ram:ApplicableHeaderTradeSettlement');
    if (!header || !agreement || !settlement || ['Seller', 'Buyer'].some(role =>
        all(agreement, 'ram:' + role + 'TradeParty').length > 1)) {
        return unassessedVat('Für die Prüfung wird eine eindeutige CII-Rechnung mit Kopf, Vereinbarung und Abrechnung benötigt.');
    }
    const seller = partyInfo(one(agreement, 'ram:SellerTradeParty'));
    const buyer = partyInfo(one(agreement, 'ram:BuyerTradeParty'));
    if (!selected && (seller.country !== 'DE' || buyer.country !== 'DE')) {
        return unassessedVat('BT-40 und BT-55 ergeben kein eindeutiges Länderpaar DE/DE. Bei deutscher Anwendung die Prüfung oben einschalten.');
    }

    const lines = all(transaction, 'ram:IncludedSupplyChainTradeLineItem');
    const groups = all(settlement, 'ram:ApplicableTradeTax');
    if (lines.length > 5000 || groups.length > 256) {
        return unassessedVat('Das Prüflimit von 5.000 Positionen oder 256 Steuergruppen ist überschritten.');
    }
    const totals = one(settlement, 'ram:SpecifiedTradeSettlementHeaderMonetarySummation');
    const currency = value(settlement, 'ram:InvoiceCurrencyCode');
    const gross = value(totals, 'ram:GrandTotalAmount');
    const type = value(header, 'ram:TypeCode');
    const notes = all(header, 'ram:IncludedNote/ram:Content').map(leaf).filter(Boolean);
    const taxes = groups.map(group => ({
        category: value(group, 'ram:TypeCode') === 'VAT' ? value(group, 'ram:CategoryCode') : '',
        basis: value(group, 'ram:BasisAmount'), rate: value(group, 'ram:RateApplicablePercent'),
        amount: value(group, 'ram:CalculatedAmount'), reason: value(group, 'ram:ExemptionReason'),
        code: value(group, 'ram:ExemptionReasonCode')
    }));
    const has = category => taxes.some(t => t.category === category);
    const small = currency === 'EUR' && withinLimit(gross) && !has('AE') && !has('K');
    const sums = all(totals, 'ram:TaxTotalAmount').filter(n => currency && attr(n, 'currencyID') === currency);
    const zeroTax = t => !nonzero(t.rate) && !nonzero(t.amount);
    const taxShown = sums.some(n => nonzero(leaf(n)));
    const entrepreneur = [...notes, ...taxes.map(t => t.reason)].some(s =>
        /Kleinunternehmer|§\s*19\b.{0,30}\bUStG\b/i.test(s) &&
        !/\b(?:kein\w*\s+Kleinunternehmer|Verzicht|verzichtet|nicht\s+anwendbar)\b/i.test(s));
    const possibleExemption = entrepreneur && !taxShown && taxes.length > 0 &&
        taxes.every(t => t.category === 'E' && zeroTax(t));
    const checks = [];
    function add(id, title, status, fields, legalBasis, detail, relief = '') {
        if (status === 'missing' && relief) {
            status = 'review';
            detail += ' Angabe für die Regelrechnung fehlt. Mögliche Erleichterung nach ' + relief + ' prüfen.';
        }
        checks.push({ id, title, status, fields, legalBasis, detail });
    }
    const minor = small ? '§ 33 UStDV' : '';
    const simplified = [minor, possibleExemption ? '§ 34a UStDV' : ''].filter(Boolean).join(' oder ');
    if (small) add('small-invoice', 'Mögliche Kleinbetragsrechnung', 'review', 'BT-5, BT-112', '§ 33 UStDV',
        'Gesamtbetrag bis einschließlich 250 EUR. Die Erleichterung gilt nicht bei Umsätzen nach §§ 3c, 6a oder 13b UStG. Anwendbarkeit klären.');
    if (entrepreneur) add('small-business', 'Hinweis auf Kleinunternehmerregelung', 'review', 'BT-22, BT-120', '§ 19 UStG, § 34a UStDV',
        'Steuerbefreiung, erforderlichen Hinweis und zulässige Identifikationsnummer prüfen. Ein gesonderter Steuerausweis kann problematisch sein.');
    const profile = value(root, 'rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID');
    if (historicalProfiles.MINIMUM.includes(profile) || historicalProfiles['BASIC-WL'].includes(profile)) {
        add('restricted-profile', 'Eingeschränktes Profil', 'review', 'BT-24', '§ 14 Abs. 1 UStG, UStAE 14.1',
            'MINIMUM und BASIC-WL erfüllen die deutsche E-Rechnungspflicht nicht. Zulässigkeit einer sonstigen Rechnung gesondert klären.');
    }

    const addressDetail = 'Name und Anschrift auf Vollständigkeit und eindeutige Zuordnung prüfen. Abweichende Anschriften können ausreichen.';
    add('seller', 'Leistender Unternehmer', seller.addressStatus, 'BT-27, BG-5', para(1), addressDetail);
    add('buyer', 'Leistungsempfänger', buyer.addressStatus, 'BT-44, BG-8', para(1), addressDetail, minor);
    add('seller-tax-id', 'Steuernummer oder USt-IdNr. des Leistenden', fieldStatus(seller.taxId || seller.vatId),
        'BT-31, BT-32', para(2), 'Zuordnung und Gültigkeit der Nummer prüfen.',
        minor || (possibleExemption ? '§ 34a UStDV (ggf. Kleinunternehmer-Identifikationsnummer)' : ''));
    add('issue-date', 'Ausstellungsdatum', fieldStatus(calendarDate(one(header, 'ram:IssueDateTime/udt:DateTimeString'))),
        'BT-2', para(3), 'Erwartet wird ein eindeutiges Kalenderdatum.');
    add('invoice-number', 'Rechnungsnummer', fieldStatus(value(header, 'ram:ID')), 'BT-1', para(4),
        'Die einmalige Vergabe im Nummernkreis lässt sich nur anhand weiterer Unterlagen prüfen.', simplified);

    const incomplete = [];
    const billed = billedLines(lines);
    billed.forEach(({ node: line, index, kind }) => {
        const product = one(line, 'ram:SpecifiedTradeProduct');
        const quantity = one(line, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity');
        if (kind === 'GROUP' || !(value(product, 'ram:Name') || value(product, 'ram:Description')) ||
            !decimal(leaf(quantity)) || !attr(quantity, 'unitCode')) incomplete.push(index);
    });
    const details = !billed.length ? 'Keine Rechnungsposition gefunden.' : incomplete.length
        ? 'Lücken bei Position ' + incomplete.slice(0, 8).join(', ') + (incomplete.length > 8 ? ' …' : '.')
        : 'Bezeichnung oder Beschreibung sowie Menge und Einheit je Position gefunden.';
    add('supply', 'Art und Umfang der Leistung', fieldStatus(billed.length && !incomplete.length),
        'BT-129, BT-130, BT-153, BT-154', para(5), details + ' Aussagekraft und zulässige Verweise auf Anlagen im Einzelfall prüfen.');

    const delivery = one(transaction, 'ram:ApplicableHeaderTradeDelivery');
    const date = calendarDate(one(delivery, 'ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime/udt:DateTimeString'));
    const advance = ['386', '500', '875'].includes(type);
    if (advance) {
        const point = groups.some(g => calendarDate(one(g, 'ram:TaxPointDate/udt:DateString')));
        add('supply-date', 'Vereinnahmung bei Vorauszahlung', 'review', 'BT-3, BT-7', '§ 14 Abs. 4 Nr. 6 und Abs. 5 UStG',
            (point ? 'Steuerdatum vorhanden.' : 'Kein eindeutiges Steuerdatum gefunden.') +
            ' Einen feststehenden, vom Ausstellungsdatum abweichenden Zahlungseingang prüfen.');
    } else {
        const range = period(settlement);
        const periods = date || range === 'present' ? [] : billed.map(l => period(one(l.node, 'ram:SpecifiedLineTradeSettlement')));
        const evidence = date ? 'Liefer- oder Leistungsdatum' : range === 'present' ? 'Abrechnungszeitraum' :
            periods.length && periods.every(status => status === 'present') ? 'Zeitraum je Position' : '';
        const open = range === 'review' || (periods.length && periods.every(status => status !== 'missing'));
        add('supply-date', 'Liefer- oder Leistungszeitpunkt', evidence ? 'present' : open ? 'review' : 'missing', 'BT-72, BT-73/74, BT-134/135',
            '§ 14 Abs. 4 Nr. 6 UStG, § 31 Abs. 4 UStDV', evidence ? evidence + ' im XML gefunden.' :
                open ? 'Der Zeitraum hat eine offene Grenze. Aussagekraft für die abgerechnete Leistung klären.' :
                'Datum oder vollständigen Zeitraum prüfen. Ausstellungsdatum und Freitext allein belegen den Leistungszeitpunkt im XML nicht.', simplified);
    }
    if (['876', '877'].includes(type) || nonzero(value(totals, 'ram:TotalPrepaidAmount'))) {
        add('prepayments', 'Bereits vereinnahmte Beträge', 'review', 'BT-3, BT-22, BT-113, BT-115, BG-24', '§ 14 Abs. 5 UStG',
            'Bei Endrechnungen Teilentgelte und darauf entfallende Steuer mit den Anzahlungsrechnungen und ggf. der referenzierten Anlage abgleichen.');
    }

    add('gross', 'Gesamtbetrag und Währung', fieldStatus(decimal(gross) && /^[A-Z]{3}$/.test(currency)),
        'BT-5, BT-112', '§ 14 Abs. 4 Nr. 7 und 8 UStG, §§ 33, 34a UStDV',
        'Bei Fremdwährungen Umrechnung und mögliche Betragsgrenzen gesondert prüfen.');
    const split = decimal(value(totals, 'ram:TaxBasisTotalAmount')) && taxes.length &&
        taxes.every(t => t.category && decimal(t.basis));
    add('tax-base', 'Entgelt je Steuerkategorie', fieldStatus(split), 'BT-109, BT-116, BT-118', para(7),
        'Nettosumme und Bemessungsgrundlagen mit den Umsätzen abgleichen.', simplified);
    add('reductions', 'Vereinbarte Entgeltminderungen', 'review', 'BT-20, BT-22, BG-20, BG-27', para(7),
        'Mit dem Vertrag abgleichen, ob Rabatte, Boni oder Skonti bereits berücksichtigt oder erforderliche Hinweise enthalten sind.');

    const charged = taxes.filter(t => ['S', 'Z'].includes(t.category));
    const other = taxes.filter(t => !['S', 'Z', 'AE', 'K', 'G', 'E', 'O'].includes(t.category));
    if (charged.length) {
        const rates = charged.every(t => decimal(t.rate));
        const plausible = charged.every(t => t.category === 'Z' ? !nonzero(t.rate) : nonzero(t.rate) && !t.rate.startsWith('-'));
        add('tax-rates', 'Steuersätze', rates && !plausible ? 'review' : fieldStatus(rates), 'BT-118, BT-119', para(8),
            'Anwendbarkeit des Steuersatzes für jede Leistung prüfen. Ein Nullsteuersatz ist keine Steuerbefreiung.');
        const amounts = sums.length === 1 && decimal(leaf(sums[0])) && charged.every(t => decimal(t.amount));
        add('tax-amount', 'Steuerbetrag in Rechnungswährung', fieldStatus(amounts), 'BT-110, BT-117', para(8),
            'Steuer je Gruppe und Steuersumme in Rechnungswährung prüfen.', simplified);
    }
    if (!taxes.length || other.length || has('O')) {
        add('tax-treatment', 'Steuerliche Einordnung', 'review', 'BT-118, BT-120, BT-121', para(8),
            'Bei fehlender, besonderer oder nicht steuerbarer Kategorie Steuerbarkeit, Betrag und Hinweispflichten gesondert klären.');
    }
    const exempt = taxes.filter(t => ['E', 'K', 'G'].includes(t.category));
    if (exempt.length) {
        const reasons = exempt.every(t => t.reason || t.code);
        add('exemption', 'Hinweis auf Steuerbefreiung', reasons ? 'present' : notes.length ? 'review' : 'missing',
            'BT-120, BT-121, BT-22', para(8), 'Befreiungsgrund, Geltungsbereich und ggf. Hinweise im Rechnungstext prüfen.');
    }
    if (has('AE')) {
        const reverse = taxes.filter(t => t.category === 'AE');
        const wording = text => /^(?:Steuerschuldnerschaft\s+des\s+Leistungsempfängers|reverse\s+charge)\.?$/i.test(text);
        const explicit = reverse.every(t => wording(t.reason)) || notes.some(wording);
        const possible = notes.length || reverse.every(t => t.reason || t.code);
        add('reverse-charge', 'Steuerschuldnerschaft des Leistungsempfängers', explicit ? 'present' : possible ? 'review' : 'missing',
            'BT-120, BT-121, BT-22', '§ 14a Abs. 1 und 5 UStG',
            'Vorgeschriebene Formulierung, ggf. in anderer Amtssprache, sowie die tatsächliche Steuerschuld prüfen. Ein Code allein bleibt offen.');
    }
    // Some original X15 examples declare only E for an intra-Community
    // transaction. Check for both IDs without inferring the supply from free text.
    const foreign = buyer.country && seller.country && buyer.country !== seller.country;
    if (has('K') || (foreign && (has('AE') || has('E')))) {
        const both = seller.vatId && buyer.vatId;
        add('eu-vat-ids', 'USt-IdNr. beider Parteien', both ? 'present' : has('K') ? 'missing' : 'review',
            'BT-31, BT-48', '§ 14a Abs. 1 und 3 UStG', 'Innergemeinschaftlichen Sachverhalt, Gültigkeit beider Nummern und Ausnahmen bei neuen Fahrzeugen prüfen.');
    }
    const uncharged = taxes.filter(t => ['E', 'K', 'G', 'AE', 'O', 'Z'].includes(t.category));
    if (uncharged.some(t => !zeroTax(t)) || (uncharged.length && uncharged.length === taxes.length && taxShown)) {
        add('tax-conflict', 'Abweichender Steuerausweis', 'review', 'BT-110, BT-117, BT-118, BT-119', '§§ 14, 14a, 14c UStG',
            'Steuersatz oder Steuerbetrag weicht von null ab. Vereinbarkeit mit der angegebenen Steuerkategorie prüfen.');
    }

    const selfBilling = ['261', '389', '471', '473', '500', '501', '502', '527'].includes(type);
    add('self-billing', 'Abrechnung durch den Leistungsempfänger', selfBilling ? 'present' : 'review',
        'BT-3, BT-22', '§ 14 Abs. 4 Nr. 10 UStG, UStAE 14.5 Abs. 24',
        selfBilling ? 'Gutschriftverfahren per Typcode gekennzeichnet. Vereinbarung und Rollen der Beteiligten prüfen.' :
            'Falls der Empfänger abrechnet, Kennzeichnung und Vereinbarung prüfen. Eine kaufmännische Gutschrift allein belegt das Verfahren nicht.');
    if (['381', '384', '471', '472', '473'].includes(type)) {
        add('correction', 'Berichtigung oder Gutschrift', 'review', 'BT-3, BG-3', '§ 31 Abs. 5 UStDV',
            'Bei einer Berichtigung den eindeutigen Bezug und die Pflichtangaben gemeinsam mit der ursprünglichen Rechnung prüfen.');
    }
    add('special-cases', 'Weitere Hinweispflichten', 'review', 'BT-22, BG-23', '§ 14 Abs. 4 Nr. 9 und § 14a UStG',
        'Je nach Vorgang z. B. Aufbewahrungshinweis bei Grundstücksleistungen, Reiseleistungen, Differenzbesteuerung und Dreiecksgeschäfte prüfen.');
    add('facts', 'Geschäftsvorgang und Vorsteuerabzug', 'review', '', '§§ 14, 15 UStG',
        'Identität, Leistung, Leistungsort, Besteuerung, Echtheit und Unversehrtheit anhand der Geschäftsunterlagen prüfen. Ein Vorsteuerabzug lässt sich aus dem XML allein nicht bestätigen.');

    return {
        rulesAsOf, scope: selected ? 'selected' : 'domestic',
        scopeDetail: (selected ? 'Deutsche Prüfung ausdrücklich gewählt.' : 'Automatische Auswahl anhand von BT-40 und BT-55 (DE/DE).') +
            ' Die Anschriften belegen weder Ansässigkeit noch Leistungsort. Geprüft werden ausgewählte Angaben der Regelrechnung im XML. Stand 24.12.2026.',
        status: checks.some(c => c.status === 'missing') ? 'missing' : 'review', checks
    };
}
