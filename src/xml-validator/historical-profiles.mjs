// Original German FeRD archives, kept outside the repository. BT-24 does
// not distinguish these editions. They require an explicit release selection.
const cen21 = { file: 'historical/EN16931-CII.sef.json',
    hash: '365a095af579cb1736c775c055cb09213d91c0cb681ff4569b685987bd3458dc' };
const cen22 = { file: 'historical/EN16931-CII-2.2.sef.json',
    hash: '49b206d830e8dd78c62442999d13dbf994cf60c651717e6771a8a4ca3865d44b' };
const en = 'urn:cen.eu:en16931:2017';
const fx = 'urn:factur-x.eu:1p0:';
// The 2.1 and 2.1.1 version tables (§5.3) retain the earlier ZUGFeRD URNs.
const zf = 'urn:zugferd.de:2p0:';
export const historicalProfiles = {
    BASIC: [en + '#compliant#' + fx + 'basic', en + '#compliant#' + zf + 'basic'],
    EN16931: [en],
    EXTENDED: [en + '#conformant#' + fx + 'extended', en + '#conformant#' + zf + 'extended'],
    MINIMUM: [fx + 'minimum', zf + 'minimum'],
    'BASIC-WL': [fx + 'basicwl', zf + 'basicwl'],
};

// ZUGFeRD 2.0.1, §4.3.4 and technical annex BT-24. Five profile
// identifiers select three shared rule sets. No separate CEN stylesheet.
const profiles201 = Object.fromEntries(Object.entries(historicalProfiles).map(([label, ids]) => [label, [ids.at(-1)]]));
const groups201 = { BASIC: 'EN16931', EN16931: 'EN16931', EXTENDED: 'EXTENDED',
    MINIMUM: 'BASICWL_MINIMUM', 'BASIC-WL': 'BASICWL_MINIMUM' };

// 2.2 (technical annex p. 29) and the 2.3 code lists only accept the canonical identifiers.
const canonicalProfiles = Object.fromEntries(Object.entries(historicalProfiles).map(([label, ids]) => [label, [ids[0]]]));
export const historicalArchives = {
    '2.0.1': { profiles: profiles201, file: 'ZUGFeRD201.zip', base: 'ZUGFeRD201/', ext: 'sch',
        hash: '0f0d036b75eef0e3a6c8f364ad4a6bdb1f3cf8342a0117b40cb44fec5ee12d42' },
    '2.1': { cen: cen21, profiles: historicalProfiles, file: 'ZUGFeRD21_DE.zip', base: 'DE/', ext: 'scmt',
        hash: 'e16a3eb38169e8faa0647720dc6103a04130aa447046d1ecaa2a1d6a07b2e3f5' },
    '2.1.1': { cen: cen21, profiles: historicalProfiles, file: 'ZUGFeRD211_DE.zip', base: 'ZUGFeRD211_DE/', ext: 'sch',
        hash: 'f143f9d540a4eddf0d9e9af292fabdb48c0937a6d42108a60fd0aa4993b712be' },
    '2.2': { cen: cen22, profiles: canonicalProfiles, file: 'ZF22_DE.zip', base: '', ext: 'sch',
        hash: 'fc57ef4251d507cb324ed161eddb52bba1260dd0302c8bcdb96d922d98ba772f' },
    '2.3': { profiles: canonicalProfiles, file: 'ZF23_DE.zip', base: '', facturX: '1.07', fileVersion: '1.0.07',
        hash: '6b0b1a147c75dfc3f26fecf2bcb147b52a9867ba12ec1e6d3762ebe58b1150f6' },
    // FeRD went directly to 2.3.2 to align with Factur-X. Its code lists restore the older 2p0 identifiers.
    '2.3.2': { profiles: historicalProfiles, file: 'ZF232_DE.zip', base: '', facturX: '1.07.2',
        hash: '9c2a1cbfe34a79e7f3b940e08df1dfb6a5a885484bf463100dabdbf981655755' },
    '2.3.3': { profiles: historicalProfiles, file: 'ZF233_DE.zip', base: '', facturX: '1.07.3',
        hash: 'c057f4467fe95024cb43e4f88a1f8715c87b4c3087d27d7b6fb8c9b97f651446' },
    '2.4': { profiles: historicalProfiles, file: 'ZF24_DE.zip', base: 'DE/', facturX: '1.08',
        hash: '132e2f539bf6bd914e0880383aa818b4efd9d8162c3d7d3a76a7ffd73bdb3962' },
    // Both releases were distributed as ZF25_DE.zip. The 11 June correction
    // (Factur-X 1.09.1) changes EXTENDED.sch, not the bundled XSLTs.
    '2.5': { profiles: historicalProfiles, file: 'ZF25_DE.zip', base: '', facturX: '1.09', schematron: true,
        hash: '9128d2165d7609f088b5c8b3c21cf1037fa0d1629c31fde85b55f07c305676b1' },
    '2.5.1': { profiles: historicalProfiles, file: 'ZF25_DE_Corrigendum_1.zip', base: '', facturX: '1.09.1',
        fileVersion: '1.09', schematron: true, hash: '48f216db889e62afeae69aba29d1641bf4a804766eb20b3aefa17a26416bc43c' },
};

