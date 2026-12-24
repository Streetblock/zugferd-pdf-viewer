import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import SaxonJS from 'saxon-js';
import V from '../src/validation.js';
import pins from '../src/xml-rule-pins.js';
import { createValidator as createCore } from '../src/xml-validator/core.mjs';
import { createValidator, PROFILE_ID } from '../src/xml-validator/node.mjs';
import { UBL_PROFILE } from '../src/xml-validator/ubl-profiles.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const sha = text => createHash('sha256').update(text).digest('hex');

test('The rule catalogue selects exactly one scenario per BT-24, syntax, source and edition', () => {
    const seen = new Set();
    for (const { ids, fields, stages, customLevels } of pins) {
        const { ruleSource, ruleSyntax, ruleVersion, rulesetSha256 } = fields;
        assert.ok(Object.isFrozen(fields) && Object.isFrozen(stages) && Object.isFrozen(customLevels));
        assert.ok(ruleSource && ruleSyntax && ruleVersion && fields.scenario && fields.schemaEntry);
        assert.equal(rulesetSha256, stages.length === 1 ? stages[0].sha256 : sha(stages.map(s => s.sha256).join('\n')));
        for (const id of ids) {
            const key = [id, ruleSyntax, ruleSource, ruleVersion].join('|');
            assert.ok(!seen.has(key), key);
            seen.add(key);
        }
    }
    assert.equal(pins.length, 94);
    assert.equal(seen.size, 132);
});

for (const [syntax, name] of Object.entries({
    cii: 'invoice-xrechnung', 'ubl-invoice': 'invoice-xrechnung-ubl', 'ubl-creditnote': 'creditnote-xrechnung-ubl'
})) {
    const xml = await read('fixtures/' + name + '.xml');
    const apply = (input, report) => {
        const pre = V.invoiceChecks({ id: input.includes(UBL_PROFILE) ? UBL_PROFILE : PROFILE_ID,
            syntax: syntax === 'cii' ? undefined : syntax }, {});
        pre.xmlSha256 = sha(input);
        return V.summary(V.applyXmlReport(pre, report, { includeEn16931: true })).status;
    };
    for (const family of ['XRechnung', 'EN']) test(syntax + ' ' + family + ' requires complete consistent evidence', async t => {
        const validator = await createValidator();
        t.after(() => validator.dispose());
        const input = family === 'EN' ? xml.replace(UBL_PROFILE, PROFILE_ID) : xml;
        const validate = value => family === 'EN' ? validator.validateEn16931(value) : validator.validateXml(value);
        const good = await validate(input);
        assert.equal(apply(input, good), 'pass');
        assert.equal(good.ruleSyntax, syntax);
        assert.equal(good.ruleSource, family === 'EN' ? 'CEN' : 'KoSIT');
        for (const key of ['scenario', 'ruleVersion', 'ruleSource', 'ruleSyntax', 'schemaEntry', 'schemaSha256',
            'sourceArchiveSha256', 'rulesetSha256', family === 'EN' ? 'stylesheetSha256' : 'scenariosSha256']) {
            assert.equal(apply(input, { ...good, [key]: '0'.repeat(64) }), 'unknown', key);
        }
        for (const change of [{ issues: null }, { status: 'invalid' }, { failure: 'rules-unavailable' },
            { customLevels: { ...good.customLevels, 'BR-01': 'info' } }, { xsd: null }, { schematron: null }]) {
            assert.equal(apply(input, { ...good, ...change }), 'unknown');
        }
        for (const [index, stage] of good.schematron.stages.entries()) {
            for (const update of [{ key: 'other' }, { sha256: 'a'.repeat(64) }, { fired: -1 }, { svrl: null },
                { svrl: stage.svrl.replace('svrl:fired-rule', 'svrl:unknown') }, { svrl: stage.svrl.slice(0, -50) }]) {
                const copy = structuredClone(good);
                Object.assign(copy.schematron.stages[index], update);
                if (copy.svrl) copy.svrl = copy.schematron.stages[0].svrl;
                assert.equal(apply(input, copy), 'unknown', Object.keys(update)[0]);
            }
        }
        const broken = input.replaceAll('EUR', 'ZZZ');
        const failed = await validate(broken);
        assert.equal(failed.schematron.status, 'invalid');
        assert.equal(apply(broken, failed), 'fail');
        const first = failed.issues.find(i => i.severity === 'error');
        for (const patch of [{ layer: 'unrelated' }, { message: 'other' }, { rule: 'other' }, { severity: 'warning' }]) {
            const issues = failed.issues.map(i => i === first ? { ...i, ...patch } : i);
            assert.equal(apply(broken, { ...failed, issues }), 'unknown', Object.keys(patch)[0]);
        }
        const invalid = input.replace('>100.00<', '>not-a-decimal<');
        assert.notEqual(input, invalid);
        const xsd = await validate(invalid);
        assert.equal(xsd.xsd.status, 'invalid');
        assert.equal(apply(invalid, xsd), 'fail');
        for (const patch of [{ issues: [] }, { status: 'valid' }, { schematron: good.schematron },
            { xsd: { status: 'valid' } }, { svrl: good.schematron.stages[0].svrl }]) {
            assert.equal(apply(invalid, { ...xsd, ...patch }), 'unknown');
        }
    });
}

test('A replacement manifest cannot bless changed rules, and a repaired package can be retried', async t => {
    for (const [fixture, key, file] of [['invoice-basic', 'basic', 'basic.sef.json'],
        ['invoice-xrechnung', 'xrechnung', 'xrechnung.sef.json'],
        ['invoice-xrechnung-ubl', 'xrechnung-ubl', 'cen.sef.json']]) {
        const xml = await read('fixtures/' + fixture + '.xml');
        const path = key + '/' + file;
        const replacement = await read('../rules/' + path) + ' ';
        let fault = true;
        const requests = [];
        const v = await createCore({ SaxonJS, loadAsset: async name => {
            requests.push(name);
            const bytes = await read('../rules/' + name);
            if (fault && name === path) return replacement;
            if (fault && name === key + '/manifest.json') {
                const manifest = JSON.parse(bytes);
                manifest.files[file] = sha(replacement);
                return JSON.stringify(manifest, null, 2) + '\n';
            }
            return bytes;
        } });
        t.after(() => v.dispose());
        const report = await v.validateXml(xml);
        assert.equal(report.status, 'not-checked');
        assert.equal(report.failure, 'rules-unavailable');
        assert.deepEqual(requests, [key + '/manifest.json']);
        fault = false;
        assert.equal((await v.validateXml(xml)).status, 'valid');
    }
});

test('Recombining history rechecks current stages and the exact aggregate findings', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const xml = await read('fixtures/invoice-basic.xml');
    const report = await validator.validateXml(xml, { release: 'both' });
    const result = V.invoiceChecks({ id: report.profileId }, {});
    result.xmlSha256 = report.sourceSha256;
    V.applyXmlReport(result, report);
    assert.equal(V.summary(result).status, 'pass');
    report.versions['2.6.0'].schematron.stages[0].key = 'basic';
    V.applyHistoricalXmlReports(result, {}, []);
    assert.equal(V.summary(result).status, 'unknown');
    const failed = await validator.validateXml(xml.replaceAll('EUR', 'ZZZ'), { release: 'both' });
    assert.equal(V.assessXmlReleases(failed).status, 'fail');
    for (const issues of [undefined, [], failed.issues.slice(1), failed.issues.map(i => ({ ...i, release: '2.5.2' }))]) {
        assert.equal(V.assessXmlReleases({ ...failed, issues }).reason, 'incomplete');
    }
});
