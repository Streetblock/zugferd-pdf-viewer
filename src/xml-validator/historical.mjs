import { assetHashes, cenAsset, cenContent, cenSourceHash, historicalArchives,
    historicalProfiles, planAsset } from './historical-profiles.mjs';

export function historicalPack(release, id) {
    const label = Object.keys(historicalProfiles).find(label => historicalProfiles[label].includes(id));
    if (!label) return null;
    return { key: 'historical/' + release + '/' + label, label, release, historical: true,
        schema: 'FACTUR-X_' + label + '.xsd', scope: 'ZUGFeRD ' + release + ' · ' + label + ' XML' };
}

export async function loadHistorical(pack, loadAsset, hash) {
    const { release, label } = pack;
    const name = planAsset(release, label);
    const raw = await loadAsset(name);
    if (await hash(raw) !== assetHashes[name]) throw new Error('Historisches Regelpaket beschädigt: ' + name);
    const { schemas, patterns, namespaces, lists, schematronSha256, codeListSha256 } = JSON.parse(raw);
    const codes = Object.fromEntries(Object.entries(lists).map(([id, values]) => [id, new Set(values)]));
    const stages = [{ key: 'ferd', label, patterns, namespaces, codes, sha256: schematronSha256 }];
    if (label === 'EN16931') {
        const sef = JSON.parse(await loadAsset(cenAsset));
        if (await hash(cenContent(sef)) !== assetHashes[cenAsset]) throw new Error('Historische CEN-Prüfung beschädigt.');
        stages.push({ key: 'cen', sef, sefName: 'EN16931-CII.sef.json', documentPool: {}, sha256: cenSourceHash });
    }
    const manifest = { ruleset: pack.scope, sourceArchiveSha256: historicalArchives[release].hash,
        codeListSha256, files: { 'schemas.json': await hash(JSON.stringify(schemas)) },
        compilerInputAdaptations: ['FeRD XPath 1.0 with local lookup of the original profile code lists.'] };
    if (label === 'EN16931') manifest.compilerInputAdaptations.push('Virtual xml:base for the additional CEN stylesheet.');
    return { schemas, stages, manifest };
}

// All contexts in these editions are absolute; each pattern has a single
// rule. Separate patterns sharing a context must all fire. Never interpolate
// invoice values into XPath or dereference a URI found in the document.
export function runHistoricalSchematron(doc, stage, issues) {
    const { patterns, namespaces, codes } = stage;
    let fired = 0, evaluated = 0, lookups = 0, failed = 0, reported = 0;
    for (const [patternIndex, { context, checks }] of patterns.entries()) {
        for (const node of doc.find(context, namespaces)) {
            if (++fired > 250000) throw new Error('Prüflimit für historisches Schematron erreicht.');
            for (const [index, check] of checks.entries()) {
                const { kind, test, list, value, message } = check;
                evaluated++;
                let matches;
                if (list) {
                    // XPath 1.0 node-set equality. Missing attributes never
                    // match, even if the list happens to contain an empty value.
                    lookups++;
                    const source = value === '.' ? node : node.get(value);
                    matches = source !== null && codes[list].has(source.content);
                } else {
                    matches = node.eval('boolean(' + test + ')', namespaces);
                }
                if (kind === 'assert' ? matches : !matches) continue;
                if (kind === 'assert') failed++;
                else reported++;
                if (failed + reported > 1000) throw new Error('Zu viele historische Schematron-Befunde.');
                // The originals supply neither rule IDs nor severity flags.
                // Keep both forms visible, using stable source positions.
                const conflict = stage.label === 'EN16931' && patternIndex === 1180 && kind === 'report'
                    && node.eval("udt:Indicator = 'false' or udt:Indicator = '0'", namespaces);
                issues.push({ stage: 'schematron', layer: stage.key, kind, severity: 'error', originalFlag: '',
                    rule: 'FeRD-P' + (patternIndex + 1) + '-' + (index + 1),
                    location: context + ' · Zeile ' + node.line, test, message,
                    ...(conflict ? { note: 'Das Schematron beanstandet den Preisabschlag. Der technische Anhang erlaubt an dieser Stelle einen Abschlag (S. 35). Die Fehlerstufe stammt vom Viewer.' } : {}),
                    ...(list ? { codeList: list, selector: value } : {}) });
            }
        }
    }
    if (!fired) throw new Error('Keine historischen Schematron-Regeln ausgeführt.');
    return { key: stage.key, status: failed + reported ? 'invalid' : 'valid', fired, evaluated, lookups,
        failedAssertions: failed, successfulReports: reported, sha256: stage.sha256 };
}
