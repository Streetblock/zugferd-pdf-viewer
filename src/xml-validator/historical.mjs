import { assetHashes, cenAsset, cenContent, historicalArchives,
    historicalProfiles, planAsset } from './historical-profiles.mjs';

export function historicalPack(release, id) {
    // The 2.2 technical annex lists only the canonical identifiers for BT-24.
    const label = Object.keys(historicalProfiles).find(label => release === '2.2'
        ? historicalProfiles[label][0] === id : historicalProfiles[label].includes(id));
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
    const stages = [{ key: 'ferd', release, label, patterns, namespaces, codes, sha256: schematronSha256 }];
    if (label === 'EN16931') {
        const asset = cenAsset(release);
        const sef = JSON.parse(await loadAsset(asset));
        if (await hash(cenContent(sef)) !== assetHashes[asset]) throw new Error('Historische CEN-Prüfung beschädigt.');
        stages.push({ key: 'cen', sef, sefName: asset.split('/').pop(), documentPool: {}, sha256: historicalArchives[release].cen.hash });
    }
    const manifest = { ruleset: pack.scope, sourceArchiveSha256: historicalArchives[release].hash,
        codeListSha256, files: { 'schemas.json': await hash(JSON.stringify(schemas)) },
        compilerInputAdaptations: ['FeRD XPath 1.0 with local lookup of the original profile code lists.'] };
    if (release === '2.2' && label === 'EXTENDED') {
        manifest.compilerInputAdaptations.push('FeRD P2-6 and P36-6 use XPath 2.0. SaxonJS evaluates the original expressions with the standard xs namespace.');
    }
    if (label === 'EN16931') manifest.compilerInputAdaptations.push('Virtual xml:base for the additional CEN stylesheet.');
    return { schemas, stages, manifest };
}

// All contexts in these editions are absolute; each pattern has a single
// rule. Separate patterns sharing a context must all fire. Never interpolate
// invoice values into XPath or dereference a URI found in the document.
export async function runHistoricalSchematron(doc, stage, issues, SaxonJS, sourceText) {
    const { patterns, namespaces, codes } = stage;
    let fired = 0, evaluated = 0, lookups = 0, failed = 0, reported = 0, warnings = 0;
    let saxonDoc;
    for (const [patternIndex, { context, checks }] of patterns.entries()) {
        const nodes = doc.find(context, namespaces);
        if (!nodes.length) continue;
        fired += nodes.length;
        if (fired > 250000) throw new Error('Prüflimit für historisches Schematron erreicht.');
        // Evaluate each pinned XPath 2.0 test once over all matching nodes
        // in document order, with the same XML text used by the CEN stage.
        const outcomes = new Map();
        for (const check of checks) {
            if (!check.xpath2) continue;
            saxonDoc ??= await SaxonJS.getResource({ type: 'xml', text: sourceText });
            const values = SaxonJS.XPath.evaluate('(' + context + ') ! boolean(' + check.test + ')',
                saxonDoc, { namespaceContext: namespaces, resultForm: 'array' });
            if (!Array.isArray(values) || values.length !== nodes.length || values.some(v => typeof v !== 'boolean')) {
                throw new Error('Unvollständige XPath-2.0-Prüfung.');
            }
            outcomes.set(check, values);
        }
        for (const [position, node] of nodes.entries()) {
            for (const [index, check] of checks.entries()) {
                const { kind, test, list, value, message } = check;
                evaluated++;
                let matches;
                if (check.xpath2) {
                    matches = outcomes.get(check)[position];
                } else if (list) {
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
                // The technical annex (p. 35) explicitly permits a discount.
                // Apply the warning only to this unflagged report and value.
                const discount = ['2.1', '2.1.1'].includes(stage.release) && stage.label === 'EN16931'
                    && patternIndex === 1180 && index === 0 && kind === 'report'
                    && node.eval("normalize-space(udt:Indicator) = 'false' or normalize-space(udt:Indicator) = '0'", namespaces);
                if (discount) warnings++;
                issues.push({ stage: 'schematron', layer: stage.key, kind, severity: discount ? 'warning' : 'error', originalFlag: '',
                    rule: 'FeRD-P' + (patternIndex + 1) + '-' + (index + 1),
                    location: context + ' · Zeile ' + node.line, test, message,
                    ...(discount ? { note: 'Das Schematron beanstandet das Kennzeichen für einen Preisabschlag. Der technische Anhang erlaubt es auf S. 35. Der Viewer wertet den Befund als Warnung.' } : {}),
                    ...(list ? { codeList: list, selector: value } : {}) });
            }
        }
    }
    if (!fired) throw new Error('Keine historischen Schematron-Regeln ausgeführt.');
    return { key: stage.key, status: failed + reported > warnings ? 'invalid' : 'valid', fired, evaluated, lookups, warnings,
        failedAssertions: failed, successfulReports: reported, sha256: stage.sha256 };
}
