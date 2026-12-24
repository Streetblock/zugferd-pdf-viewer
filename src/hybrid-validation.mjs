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

// BR-HYBRID-02 in both editions. A missing or ambiguous XMP value cannot
// identify a profile. Its metadata findings are reported independently.
export function declaredPdfAProfile({ part, conformance }) {
    if (part === '3' && ['A', 'B', 'U'].includes(conformance)) return '3' + conformance.toLowerCase();
    if (part === '4' && conformance === 'F') return '4f';
    return null;
}

// The current local engine emits only partial/invalid. A future complete
// validator must attest to the declared profile and supply closed findings.
export function completePdfA(pdfA, profile) {
    return !!profile && profile === pdfA?.profile && pdfA.status === 'valid' && pdfA.coverage === 'complete'
        && Array.isArray(pdfA.rules) && pdfA.rules.some(r => r.status === 'pass')
        && pdfA.rules.every(r => ['pass', 'not-applicable'].includes(r.status));
}

function checkEnvelope(record, { pdfA, metadata, presentation }) {
    // Reached only after selectInvoice has parsed a unique CII document.
    // Painted text is evidence for -21, never proof of human readability.
    const evidence = presentation.satisfied === true ? 'Rechnungsmerkmale sind als PDF-Text erkennbar.'
        : presentation.satisfied === false ? 'Die Seiten enthalten großflächige Rasterbilder.'
        : 'Die sichtbare Rechnungsdarstellung ist nicht sicher erkennbar.';
    record('01', 'envelope', 'info', 'Eine maschinenlesbare CII-XML wurde aus dem PDF gelesen. '
        + evidence + ' Bitte prüfen Sie die Lesbarkeit der Rechnung im Original-PDF.');

    const { part, conformance } = metadata;
    const profile = declaredPdfAProfile(metadata);
    if (!profile && part && (!['3', '4'].includes(part) || conformance)) {
        record('02', 'pdf', false, 'Die PDF/A-Kennung ist unzulässig. Erlaubt sind PDF/A-3a, -3b, -3u und -4f.');
    } else if (pdfA?.status === 'invalid') {
        record('02', 'pdf', false, 'Mindestens eine PDF/A-Regel ist verletzt. Die Einzelbefunde stehen in der PDF/A-Prüfung.');
    } else if (completePdfA(pdfA, profile)) {
        record('02', 'pdf', true, `PDF/A-${profile} vollständig geprüft.`);
    } else {
        // The local validator currently only implements a subset of PDF/A-3.
        // Even a clean run of that subset cannot certify the container.
        record('02', 'pdf', null, !profile ? 'Das PDF/A-Profil ist nicht eindeutig feststellbar.'
            : profile === '4f' ? 'PDF/A-4f ist zulässig. Die Prüfung dieses Profils wird noch nicht unterstützt.'
            : `PDF/A-${profile} ist angegeben. Die Teilprüfung belegt keine vollständige Konformität.`);
    }
}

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
        if (applies === false || (applies === null && known && !prohibited)) {
            record(id, 'national', 'not-applicable', 'Kein anwendbarer nationaler Ausschluss für dieses Profil.');
        } else if (!known) record(id, 'national', null, 'Die Profilkennung (BT-24) fehlt, ist mehrdeutig oder unbekannt.');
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

function relationshipCheck({ profileId, profile, application }, relationship) {
    if (!relationship) return [false, 'Der primäre XML-Anhang hat keine lesbare /AFRelationship.'];
    // Both §6.2.2 tables exclude Supplement and Unspecified for the primary
    // invoice, regardless of whether BT-24 or the national context is known.
    if (!['Alternative', 'Source', 'Data'].includes(relationship)) {
        return [false, 'Kein aufgeführtes Profil erlaubt diesen Wert für die primäre Rechnungsdatei.'];
    }
    // §7.7 is independent of the installed XML ruleset and BR-HYBRID-FR-01.
    if (xRechnungVersion(profileId)) return [relationship === 'Alternative',
        'Für das Referenzprofil XRECHNUNG gilt gemäß § 7.7 immer /Alternative.'];
    if (dataProfiles.includes(profile)) return [relationship === 'Data', `Für ${profile} gilt /Data.`];
    if (!standardProfiles.includes(profile)) {
        if (application === 'DE' && relationship === 'Source') {
            return [false, 'Kein aufgeführtes Profil erlaubt /Source in der deutschen Anwendung.'];
        }
        return [null, 'Das XML-Profil ist nicht eindeutig unterstützt.'];
    }
    if (application === 'DE') return [relationship === 'Alternative',
        `Für ${profile} ist in der deutschen Anwendung /Alternative vorgeschrieben.`];
    if (relationship === 'Alternative') return [true,
        '/Alternative ist in beiden Anwendungstabellen vorgesehen. Bitte prüfen Sie die inhaltliche Gleichwertigkeit von PDF und XML.'];
    const scope = application === 'FR' ? '' : 'Die nationale Anwendung ist offen. In Deutschland ist /Alternative erforderlich. ';
    return [null, scope + (relationship === 'Source'
        ? 'Für /Source in Frankreich ist zu prüfen, ob das PDF aus der XML erzeugt wurde und dieselben Rechnungsdaten enthält.'
        : 'Für /Data in Frankreich ist zu prüfen, ob das PDF mehr Rechnungsdaten als die XML enthält und die gemeinsamen Angaben übereinstimmen.')];
}

function versionStatus(rules, key) {
    if (rules.some(r => r[key] === 'fail')) return 'fail';
    // Only the two content comparisons are manual. An unresolved automatic
    // check (including -21) still prevents a technical pass.
    if (rules.some(r => r[key] === 'unknown' || (r[key] === 'manual' && r.stage !== 'comparison'))) return 'unknown';
    return rules.some(r => r[key] === 'warning') ? 'warning' : 'pass';
}

