// Both CIUS scenarios share the same two stylesheets. Their root schemas
// and KoSIT severity overrides differ and must never share a validator key.
export const UBL_PROFILE = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
export const UBL_BASIC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
export const UBL_ASSETS = 'xrechnung-ubl';
export const UBL_CONFIG_HASH = '2530cd107c414511c5d0462ec10f886910395abfca820db82e83d70bf01221a8';
const stages = Object.freeze([
    Object.freeze({ key: 'cen', source: 'resources/ubl/2.1/xsl/EN16931-UBL-validation.xsl', sef: 'cen.sef.json' }),
    Object.freeze({ key: 'xrechnung', source: 'resources/xrechnung/3.0.2/xsl/XRechnung-UBL-validation.xsl', sef: 'xrechnung.sef.json' })
]);
export const UBL_PACKS = Object.freeze(['Invoice', 'CreditNote'].map(root => {
    const syntax = 'ubl-' + root.toLowerCase();
    return Object.freeze({
        key: 'xrechnung-' + syntax, assetKey: UBL_ASSETS, syntax, root,
        namespace: 'urn:oasis:names:specification:ubl:schema:xsd:' + root + '-2',
        label: 'XRechnung 3.0 (UBL)', scope: 'XRechnung 3.0 CIUS (UBL ' + root + ') XML',
        schema: 'maindoc/UBL-' + root + '-2.1.xsd', stages,
        customLevels: Object.freeze({ 'BR-CL-23': 'warning', 'BR-CL-21': 'warning',
            ...(root === 'Invoice' ? { 'UBL-CR-646': 'error' } : {}) })
    });
}));
