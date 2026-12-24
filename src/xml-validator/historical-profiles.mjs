// Original German FeRD archives, kept outside the repository. BT-24 does
// not distinguish these editions. They require an explicit release selection.
const cen21 = { file: 'historical/EN16931-CII.sef.json',
    hash: '365a095af579cb1736c775c055cb09213d91c0cb681ff4569b685987bd3458dc' };
const cen22 = { file: 'historical/EN16931-CII-2.2.sef.json',
    hash: '49b206d830e8dd78c62442999d13dbf994cf60c651717e6771a8a4ca3865d44b' };
export const historicalArchives = {
    '2.1': { cen: cen21, file: 'ZUGFeRD21_DE.zip', base: 'DE/', ext: 'scmt', hash: 'e16a3eb38169e8faa0647720dc6103a04130aa447046d1ecaa2a1d6a07b2e3f5' },
    '2.1.1': { cen: cen21, file: 'ZUGFeRD211_DE.zip', base: 'ZUGFeRD211_DE/', ext: 'sch', hash: 'f143f9d540a4eddf0d9e9af292fabdb48c0937a6d42108a60fd0aa4993b712be' },
    '2.2': { cen: cen22, file: 'ZF22_DE.zip', base: '', ext: 'sch', hash: 'fc57ef4251d507cb324ed161eddb52bba1260dd0302c8bcdb96d922d98ba772f' },
};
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

export const cenAsset = release => historicalArchives[release].cen.file;

export function planAsset(release, label) {
    // Only three profile packages are byte-identical across 2.1 and 2.1.1.
    const shared = ['2.1', '2.1.1'].includes(release) && ['BASIC', 'BASIC-WL', 'MINIMUM'].includes(label);
    return 'historical/' + label + (shared ? '' : '-' + release) + '.json';
}

export function historicalAssets(release) {
    return [...Object.keys(historicalProfiles).map(label => planAsset(release, label)), cenAsset(release)];
}

// xslt3 records the compilation time and a related export checksum.
// Pin the complete executable content independently of both.
export function cenContent(sef) {
    const { buildDateTime, 'Σ': checksum, ...compiled } = sef;
    return JSON.stringify(compiled);
}
export const assetHashes = Object.freeze({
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
