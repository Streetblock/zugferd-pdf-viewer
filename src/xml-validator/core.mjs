import { XmlDocument, XsdValidator, ParseOption, XmlBufferInputProvider, xmlRegisterInputProvider } from 'libxml2-wasm';

import { assessInvoice, invoiceOptions } from './invoice.mjs';
import { assessVatDocument, unassessedVat } from './german-vat.mjs';
import { historicalArchives } from './historical-profiles.mjs';
import { explainHistoricalFindings, historicalPack, loadHistorical, runHistoricalSchematron } from './historical.mjs';
import { UBL_BASIC, UBL_CONFIG_HASH, UBL_PACKS, UBL_PROFILE } from './ubl-profiles.mjs';
import { XR_VARIANTS } from './xrechnung-variants.mjs';
import { XR_PACKS } from './xrechnung-archives.mjs';
import { loadArchivedXr } from './xrechnung-historical.mjs';
import { DEFAULT_CEN, enPack, loadEn16931 } from './en16931.mjs';
import { PROFILE_ID, PROFILE_PACKS, RELEASES, ruleStages } from './profiles.mjs';
export { PROFILE_ID, SUPPORTED_PROFILES } from './profiles.mjs';
export const MAX_XML_BYTES = 5 * 1024 * 1024;
const NS = {
    rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
    ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
    svrl: 'http://purl.oclc.org/dsdl/svrl'
};
const OPTIONS = { option: ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_NO_XXE };
const provider = new XmlBufferInputProvider({});
xmlRegisterInputProvider(provider);
const encoder = new TextEncoder();
const content = (node, xpath) => node.get(xpath, NS)?.content?.trim() || '';

export async function sha256(bytes) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function xmlSnapshot(input) {
    const source = typeof input === 'string' ? encoder.encode(input)
        : input instanceof ArrayBuffer ? new Uint8Array(input) : input;
    if (!(source instanceof Uint8Array) || !source.length || source.length > MAX_XML_BYTES) {
        throw new Error('XML muss zwischen 1 Byte und 5 MB groß sein.');
    }
    // Hash and parse the same snapshot, even if the caller reuses a Buffer
    // during the first await. Buffer.slice() would still share its memory.
    return typeof input === 'string' ? source : new Uint8Array(source);
}

/** Independent evidence from the original CII or UBL bytes. No technical rule pack or invoice URLs needed. */
export async function assessGermanVat(input, { germanApplication = false } = {}) {
    const bytes = xmlSnapshot(input);
    const sourceSha256 = await sha256(bytes);
    let doc;
    try {
        try {
            doc = XmlDocument.fromBuffer(bytes, OPTIONS);
            if (doc.dtd) throw new Error('DTD');
        } catch {
            return { sourceSha256, ...unassessedVat('Das XML ist nicht lesbar oder enthält eine DTD.') };
        }
        return { sourceSha256, ...assessVatDocument(doc, germanApplication === true) };
    } finally { doc?.dispose(); }
}

// Generic KoSIT scenarios match BT-24 via text(). Do not join split
// text nodes across comments or processing instructions to invent an ID.
function invalidIdentifier(node) {
    return node && (node.get('*') || (node.content === PROFILE_ID && node.find('text()').length !== 1));
}

function compileSchema(pack, schemas, manifest) {
    const base = `https://zugferd-rules.invalid/${manifest.files['schemas.json']}/`;
    for (const [name, source] of Object.entries(schemas)) provider.addBuffer(base + name, encoder.encode(source));
    const schemaName = pack.schema || pack.stem + '.xsd';
    const doc = XmlDocument.fromString(schemas[schemaName], { ...OPTIONS, url: base + schemaName });
    try { return { schema: XsdValidator.fromDoc(doc), base }; }
    finally { doc.dispose(); }
}