export const cenAsset = release => historicalArchives[release].cen?.file;

export function profileFiles(release, label) {
    const { base, ext, facturX, fileVersion = facturX, schematron } = historicalArchives[release];
    if (facturX) {
        const index = ['MINIMUM', 'BASIC-WL', 'BASIC', 'EN16931', 'EXTENDED'].indexOf(label);
        const stem = 'Factur-X_' + fileVersion + '_' + label.replace('-', '');
        const legacyLayout = facturX.startsWith('1.07');
        const prefix = base + 'Schema/' + index + (legacyLayout ? '. ' : '_') + stem + '/';
        // In 2.3 the ZIP entries include the version but all five XSLTs
        // request an unversioned URI. Bind that URI only to the pinned file.
        if (release === '2.3') {
            const xslt = 'FACTUR-X_' + fileVersion + '_' + label;
            return { group: label, prefix, schema: stem + '.xsd', folder: prefix + '_XSLT_' + label.replace('-', '') + '/',
                ruleFile: xslt + '.xslt', codeFile: xslt + '_codedb.xml', codeUri: 'FACTUR-X_' + label + '_codedb.xml' };
        }
        if (schematron) return { group: label, prefix, schema: stem + '.xsd', folder: prefix,
            ruleFile: stem + '.sch', codeFile: stem + '_codedb.xml' };
        const schema = (legacyLayout ? stem : 'FACTUR-X_' + label) + '.xsd';
        return { group: label, prefix, schema, folder: prefix + '_XSLT_' + label + '/',
            ruleFile: 'FACTUR-X_' + label + '.xslt', codeFile: 'FACTUR-X_' + label + '_codedb.xml' };
    }
    const legacy = release === '2.0.1';
    const group = legacy ? groups201[label] : label;
    const prefix = base + 'Schema/' + (group === 'BASICWL_MINIMUM' ? 'BASICWL und MINIMUM' : group) + '/';
    const stem = legacy ? 'zugferd2p0_' + group.toLowerCase() : 'FACTUR-X_' + group;
    return { group, prefix, schema: stem + '.xsd', folder: legacy ? prefix : prefix + 'Schematron/',
        ruleFile: stem + '.' + ext, codeFile: stem + '_codedb.xml' };
}

export function planAsset(release, label) {
    // Keep distinct filenames for 2.5 and 2.5.1, even for the four identical
    // profiles. A standalone Node call must not claim an uninstalled archive.
    // Only three profile packages are byte-identical across 2.1 and 2.1.1.
    const shared = ['2.1', '2.1.1'].includes(release) && ['BASIC', 'BASIC-WL', 'MINIMUM'].includes(label);
    return 'historical/' + profileFiles(release, label).group + (shared ? '' : '-' + release) + '.json';
}

export function historicalAssets(release) {
    const plans = Object.keys(historicalArchives[release].profiles).map(label => planAsset(release, label));
    if (cenAsset(release)) plans.push(cenAsset(release));
    return [...new Set(plans)];
}

