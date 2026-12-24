import { checkAttachments } from './hybrid-attachments.mjs';
import { checkHybridXmp, xRechnungVersion } from './hybrid-xmp.mjs';

// Factur-X 1.09.2 §§6.2–6.3, Annex 3.d and 1.10.0 §§6.2–6.3, Annex 4.g.
// The two XML guidelines are identical. Evaluate both rule sets on the same
// Filespec, document-level XMP and embedded CII rather than inferring a release.
const CII = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const RAM = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const XR = 'XRechnung 3.0 (CII)';
const standardProfiles = ['BASIC', 'EN 16931', 'EXTENDED', XR];
const dataProfiles = ['MINIMUM', 'BASIC-WL'];

function unique(parent, ns, name) {
    if (!parent) return null;
    const matches = [...parent.children].filter(el => el.namespaceURI === ns && el.localName === name);
    return matches.length === 1 ? matches[0] : null;
}

function scalar(element) {
    return element && !element.children.length ? element.textContent : null;
}

// These values are used transiently. Never include invoice text in the evidence.
export function invoiceTextMarkers(doc) {
    const root = unique(doc, CII, 'CrossIndustryInvoice');
    const header = unique(root, CII, 'ExchangedDocument');
    const trade = unique(root, CII, 'SupplyChainTradeTransaction');
    const settlement = unique(trade, RAM, 'ApplicableHeaderTradeSettlement');
    const totals = unique(settlement, RAM, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    return {
        'BT-1': scalar(unique(header, RAM, 'ID')),
        'BT-112': scalar(unique(totals, RAM, 'GrandTotalAmount')),
        'BT-115': scalar(unique(totals, RAM, 'DuePayableAmount')),
    };
}

export function invoiceContext(doc, profileOf, germanApplication) {
    const root = unique(doc, CII, 'CrossIndustryInvoice');
    const context = unique(root, CII, 'ExchangedDocumentContext');
    const guideline = unique(context, RAM, 'GuidelineSpecifiedDocumentContextParameter');
    const profileId = scalar(unique(guideline, RAM, 'ID'))?.trim() || '';
    const trade = unique(root, CII, 'SupplyChainTradeTransaction');
    const agreement = unique(trade, RAM, 'ApplicableHeaderTradeAgreement');
    function country(party) {
        const address = unique(unique(agreement, RAM, party), RAM, 'PostalTradeAddress');
        const value = scalar(unique(address, RAM, 'CountryID'));
        return /^[A-Z]{2}$/.test(value) ? value : null;
    }
    // BT-40 and BT-55. Neither a VAT number nor the address of a delivery,
    // representative or line item establishes a domestic transaction.
    const sellerCountry = country('SellerTradeParty');
    const buyerCountry = country('BuyerTradeParty');
    const domesticDE = sellerCountry === 'DE' && buyerCountry === 'DE';
    const domesticFR = sellerCountry === 'FR' && buyerCountry === 'FR';
    const application = germanApplication || domesticDE ? 'DE' : domesticFR ? 'FR' : null;
    return { profileId, profile: profileOf(profileId), sellerCountry, buyerCountry, domesticDE,
        application, applicationSource: germanApplication ? 'user' : application ? 'countries' : 'unknown' };
}

// BR-FX-DE-03, 1.10.0 p. 113. Only applicable to the named hybrid rules.
// Never change ISO PDF/A findings or the XML validator's severity levels.
const temporaryWarnings = new Set(['03', '04', '05', '06', '07', '08', '09', '14', '17', '21']);

// Annex 3.d (p. 96) and Annex 4.g (p. 112). The German scope changed
// from a country pair to intended use. The French scope remains FR/FR.
function checkNationalProfiles(record, modern, { sellerCountry, buyerCountry, application, profile, profileId }) {
    function domestic(code) {
        if ([sellerCountry, buyerCountry].some(country => country && country !== code)) return false;
        return sellerCountry && buyerCountry ? true : null;
    }
    const xr = !!xRechnungVersion(profileId);
    const known = xr || standardProfiles.includes(profile) || dataProfiles.includes(profile);
    function exclude(id, applies, prohibited, reason) {
        if (applies === false || (applies === null && !prohibited)) return;
        if (!known) record(id, 'national', null, 'Die Profilkennung (BT-24) fehlt, ist mehrdeutig oder unbekannt.');
        else if (applies === null) record(id, 'national', null, 'Anwendungsbereich offen. ' + reason);
        else record(id, 'national', !prohibited, reason);
    }
    const german = modern ? (application ? application === 'DE' : null) : domestic('DE');
    for (const [id, name] of [['DE-01', 'MINIMUM'], ['DE-02', 'BASIC-WL']]) {
        exclude(id, german, profile === name, modern
            ? `${name} ist als E-Rechnung für deutsche Umsatzsteuerzwecke ausgeschlossen.`
            : `Bei DE/DE ist das Profil ${name} ausgeschlossen.`);
    }
    exclude('FR-01', domestic('FR'), xr, 'Bei FR/FR ist das Referenzprofil XRECHNUNG ausgeschlossen.');
}

function relationshipCheck({ profile, application }, relationship) {
    if (!relationship) return [false, 'Der primäre XML-Anhang hat keine lesbare /AFRelationship.'];
    if (dataProfiles.includes(profile)) return [relationship === 'Data', `Für ${profile} gilt /Data.`];
    if (!standardProfiles.includes(profile)) return [null, 'Das XML-Profil ist nicht eindeutig unterstützt.'];
    if (profile === XR && application === 'FR') return [null, 'Für XRechnung gibt es keine französische Zuordnung.'];
    if (application === 'DE' || profile === XR) return [relationship === 'Alternative',
        `Für ${profile} ist in der deutschen Anwendung /Alternative vorgeschrieben.`];
    if (relationship === 'Alternative') return [true, '/Alternative ist in beiden Anwendungstabellen vorgesehen.'];
    if (['Source', 'Data'].includes(relationship)) return [null, application === 'FR'
        ? 'Die französische Anwendung lässt diesen Wert abhängig von Erzeugungsweg und Inhalt zu. Bitte prüfen.'
        : 'Ohne eindeutigen Anwendungskontext bleibt die Beziehung offen. Für die deutsche Anwendung ist /Alternative erforderlich.'];
    return [false, 'Die Beziehung ist in keiner der beiden Anwendungstabellen vorgesehen.'];
}

export function assessHybrid(context, { attachments, presentation, relationship, filename, xmpFilename, currentConvention, facturX, level, metadata }) {
    const { profile, domesticDE } = context;
    const supported = standardProfiles.includes(profile) || dataProfiles.includes(profile);
    const expected = profile === XR ? 'xrechnung.xml' : 'factur-x.xml';
    const expectedXmp = level === 'XRECHNUNG' ? 'xrechnung.xml' : 'factur-x.xml';
    const [relationMatches, reason] = relationshipCheck(context, relationship);
    const versions = {};
    for (const release of ['2.5.2', '2.6.0']) {
        const modern = release === '2.6.0';
        const rules = [];
        function record(number, stage, satisfied, message) {
            const warning = ['10', '15', '22'].includes(number) || (!modern && ['11', '14'].includes(number));
            const relaxed = modern && domesticDE && temporaryWarnings.has(number);
            const status = satisfied == null ? 'unknown' : satisfied ? 'pass' : warning || relaxed ? 'warning' : 'fail';
            const rule = { id: number.startsWith('§') ? number : 'BR-HYBRID-' + number, stage, status, message };
            if (relaxed && status === 'warning') rule.exception = 'BR-FX-DE-03';
            if (!modern && domesticDE && number === '03' && status === 'fail') {
                rule.message += ' Die Ausnahme BR-FX-DE-03 in 2.5.2 setzt die erfolgreiche Prüfung aller deutschen Geschäftsregeln voraus. Dieser Nachweis fehlt.';
            }
            rules.push(rule);
        }
        checkNationalProfiles(record, modern, context);
        checkHybridXmp(record, context, metadata);
        checkAttachments(record, modern, attachments, context.application);
        if (modern) record('21', 'presentation', presentation.satisfied, presentation.message);
        record('11', 'embedding', relationMatches, `${relationship ? '/' + relationship : 'Angabe fehlt'}. ${reason}`);
        // Distinguish the permitted metadata value (-08), the actual name
        // (-13), and the identity of those two names (-14).
        const checkXmp = !!metadata.extension && supported;
        const checkFile = currentConvention && supported && filename;
        record('08', 'metadata', checkXmp ? xmpFilename === expectedXmp : null, checkXmp
            ? `fx:DocumentFileName muss für diese Metadaten „${expectedXmp}“ lauten.`
            : 'Die Namensvorgabe für fx:DocumentFileName lässt sich nicht eindeutig bestimmen.');
        record('13', 'embedding', checkFile ? filename === expected : null, checkFile
            ? `Der primäre XML-Anhang muss für dieses Profil „${expected}“ heißen.`
            : 'Der tatsächliche oder der vorgeschriebene Name des primären XML-Anhangs ist unklar.');
        const comparable = facturX && filename && xmpFilename;
        record('14', 'metadata', comparable ? xmpFilename === filename : null, comparable
            ? `Dateiname „${filename}“ und fx:DocumentFileName „${xmpFilename}“ müssen exakt übereinstimmen.`
            : 'Dateiname oder fx:DocumentFileName fehlt oder ist nicht eindeutig lesbar.');
        rules.sort((a, b) => a.id.localeCompare(b.id));
        const status = ['fail', 'unknown', 'warning', 'pass'].find(value => rules.some(r => r.status === value));
        versions[release] = { release, status, rules };
    }
    return { ...context, relationship, filename, xmpFilename, attachments, presentation, versions };
}