/** Pure JS/WASM validation. loadAsset reads only the shipped rules, never invoice URLs. */
async function loadRules(pack, SaxonJS, loadAsset, cached) {
    if (pack.cenVersion) {
        const rules = cached || await loadEn16931(pack, loadAsset, sha256);
        return { ...rules, ...compileSchema(pack, rules.schemas, rules.manifest) };
    }
    if (pack.archive) {
        const { schemas, stages, manifest, customLevels } = await loadArchivedXr(pack, loadAsset, sha256);
        return { ...compileSchema(pack, schemas, manifest), stages, manifest, customLevels };
    }
    if (pack.historical) {
        const { schemas, stages, manifest } = await loadHistorical(pack, loadAsset, text => sha256(encoder.encode(text)), SaxonJS);
        return { ...compileSchema(pack, schemas, manifest), stages, manifest };
    }
    const key = pack.assetKey || pack.key;
    const asset = name => loadAsset(key + '/' + name);
    const manifest = cached?.manifest ?? JSON.parse(await asset('manifest.json'));
    if (manifest.profileKey !== key || manifest.release !== pack.release) {
        throw new Error('Regelpaket passt nicht zum Profil oder zur angeforderten Version.');
    }
    if (pack.syntax) {
        const scenario = manifest.scenarios?.[pack.syntax];
        if (manifest.sourceArchiveSha256 !== UBL_CONFIG_HASH || scenario?.schema !== pack.schema ||
            JSON.stringify(scenario.customLevels) !== JSON.stringify(pack.customLevels)) {
            throw new Error('Das UBL-Regelpaket passt nicht zum KoSIT-Szenario.');
        }
    }
    const verified = async name => {
        const text = await asset(name);
        if (await sha256(encoder.encode(text)) !== manifest.files[name]) throw new Error(`Regeldatei beschädigt: ${name}`);
        return text;
    };
    const schemas = cached?.schemas ?? JSON.parse(await verified('schemas.json'));
    const { schema, base } = compileSchema(pack, schemas, manifest);
    if (cached) return { ...cached, schema, base };
    const stages = [];
    try {
        for (const stage of ruleStages(pack)) {
            const sef = JSON.parse(await verified(stage.sef));
            const documentPool = {};
            if (stage.codes) documentPool[base + stage.codes] = await SaxonJS.getResource({
                text: await verified('source/' + stage.codes), type: 'xml', baseURI: base + stage.codes });
            stages.push({ ...stage, sef, sefName: stage.sef, documentPool });
        }
    }
    catch (error) { schema.dispose(); throw error; }
    return { schema, stages, base, manifest, ...(pack.syntax ? { schemas } : {}) };
}