export function assessHybrid(context, { attachments, presentation, pdfA, relationship, filename, xmpFilename,
    legacyConvention, level, metadata, compatibilityMode = false }) {
    const { profile, domesticDE } = context;
    const xr = !!xRechnungVersion(context.profileId);
    const supported = xr || standardProfiles.includes(profile) || dataProfiles.includes(profile);
    const legacy = legacyConvention && !xr;
    const expected = xr ? 'xrechnung.xml' : legacy ? 'zugferd-invoice.xml' : 'factur-x.xml';
    const expectedXmp = legacy ? 'zugferd-invoice.xml' : level === 'XRECHNUNG' ? 'xrechnung.xml' : 'factur-x.xml';
    const property = legacyConvention ? 'zf:DocumentFileName' : 'fx:DocumentFileName';
    const [relationMatches, reason] = relationshipCheck(context, relationship);
    const versions = {};
    for (const release of ['2.5.2', '2.6.0']) {
        const modern = release === '2.6.0';
        const rules = [];
        function record(number, stage, outcome, message, candidate) {
            const warning = ['10', '15', '22'].includes(number) || (!modern && ['11', '14'].includes(number));
            const relaxed = modern && domesticDE && temporaryWarnings.has(number);
            const severity = number === '01' ? 'info' : warning ? 'warning' : 'fatal';
            const strictSeverity = relaxed ? 'warning' : severity;
            const strictStatus = outcome === true ? 'pass' : outcome === false ? (strictSeverity === 'warning' ? 'warning' : 'fail')
                : ['info', 'manual', 'not-applicable'].includes(outcome) ? outcome : 'unknown';
            // The national transition is part of the specification. A viewer
            // preference is separate and never alters the recorded strict result.
            const compatible = compatibilityMode === true && modern && strictStatus === 'fail' && !!candidate;
            const status = compatible ? 'warning' : strictStatus;
            const effectiveSeverity = compatible ? 'warning' : strictSeverity;
            const rule = { id: number.startsWith('§') ? number : 'BR-HYBRID-' + number,
                stage, status, strictStatus, severity, effectiveSeverity, message };
            if (compatible) rule.compatibility = candidate;
            if (relaxed && (status === 'warning' || status === 'manual')) rule.exception = 'BR-FX-DE-03';
            if (!modern && domesticDE && ['02', '03'].includes(number) && status === 'fail') {
                rule.message += ' Die Ausnahme BR-FX-DE-03 in 2.5.2 setzt die erfolgreiche Prüfung aller deutschen Geschäftsregeln voraus. Dieser Nachweis fehlt.';
            }
            rules.push(rule);
        }
        checkEnvelope(record, { pdfA, metadata, presentation });
        checkNationalProfiles(record, modern, context);
        checkHybridXmp(record, context, metadata);
        checkAttachments(record, modern, attachments, context.application);
        if (modern) {
            record('17', 'comparison', 'manual', 'Sind alle fachlichen XML-Rechnungsdaten im PDF mit derselben Bedeutung lesbar? Rein technische Angaben sind ausgenommen.');
            record('18', 'comparison', 'manual', 'Widersprechen Angaben im PDF oder in Anhängen der XML-Rechnung? Stehen Pflichtangaben ausschließlich dort?');
            record('21', 'presentation', presentation.satisfied, presentation.message);
        }
        const dataExample = context.application === 'DE' && relationship === 'Data'
            && !xr && ['BASIC', 'EN 16931', 'EXTENDED'].includes(profile);
        record('11', 'embedding', relationMatches, `${relationship ? '/' + relationship : 'Angabe fehlt'}. ${reason}`, dataExample ? 'Data' : undefined);
        // Distinguish the permitted metadata value (-08), the actual name
        // (-13), and the identity of those two names (-14).
        const checkXmp = (legacy || !!metadata.extension) && supported;
        // §6.2 and §6.3.1 refer to /F. A conflicting /UF is independently
        // reported under -12. Missing XMP cannot excuse an impossible name.
        const listed = ['xrechnung.xml', 'factur-x.xml', 'zugferd-invoice.xml'].includes(filename);
        const uncertainLegacy = !metadata.namespace && !xr && filename === 'zugferd-invoice.xml';
        const checkFile = filename && (!listed || (supported && !uncertainLegacy));
        record('08', 'metadata', checkXmp ? xmpFilename === expectedXmp : null, checkXmp
            ? `${property} muss für diese Metadaten „${expectedXmp}“ lauten.`
            : `Die Namensvorgabe für ${property} lässt sich nicht eindeutig bestimmen.`);
        record('13', 'embedding', checkFile ? filename === expected : null, checkFile
            ? supported ? `Der primäre XML-Anhang muss für dieses Profil „${expected}“ heißen.`
                : 'Dieser Name ist für keinen primären XML-Anhang zugelassen.'
            : 'Der tatsächliche oder der vorgeschriebene Name des primären XML-Anhangs ist unklar.');
        const comparable = filename && xmpFilename;
        record('14', 'metadata', comparable ? xmpFilename === filename : null, comparable
            ? `Dateiname „${filename}“ und ${property} „${xmpFilename}“ müssen exakt übereinstimmen.`
            : `Dateiname oder ${property} fehlt oder ist nicht eindeutig lesbar.`);
        rules.sort((a, b) => a.id.localeCompare(b.id));
        versions[release] = { release, status: versionStatus(rules, 'status'), strictStatus: versionStatus(rules, 'strictStatus'), rules };
    }
    return { ...context, compatibilityMode, relationship, filename, xmpFilename, attachments, presentation, versions };
}
