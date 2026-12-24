import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { XmlDocument } from 'libxml2-wasm';
import { sha256 } from '../tools/pinned-zip.mjs';

const rules = fileURLToPath(new URL('../rules/', import.meta.url));
const ns = { s: 'http://www.xoev.de/de/validator/framework/1/scenarios' };

// Use the original KoSIT configuration for the scenario, XSD and XSLT order.
// The compiled executables are local artifacts, so hash their actual bytes
// independently of the validator's metadata, also for XSD-rejected invoices.
export async function kositMetadata(dir, archive) {
    const bytes = await readFile(join(dir, 'scenarios.xml'));
    const scenariosSha256 = sha256(bytes);
    const doc = XmlDocument.fromBuffer(bytes);
    const scenarios = new Map();
    try {
        for (const scenario of doc.find('/s:scenarios/s:scenario', ns)) {
            const name = scenario.get('s:name', ns).content;
            if (!name.includes('XRechnung')) continue;
            const schema = scenario.get('s:validateWithXmlSchema/s:resource/s:location', ns).content;
            const stylesheets = scenario.find('s:validateWithSchematron/s:resource/s:location', ns).map(n => n.content);
            assert.equal(stylesheets.length, 2, name);
            assert.ok(!scenarios.has(name), name);
            scenarios.set(name, { schema, stylesheets });
        }
    } finally { doc.dispose(); }
    const historical = archive.version !== '3.0';
    const base = join(rules, 'xrechnung-historical', archive.version);
    const manifest = historical && JSON.parse(await readFile(join(base, 'manifest.json')));
    const expected = new Map();
    return async (result, syntax, scenario) => {
        if (!expected.has(scenario)) {
            const { schema, stylesheets } = scenarios.get(scenario);
            const prefix = syntax === 'cii' ? 'resources/cii/16b/xsd/' : 'resources/ubl/2.1/xsd/';
            assert.ok(schema.startsWith(prefix), schema);
            const schemaEntry = schema.slice(prefix.length);
            const pack = join(rules, syntax === 'cii' ? 'xrechnung' : 'xrechnung-ubl');
            const bundle = await readFile(join(pack, 'schemas.json'));
            assert.equal(JSON.parse(bundle)[schemaEntry], await readFile(join(dir, schema), 'utf8'));
            const current = !historical && JSON.parse(await readFile(join(pack, 'manifest.json')));
            const stages = await Promise.all(stylesheets.map(async (source, index) => {
                const original = sha256(await readFile(join(dir, source)));
                if (!historical) {
                    const kind = syntax === 'cii' ? 'CII' : 'UBL';
                    const filename = (index ? 'XRechnung' : 'EN16931') + '-' + kind + '-validation.xsl';
                    assert.ok(source.endsWith('/' + filename), source);
                    assert.equal(original, current.sourceFiles?.[source] ?? current.files['source/' + filename]);
                    return sha256(await readFile(join(pack, index ? 'xrechnung.sef.json' : 'cen.sef.json')));
                }
                const matches = Object.entries(manifest.stages).filter(([, stage]) => stage.source === source);
                assert.equal(matches.length, 1, source);
                const [[file, stage]] = matches;
                assert.equal(stage.sourceSha256, original);
                return sha256(gunzipSync(await readFile(join(base, file))));
            }));
            expected.set(scenario, { stages, fields: {
                ruleSource: 'KoSIT', ruleSyntax: syntax, ruleVersion: archive.release, scenario,
                xrechnungVersion: archive.version, xrechnungRelease: archive.release, configurationDate: archive.date,
                schemaEntry, sourceArchiveSha256: archive.sha256, scenariosSha256,
                schemaSha256: sha256(bundle), rulesetSha256: sha256(stages.join('\n'))
            } });
        }
        const { fields, stages } = expected.get(scenario);
        for (const [key, value] of Object.entries(fields)) assert.equal(result[key], value, key);
        if (result.xsd.status === 'valid') assert.deepEqual(result.schematron.stages.map(s => s.sha256), stages);
        else assert.equal(result.schematron.stages, undefined);
    };
}

// KoSIT's XML decision is authoritative for the profile layer. A successful
// check against a retired scenario leaves present-day suitability open.
export function assertXRechnungAssessment(invoice, accepted, version) {
    const technical = accepted ? 'pass' : 'fail';
    const overall = accepted && version !== '3.0' ? 'unknown' : technical;
    assert.equal(invoice.xmlSha256, invoice.xmlValidation.sourceSha256);
    assert.equal(invoice.germanVat.sourceSha256, invoice.xmlSha256);
    assert.equal(invoice.historicalXml, undefined, 'XRechnung must not trigger a FeRD comparison');
    const layers = invoice.assessment.layers.filter(layer => layer.id === 'xrechnung');
    assert.deepEqual(layers.map(layer => layer.status), [technical]);
    assert.equal(invoice.assessment.status, overall);
    assert.equal(invoice.summary.status, overall);
}