// The catalogue is only a list of names. Neither filenames, release identifiers
// nor integrity checks used for validation are supplied by the catalogue.
export function completeReleases(names) {
    return Object.keys(historicalArchives).filter(release =>
        historicalAssets(release).every(name => names.has(name)));
}

// xslt3 records the compilation time and a related export checksum.
// Pin the complete executable content independently of both.
function executable(sef) {
    const { buildDateTime, 'Σ': checksum, ...compiled } = sef;
    return compiled;
}
export function cenContent(sef) {
    return JSON.stringify(executable(sef));
}
export function planContent(plan) {
    return JSON.stringify({ ...plan, sef: executable(plan.sef) });
}
export const assetHashes = Object.freeze({
    'historical/BASIC-2.5.json': '5f98e165ea4d1060f22cd9352bd62343b700b3c7e00c4e5e29f5e44fb5a950fb',
    'historical/EN16931-2.5.json': 'c8d038b5118efe9ebdd0b4fcb911721e4e20ef5eb9b2544ad433e1109cff51cf',
    'historical/EXTENDED-2.5.json': '6bb37860f68f1bc9f6ceb5e2daaddda6519227916bd579ec2c91943e0e77f2b1',
    'historical/MINIMUM-2.5.json': '1f6f7378a0c440801c2e7465c159d185d5d43a398b30a3245abbb674f4bcc781',
    'historical/BASIC-WL-2.5.json': '8e57fca830bfb836f7f8c67b74b5c9d84237a7285f38bf34ee921f44eeeb2dab',
    'historical/BASIC-2.5.1.json': '5f98e165ea4d1060f22cd9352bd62343b700b3c7e00c4e5e29f5e44fb5a950fb',
    'historical/EN16931-2.5.1.json': 'c8d038b5118efe9ebdd0b4fcb911721e4e20ef5eb9b2544ad433e1109cff51cf',
    'historical/MINIMUM-2.5.1.json': '1f6f7378a0c440801c2e7465c159d185d5d43a398b30a3245abbb674f4bcc781',
    'historical/BASIC-WL-2.5.1.json': '8e57fca830bfb836f7f8c67b74b5c9d84237a7285f38bf34ee921f44eeeb2dab',
    'historical/EXTENDED-2.5.1.json': 'd1a3541507b451464360dedca3c78456f0f983f7b577b73fc90d970f32e17506',
    'historical/BASIC-2.4.json': 'b5d5d3b019f91b729f1b7b2308964226afe3a3c890757cba8d462d5ba6149752',
    'historical/EN16931-2.4.json': 'f17414f0ce9e3a3812cdee1bc343e4d4d92c30d2251fd668da91350cd8e47e38',
    'historical/EXTENDED-2.4.json': '2417df5792aa7289f6fdb1fa520c307dd58ee71066842b95cc943b2734cd867f',
    'historical/MINIMUM-2.4.json': '5626242ee180a1f7720b2b4b01acbf4bcb76d70432a62f93169cb081b3702c60',
    'historical/BASIC-WL-2.4.json': 'ebee2f5a27cd15785730aa8253f48bed88b8053fe8b626616be9f1cc41ab382f',
    'historical/BASIC-2.3.json': '7cbf0b1716de024ccfca50eb17bd9d3ccbf65f1fa07aa81f1d364db40629c2c5',
    'historical/EN16931-2.3.json': 'db991dcd347418a4e04f2bf27c680f8067152f60eb11b7ace9828a23dc663b26',
    'historical/EXTENDED-2.3.json': '4284ca784d7533135c47001fc00f24bdc68934869f16ae561431d7ea555e45fe',
    'historical/MINIMUM-2.3.json': '758d2bdcf4b7ab9841818f0787c40b9b0644228eb478bb63e1a1acc9770da424',
    'historical/BASIC-WL-2.3.json': 'ef61533d1f1ba84de0e962860bc95046bbaadc318a1b405bddc45eeab5cc1089',
    'historical/BASIC-2.3.2.json': 'e2bcf92e0ca9e4d2b0cf85eed5b0f3e1397fe3b90ad9d5a29f6cc7e5bf4cd342',
    'historical/EN16931-2.3.2.json': 'b6e0e5c300a8857b60f6c006a0d297293fb097963a43a9351941cb42f3a84811',
    'historical/EXTENDED-2.3.2.json': 'cb7e412ad065b6cfba22b4c1b5b85f42eb74014dad5c857cbacf8c4ee6d4c172',
    'historical/MINIMUM-2.3.2.json': '25ff95f9a8ed98c2caf33fa099c85152ac8b554189194e2b06c0468f019e41e6',
    'historical/BASIC-WL-2.3.2.json': '8770fefdaa22019e0a2839f5df2b09aff5ef7053f4a80b8c9eedfd94bd6f714a',
    'historical/BASIC-2.3.3.json': '73b7dfe51a53722743c02c75994dd9d0e1f58fafccaf116fc47f4deccc36d5c2',
    'historical/EN16931-2.3.3.json': '2babb37344357e7cbf9febae78cd72301fa01357203bc4da30c9eae821feff9d',
    'historical/EXTENDED-2.3.3.json': '25e1f06cce5b5117c4116495d6d7017cc78c1608679333fa3fa1f265690e767a',
    'historical/MINIMUM-2.3.3.json': '9bd4944ea26376f7ca31c73e7aa96134184bfa111e1704029c76db42bd72ccd0',
    'historical/BASIC-WL-2.3.3.json': '42fc0c910da2b1dc49074f7b9ec1e6151bdda57c08382b048c29695978fbb9ec',
    'historical/EN16931-2.0.1.json': '0039d83d9359becd587ddf3d099cb27cb88aaba89709bcb0eedd5cc3309db867',
    'historical/EXTENDED-2.0.1.json': '5185c2242cc460a6e5b14d00451ffde81bf51c1b8a88ee49d86bb3cadb4c3230',
    'historical/BASICWL_MINIMUM-2.0.1.json': 'd1afb08167954960583bbd89051520186ec197a7d091d26f4198c17761941136',
    'historical/BASIC.json': '05e403ab67bb99b4927b725179d8c8862e43e0e3d7874addd1394e9c83e8565d',
    'historical/EN16931-2.1.json': 'd005f2789d85c79348c903a50a0dedaedb4c77097e50fa7a944534c387654876',
    'historical/EN16931-CII.sef.json': '8b669e66a09ab1f0c39c4617d25b16fdc38fa786e9300d27539d6bd49b6c20e5',
    'historical/EXTENDED-2.1.json': 'bda0e1ff1732879f362b17dfc22cebb5a3a9f2061370bd9ddd07b645eb8aa6ef',
    'historical/MINIMUM.json': 'df9a1088db993a4477deb111b2e031ac1355e5aa74929f36711f1c8b1539265d',
    'historical/BASIC-WL.json': '13bdbc1e6ec42b4a08a1d7c9e5d98ce64d04ec2ba18d841fccdea3dbeb4a067e',
    'historical/EN16931-2.1.1.json': '3b7ea9a409c08f4d11c0f6d67962107dd5c80114f5a0cd99201891ae562f59ad',
    'historical/EXTENDED-2.1.1.json': 'b9c9118ed9bb34467034afdccfda4b010e2503cef15556fa4ff55679afe1d0bb',
    'historical/BASIC-2.2.json': 'de466890a9f1e84496634d819d86d587e4e873db943b1b8432792fa4add14c1d',
    'historical/EN16931-2.2.json': '3be9d81cf771af73a37519016d9896af7624e338c15830bc69d0b2e79103fc00',
    'historical/EN16931-CII-2.2.sef.json': '789cdecd0dd19efabb30aacbfd1144acef79984cfb06a139adedf90d9eada38a',
    'historical/EXTENDED-2.2.json': 'fdf295ad4b53a7a09bdee2b8733017674c5e8a6914d081613439b61655e65d5d',
    'historical/MINIMUM-2.2.json': '27852d9e38af9a68c2a540bbb869ceb1f86edf8f46f132482f9f3bfc976b811f',
    'historical/BASIC-WL-2.2.json': '429fe63ac8493082a2aef54cab74656307a0e4c4c8931f5ae7f57207ad77755d',
});