export async function createValidator({ SaxonJS, loadAsset, discoverHistory = async () => [] }) {
    if (!SaxonJS?.transform || !loadAsset) throw new Error('XML-Laufzeit oder Regeldateien fehlen.');
    // A failed load is not cached: retrying after a missing asset is restored works.
    const loaded = new Map();
    let disposed = false;
    let busy = false;

    // Only pool executables within the same syntax family and edition.
    // Generic UBL and XRechnung UBL must never share severity policies.
    function cacheKeys(pack) {
        if (pack.sharedKeys) return pack.sharedKeys;
        return !pack.archive && pack.syntax ? UBL_PACKS.map(p => p.key) : [pack.key];
    }

    async function validatePack(pack, doc, getSourceText, common, variant) {
        // Keep a complete per-release report even when another package fails to load.
        const result = { ...common, xsd: { status: 'not-checked' },
            schematron: { status: 'not-checked', fired: 0 }, issues: [] };
        let svrl;
        try {
            result.profile = pack.label;
            if (pack.cenVersion) {
                result.syntax = pack.syntax;
                result.cenVersion = pack.cenVersion;
                result.scenario = pack.scenario;
            }
            if (pack.archive) {
                result.historical = true;
                result.xrechnungVersion = pack.archive.version;
                result.xrechnungRelease = pack.archive.release;
                result.configurationDate = pack.archive.date;
            }
            if (pack.release) result.release = pack.release;
            result.scope = pack.scope || `ZUGFeRD/Factur-X ${pack.label} XML`;
            if (variant) {
                result.xrechnungVariant = variant.variant;
                result.xrechnungVersion = variant.version;
                result.xrechnungRelease = variant.release;
                result.configurationDate = variant.date;
                result.scenario = variant.scenario;
                result.profile = 'XRechnung ' + variant.version + ' ' + variant.label + (common.syntax ? ' (UBL)' : ' (CII)');
                result.scope = pack.scope.replace(' CIUS ', ' ' + variant.label + ' ');
            }
            let rules = loaded.get(pack.key);
            if (!rules) {
                // Both UBL scenarios use the same schema pool and SEFs, but
                // the XSD entry point and the severity overrides are distinct.
                // Bound memory when a folder contains several retired releases.
                // Keep both syntaxes of one edition. Never reuse 3.0 stages here.
                if (pack.archive) {
                    for (const old of XR_PACKS) {
                        if (old.archive === pack.archive || !loaded.has(old.key)) continue;
                        loaded.get(old.key).schema.dispose();
                        loaded.delete(old.key);
                    }
                }
                const shared = cacheKeys(pack).map(key => loaded.get(key)).find(Boolean);
                try { rules = await loadRules(pack, SaxonJS, loadAsset, shared); }
                catch (error) {
                    result.failure = 'rules-unavailable';
                    throw error;
                }
                loaded.set(pack.key, rules);
            }
            const { schema, stages, base, manifest } = rules;
            result.ruleset = manifest.ruleset;
            if (pack.cenVersion) result.stylesheetSha256 = manifest.stylesheetSha256;
            if (variant) {
                // A scenario owns its severity policy. Only the schema and the
                // two byte-identical stylesheets are shared with the CIUS.
                const source = pack.archive ? manifest.scenariosSha256 : pack.syntax
                    ? manifest.sourceFiles?.['scenarios.xml'] : manifest.files['source/scenarios.xml'];
                if (source !== variant.scenariosSha256 || (pack.archive || pack.syntax)
                    && manifest.sourceArchiveSha256 !== variant.sourceArchiveSha256) {
                    const error = new Error('Das KoSIT-Szenario passt nicht zum geladenen Regelstand.');
                    error.code = 'XR-SCENARIO';
                    throw error;
                }
                result.ruleset = manifest.ruleset.replace(' CIUS', ' ' + variant.label);
            }
            if (pack.syntax || variant) {
                result.sourceArchiveSha256 = variant?.sourceArchiveSha256 || manifest.sourceArchiveSha256;
                result.schemaEntry = pack.schema;
            }
            if (pack.release) {
                result.sourceArchiveSha256 = manifest.sourceArchiveSha256;
                result.codeListSha256 = manifest.codeListSha256 || manifest.files['source/' + stages[0].codes];
            }
            const digests = stages.map(s => s.sha256 || manifest.files[s.sefName]);
            result.rulesetSha256 = stages.length === 1 ? digests[0] : await sha256(encoder.encode(digests.join('\n')));
            result.schemaSha256 = manifest.files['schemas.json'];
            result.compilerInputAdaptations = manifest.compilerInputAdaptations?.slice() || [manifest.compilerInputAdaptation].filter(Boolean);
            try { schema.validate(doc); result.xsd.status = 'valid'; }
            catch (error) {
                result.xsd.status = 'invalid';
                for (const detail of error.details?.length ? error.details : [error]) {
                    result.issues.push({ severity: 'error', stage: 'xsd', rule: 'XSD', location: detail.line ? `Zeile ${detail.line}` : '', message: detail.message.trim() });
                }
                result.status = 'invalid';
                return result; // Prevent arithmetic/cast failures on schema-invalid data.
            }
            const sourceText = getSourceText();
            result.schematron.stages = [];
            // Do not expose mutable, cached scenario settings to a caller.
            result.customLevels = { ...(variant?.customLevels || rules.customLevels || pack.customLevels) };
            for (const stage of stages) {
                if (stage.patterns) {
                    const outcome = await runHistoricalSchematron(doc, stage, result.issues, SaxonJS, sourceText);
                    result.schematron.fired += outcome.fired;
                    result.schematron.stages.push(outcome);
                    continue;
                }
                const transformed = await SaxonJS.transform({
                    stylesheetInternal: stage.sef, stylesheetBaseURI: base + stage.sefName,
                    sourceText, sourceBaseURI: 'urn:invoice:input',
                    documentPool: stage.documentPool,
                    destination: 'serialized', nonInteractive: true
                }, 'async');
                if (stages.length === 1) result.svrl = transformed.principalResult;
                svrl = XmlDocument.fromString(transformed.principalResult, OPTIONS);
                if (!svrl.get('/svrl:schematron-output', NS)) throw new Error('Kein SVRL-Prüfbericht erhalten.');
                const fired = svrl.find('//svrl:fired-rule', NS).length;
                if (!fired) throw new Error(`Keine Schematron-Regeln ausgeführt: ${stage.key}.`);
                const stageIssues = [];
                for (const assertion of svrl.find('//svrl:failed-assert | //svrl:successful-report', NS)) {
                    const message = content(assertion, 'svrl:text');
                    // Older stylesheets sometimes prefix the message with [BR-…].
                    // XPath predicates inside the explanation are not identifiers.
                    const rule = content(assertion, '@id') || message.match(/^\[([A-Za-z][\w.-]*)\]/)?.[1] || 'SCHEMATRON';
                    const flag = (content(assertion, '@flag') || content(assertion, '@role')).toLowerCase();
                    // KoSIT's explicit scenario overrides are versioned and disclosed;
                    // Factur-X keeps upstream severity unchanged.
                    const severity = result.customLevels[rule] || (flag === 'information' ? 'info'
                        : ['warning', 'info'].includes(flag) ? flag : 'error');
                    stageIssues.push({ severity, originalFlag: flag, stage: 'schematron', layer: stage.key, rule,
                        location: content(assertion, '@location'), test: content(assertion, '@test'), message });
                }
                if (pack.historical) explainHistoricalFindings(pack, doc, NS, stageIssues);
                result.issues.push(...stageIssues);
                result.schematron.fired += fired;
                result.schematron.stages.push({ key: stage.key, status: stageIssues.some(i => i.severity === 'error') ? 'invalid' : 'valid',
                    fired, sha256: stage.sha256 || manifest.files[stage.sefName], svrl: transformed.principalResult });
                svrl.dispose(); svrl = undefined;
            }
            result.schematron.status = result.issues.some(i => i.severity === 'error') ? 'invalid' : 'valid';
            result.status = result.schematron.status;
            return result;
        } catch (error) {
            // SaxonJS checks a compiled stylesheet's checksum on first use.
            // Reload the affected package on retry after the file was repaired.
            if (['SXJS0006', 'XR-SCENARIO'].includes(error.code) && loaded.has(pack.key)) {
                for (const key of cacheKeys(pack)) {
                    loaded.get(key)?.schema.dispose();
                    loaded.delete(key);
                }
            }
            result.status = 'not-checked';
            result.issues.push({ severity: 'warning', stage: 'engine', rule: 'ENGINE-ERROR', message: error.message });
            return result;
        } finally { svrl?.dispose(); }
    }

    return {
        validateInvoice: async (input, options) => {
            const settings = invoiceOptions(options);
            return validate(input, { release: 'both', includeEn16931: true, onSourceText: settings.onSourceText },
                undefined, settings);
        },
        validateXml: (input, options) => validate(input, options),
        validateEn16931: (input, { cenVersion = DEFAULT_CEN, onSourceText } = {}) =>
            validate(input, { onSourceText }, cenVersion),
        clearHistoricalCache() {
            if (busy) throw new Error('Prüfung läuft.');
            for (const [key, rules] of loaded) {
                if (!key.startsWith('historical/')) continue;
                rules.schema.dispose();
                loaded.delete(key);
            }
        },
        dispose() {
            if (busy) throw new Error('Prüfung läuft.');
            if (!disposed) { for (const rules of loaded.values()) rules.schema.dispose(); loaded.clear(); disposed = true; }
        }
    };

    async function validate(input, { onSourceText, release = '2.5.2', includeEn16931 = false } = {}, cenVersion, invoice) {
        if (cenVersion !== undefined && cenVersion !== DEFAULT_CEN && cenVersion !== '1.3.16') {
            throw new Error('Unbekannter EN-16931-Regelstand.');
        }
        if (release === '2.6') release = '2.6.0';
        const historical = typeof release === 'string' && Object.hasOwn(historicalArchives, release);
        if (!historical && release !== 'both' && !RELEASES.includes(release)) {
            throw new Error('Unbekannter ZUGFeRD-Regelstand.');
        }
        if (disposed) throw new Error('Validator wurde geschlossen.');
        if (busy) throw new Error('Diese Validator-Instanz prüft bereits eine Datei.');
        const bytes = xmlSnapshot(input);
        busy = true;
        let doc;
        try {
            const sourceSha256 = await sha256(bytes);
            let parseError;
            try {
                doc = XmlDocument.fromBuffer(bytes, OPTIONS);
                if (doc.dtd) throw new Error('DTD und Entitäten sind nicht erlaubt.');
            } catch (error) { parseError = error; }
            let sourceText;
            const getSourceText = () => {
                if (sourceText === undefined) {
                    const text = doc.toString({ encoding: 'utf-8' });
                    onSourceText?.(text);
                    sourceText = text;
                }
                return sourceText;
            };
            // Keep the lock and the same immutable input through every
            // edition, including the optional historical comparisons.
            const run = edition => validateDocument(doc, parseError, sourceSha256, getSourceText,
                edition, cenVersion, includeEn16931);
            const report = await run(release);
            if (!invoice) return report;
            return await assessInvoice(parseError ? null : doc, report, invoice, run, discoverHistory);
        } finally { doc?.dispose(); busy = false; }
    }

    async function validateDocument(doc, parseError, sourceSha256, getSourceText, release, cenVersion, includeEn16931) {
        const historical = Object.hasOwn(historicalArchives, release);
        const result = {
            ...(historical ? { release } : {}), status: 'not-checked', profileId: '', profile: '', scope: cenVersion ? 'EN 16931 XML' : 'ZUGFeRD/Factur-X XML',
            engine: 'libxml2-wasm 0.7.2 + SaxonJS 2.7.0', ruleset: '', rulesetSha256: '',
            sourceSha256, checkedAt: new Date().toISOString(),
            xsd: { status: 'not-checked' }, schematron: { status: 'not-checked', fired: 0 }, issues: []
        };
        try {
            if (parseError) {
                result.status = 'invalid';
                result.issues.push({ severity: 'error', stage: 'parse', rule: 'XML-PARSE', message: parseError.message });
                return result;
            }
            const ubl = UBL_PACKS.find(p => doc.get('/u:' + p.root, { u: p.namespace }));
            let pack, variant;
            if (ubl) {
                result.syntax = ubl.syntax;
                result.scope = 'UBL ' + ubl.root + ' XML';
                // KoSIT matches BT-24 exactly. ProfileID is the business
                // process (BT-23), not a fallback for CustomizationID.
                const ids = doc.find('/*/cbc:CustomizationID', { cbc: UBL_BASIC });
                if (ids.length > 1 || invalidIdentifier(ids[0])) {
                    result.status = 'invalid';
                    result.issues.push({ severity: 'error', stage: 'profile', rule: 'PROFILE-AMBIGUOUS',
                        message: 'UBL benötigt genau eine CustomizationID (BT-24) mit zusammenhängendem Text.' });
                    return result;
                }
                result.profileId = ids[0]?.content || '';
                if (!historical && result.profileId === UBL_PROFILE) pack = ubl;
            } else if (doc.get('/rsm:CrossIndustryInvoice', NS)) {
                const contexts = doc.find('/rsm:CrossIndustryInvoice/rsm:ExchangedDocumentContext', NS);
                const guidelines = contexts[0]?.find('ram:GuidelineSpecifiedDocumentContextParameter', NS) || [];
                const ids = guidelines[0]?.find('ram:ID', NS) || [];
                if (contexts.length > 1 || guidelines.length > 1 || ids.length > 1 || invalidIdentifier(ids[0])) {
                    result.status = 'invalid';
                    result.issues.push({ severity: 'error', stage: 'profile', rule: 'PROFILE-AMBIGUOUS',
                        message: 'CII benötigt genau eine Spezifikationskennung (BT-24) mit zusammenhängendem Text.' });
                    return result;
                }
                const raw = ids[0]?.content || '';
                result.profileId = raw.includes('xrechnung_') || raw.trim() === PROFILE_ID ? raw : raw.trim();
                pack = historical ? historicalPack(release, result.profileId)
                    : PROFILE_PACKS.find(p => p.ids.includes(result.profileId));
            } else {
                result.status = 'unsupported';
                result.issues.push({ severity: 'warning', stage: 'profile', rule: 'SYNTAX-UNSUPPORTED',
                    message: 'Unterstützt werden CII CrossIndustryInvoice:100 und UBL Invoice oder CreditNote.' });
                return result;
            }
            // Earlier CIUS names share neither the current prefix nor a
            // ZUGFeRD release. Select by exact BT-24 and document root.
            if (cenVersion || (ubl && !historical && result.profileId === PROFILE_ID)) {
                // A specific CIUS or extension can never be silently downgraded.
                pack = result.profileId === PROFILE_ID ? enPack(ubl, cenVersion) : undefined;
            } else if (!pack && !historical) {
                const syntax = result.syntax || 'cii';
                variant = XR_VARIANTS.find(v => v.syntax === syntax && v.profileId === result.profileId);
                if (variant?.version === '3.0') {
                    pack = ubl || PROFILE_PACKS.find(p => p.key === 'xrechnung');
                } else {
                    pack = XR_PACKS.find(p => p.syntax === syntax && (variant
                        ? p.archive.version === variant.version : p.archive.ids.includes(result.profileId)));
                }
            }
            if (!pack) {
                result.status = result.profileId ? 'unsupported' : 'invalid';
                result.issues.push({ severity: result.profileId ? 'warning' : 'error', stage: 'profile', rule: result.profileId ? 'PROFILE-UNSUPPORTED' : 'PROFILE-MISSING', message: cenVersion
                        ? 'Die eigenständige EN-16931-Prüfung benötigt die genaue Profilkennung ' + PROFILE_ID + '.'
                        : historical ? 'Für diese Profilkennung ist keine historische Prüfung nach ZUGFeRD ' + release + ' verfügbar.'
                        : ubl ? 'Für UBL wird die genaue CustomizationID für EN 16931 oder ein unterstütztes XRechnung-Szenario benötigt.'
                        : 'Die Profilkennung fehlt oder wird noch nicht unterstützt. Unterstützt: BASIC, EN16931, EXTENDED und XRechnung (CII) mit den festgelegten Profilkennungen.' });
                return result;
            }
            // Profile IDs identify a profile, never a particular Factur-X release.
            // Parse once, then run each schema and stylesheet against the same snapshot.
            const run = selected => validatePack(selected, doc, getSourceText, result, variant);
            if (historical || !pack.release) return await run(pack); // Explicit archive or KoSIT scenario.
            const byRelease = version => PROFILE_PACKS.find(p =>
                p.release === version && p.ids.includes(result.profileId));
            // A CII document can identify EN 16931 without claiming a
            // particular Factur-X edition. Keep both verdicts independent.
            const en = includeEn16931 && result.profileId === PROFILE_ID
                ? { en16931: await run(enPack()) } : {};
            if (release !== 'both') return { ...await run(byRelease(release)), ...en };
            const versions = {};
            for (const version of RELEASES) versions[version] = await run(byRelease(version));
            const reports = Object.values(versions);
            const statuses = new Set(reports.map(r => r.status));
            const status = statuses.has('not-checked') ? 'not-checked'
                : statuses.size === 1 ? reports[0].status : 'different';
            return {
                status, versions, ...en, profileId: result.profileId, profile: pack.label,
                scope: reports[0].scope, engine: result.engine, checkedAt: result.checkedAt,
                sourceSha256: result.sourceSha256,
                issues: reports.flatMap(r => r.issues.map(issue => ({ ...issue, release: r.release })))
            };
        } catch (error) {
            result.status = 'not-checked';
            result.issues.push({ severity: 'warning', stage: 'engine', rule: 'ENGINE-ERROR', message: error.message });
            return result;
        }
    }
}
