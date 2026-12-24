// Final KoSIT configuration for each retired CIUS identifier. BT-24 does
// not specify an individual patch or technical release within that series.
const editions = [
    ['1.1', '2018-08-31', '44fc4d1cbba21498dd33cb3c22d5e5f6480329b8cff65e822ee86500c0e35d08'],
    ['1.2.2', '2019-12-30', 'b9624c9f1c936e09ba99642b182b364aade921c95ffb6405e1ae49a4655b1740'],
    ['2.0.1', '2020-12-31', '2a8db484476854c7106196b1c214a3a5a30eea54438b3955d4647a9abeaf4415'],
    ['2.1.1', '2021-11-15', '837e77099cfd0a0b199fe2ebe78269ca29d01d99c038efed946d8a02806ce799'],
    ['2.2.0', '2022-11-15', 'cd77d613f58d48df2bbcccbe53b636ac447d65f3914c1cbc3fa3a1edb1955a5b'],
    ['2.3.1', '2023-05-12', '631c975abe8a7aa8258c5192fa68bc2d629cdfca1109379fac1349c079baae7a']
];

export const XR_ARCHIVES = Object.freeze(Object.fromEntries(editions.map(([release, date, sha256]) => {
    const version = release.split('.').slice(0, 2).join('.');
    const id = 'urn:cen.eu:en16931:2017#compliant#urn:xoev-de:kosit:standard:xrechnung_' + version;
    // The 2018 configuration matches *any* EN 16931 prefix. Only accept
    // explicit 1.1 identifiers (published, corrected and Peppol spellings).
    const ids = Object.freeze(version === '1.1' ? [
        'urn:ce.eu:en16931:2017:xoev-de:kosit:standard:xrechnung_1.1',
        'urn:cen.eu:en16931:2017:xoev-de:kosit:standard:xrechnung_1.1', id
    ] : [id]);
    const file = 'validator-configuration-xrechnung_' + release + '_' + date + '.zip';
    const url = 'https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/download/release-' + date + '/' + file;
    return [version, Object.freeze({ version, release, date, sha256, file, url, profileId: ids[0], ids })];
})));

export const XR_ASSETS = 'xrechnung-historical';
export const XR_PACKS = Object.freeze(Object.values(XR_ARCHIVES).flatMap(archive =>
    ['cii', 'ubl-invoice', 'ubl-creditnote'].map(syntax => {
        const cii = syntax === 'cii';
        const kind = cii ? 'CII' : 'UBL';
        const root = cii ? 'CrossIndustryInvoice' : syntax === 'ubl-invoice' ? 'Invoice' : 'CreditNote';
        const scenario = cii ? 'CII' : 'UBL ' + root;
        const key = XR_ASSETS + '/' + archive.version;
        const schemaKey = cii ? 'xrechnung' : 'xrechnung-ubl';
        const schema = cii ? 'CrossIndustryInvoice_100pD16B.xsd' : 'maindoc/UBL-' + root + '-2.1.xsd';
        const separate = !cii && archive.version !== '2.3';
        const stages = Object.freeze([
            Object.freeze({ key: 'cen', sef: 'cen-' + kind.toLowerCase() + '.sef.gz' }),
            Object.freeze({ key: 'xrechnung', sef: 'xr-' + (separate ? syntax : kind.toLowerCase()) + '.sef.gz' })
        ]);
        return Object.freeze({
            archive, key: key + '/' + syntax, assetKey: key, syntax, root, schema, schemaKey, stages,
            scenario: 'EN16931 ' + (archive.version.startsWith('1.') ? 'CIUS ' : '') + 'XRechnung (' + scenario + ')',
            label: 'XRechnung ' + archive.version + ' (' + kind + ')',
            scope: 'Historische XRechnung ' + archive.version + ' CIUS (' + scenario + ') XML'
        });
    })));

export const XR_ASSET_PATHS = Object.freeze([...new Set(XR_PACKS.flatMap(p =>
    ['manifest.json', ...p.stages.map(s => s.sef)].map(file => p.assetKey + '/' + file)))]);
