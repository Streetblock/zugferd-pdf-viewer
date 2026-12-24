import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SaxonJS from 'saxon-js';
import { createValidator as createCore } from '../src/xml-validator/core.mjs';
import { createValidator, SUPPORTED_PROFILES } from '../src/xml-validator/node.mjs';
import { XR_ARCHIVES } from '../src/xml-validator/xrechnung-archives.mjs';
import { XR_VARIANTS } from '../src/xml-validator/xrechnung-variants.mjs';
import { sublineControls } from './kosit-variant-samples.mjs';
import { XR_ID } from './xrechnung-cases.mjs';
import { CVD_ID, cvdFixture } from './xrechnung-cvd-cases.mjs';

const fixture = kind => readFile(new URL('fixtures/' + kind + '.xml', import.meta.url), 'utf8');
const cii = await fixture('invoice-xrechnung');
const invoice = await fixture('invoice-xrechnung-ubl');
const credit = await fixture('creditnote-xrechnung-ubl');
const extension = version => (version === '3.0' ? XR_ID + '#conformant#urn:xeinkauf.de'
    : XR_ARCHIVES[version].profileId + '#conformant#urn:xoev-de') + ':kosit:extension:xrechnung_' + version;

test('Exact Extension identifiers select the published scenarios and the original XML rules', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    assert.equal(XR_VARIANTS.filter(v => v.variant === 'extension').length, 8);
    for (const version of ['2.0', '2.1', '2.2', '2.3', '3.0']) {
        const profileId = extension(version);
        assert.ok(SUPPORTED_PROFILES.includes(profileId));
        const formats = ['2.0', '2.1'].includes(version) ? [invoice] : [invoice, cii];
        for (const xml of formats) await t.test(version + (xml === cii ? ' CII' : ' UBL'), async () => {
            const original = xml.replace(XR_ID, profileId);
            const r = await validator.validateXml(original, { release: 'both' });
            assert.equal(r.status, 'valid', JSON.stringify(r.issues));
            assert.equal(r.profileId, profileId);
            assert.equal(r.scenario, 'EN16931 XRechnung Extension (' + (xml === cii ? 'CII' : 'UBL Invoice') + ')');
            assert.equal(r.xrechnungVersion, version);
            assert.equal(r.xrechnungVariant, 'extension');
            assert.equal(!!r.historical, version !== '3.0');
            assert.equal(r.versions, undefined);
            assert.equal(r.release, undefined);
            assert.ok(r.sourceArchiveSha256 && r.schemaEntry);
            for (const label of [r.ruleset, r.scope, r.profile]) {
                assert.match(label, /Extension/);
                assert.doesNotMatch(label, /CIUS/);
            }
            assert.deepEqual(r.schematron.stages.map(s => s.key), ['cen', 'xrechnung']);
            assert.ok(r.schematron.stages.every(s => s.fired > 0 && s.svrl.includes('schematron-output')));
            const invalid = await validator.validateXml(original.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, ''));
            assert.equal(invalid.status, 'invalid');
            assert.ok(invalid.issues.some(i => i.rule === 'BR-DE-15' && i.severity === 'error'));
            assert.equal((await validator.validateXml(original, { release: '2.3' })).status, 'unsupported');
        });
    }
});

test('Unsupported Extension roots and modified BT-24 do not load a fallback validator', async t => {
    const requests = [];
    const v = await createCore({ SaxonJS, loadAsset: name => requests.push(name) });
    t.after(() => v.dispose());
    for (const version of ['1.2', '2.0', '2.1', '2.2', '2.3', '3.0']) {
        const id = extension(version);
        const roots = version === '1.2' ? [cii, invoice, credit] : ['2.0', '2.1'].includes(version) ? [cii, credit] : [credit];
        for (const xml of roots) assert.equal((await v.validateXml(xml.replace(XR_ID, id))).status, 'unsupported');
        for (const value of [' ' + id, id + ' ', id + '.1', id.replace('#conformant#', '#compliant#')]) {
            for (const xml of [invoice, cii]) assert.equal((await v.validateXml(xml.replace(XR_ID, value))).status, 'unsupported');
        }
    }
    const mixed = invoice.replace(XR_ID, XR_ID + '</cbc:CustomizationID><cbc:CustomizationID>' + extension('3.0'));
    assert.equal((await v.validateXml(mixed)).issues[0].rule, 'PROFILE-AMBIGUOUS');
    assert.deepEqual(requests, []);
});

test('Same executable, separate severity policies and Extension-specific subline checks', async t => {
    const v = await createValidator();
    t.after(() => v.dispose());
    const { subline, taxed } = sublineControls(invoice);
    const id = extension('3.0');
    const invalid = await v.validateXml(subline.replace(XR_ID, id));
    assert.equal(invalid.status, 'invalid');
    assert.ok(invalid.issues.some(i => i.rule === 'BR-DEX-03' && i.severity === 'error'));
    for (const ext of [true, false, true]) {
        const r = await v.validateXml(ext ? taxed.replace(XR_ID, id) : taxed);
        assert.equal(r.rulesetSha256, invalid.rulesetSha256);
        assert.equal(r.status, ext ? 'valid' : 'invalid');
        assert.equal(r.issues.find(i => i.rule === 'UBL-CR-646').severity, ext ? 'info' : 'error');
        r.customLevels['UBL-CR-646'] = 'warning';
    }
});

test('Unrelated current scenario metadata cannot be cached as an Extension success', async () => {
    for (const xml of [cii, invoice]) {
        let fault = true;
        const validator = await createCore({ SaxonJS, loadAsset: async name => {
            const text = await readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
            return fault && name.endsWith('manifest.json') ? text.replace(/scenarios.xml": "[a-f0-9]+"/, 'scenarios.xml": "stale"') : text;
        } });
        try {
            const original = xml.replace(XR_ID, extension('3.0'));
            assert.equal((await validator.validateXml(original)).status, 'not-checked');
            fault = false;
            assert.equal((await validator.validateXml(original)).status, 'valid');
        } finally { validator.dispose(); }
    }
});

test('CVD 0.9 accepts the six vehicle classes and all three clean vehicle attributes in each syntax', async t => {
    assert.ok(SUPPORTED_PROFILES.includes(CVD_ID));
    const v = await createValidator();
    t.after(() => v.dispose());
    for (const syntax of ['cii', 'ubl-invoice', 'ubl-creditnote']) await t.test(syntax, async () => {
        const original = cvdFixture(syntax);
        const categories = ['M1', 'M2', 'M3', 'N1', 'N2', 'N3'];
        const attributes = ['zero-emission', 'clean', 'other'];
        for (const [i, category] of categories.entries()) {
            const xml = original.replace('>M2<', '>' + category + '<').replace('>clean<', '>' + attributes[i % 3] + '<');
            const r = await v.validateXml(xml, { release: 'both' });
            assert.equal(r.status, 'valid', JSON.stringify(r.issues));
            assert.equal(r.xrechnungVariant, 'cvd');
            assert.equal(r.xrechnungRelease, '3.0.2');
            assert.equal(r.configurationDate, '2026-08-31');
            assert.equal(r.historical, undefined);
            assert.equal(r.versions, undefined);
            assert.equal(r.syntax ?? 'cii', syntax);
            for (const label of [r.profile, r.ruleset, r.scope]) assert.match(label, /CVD 0\.9/);
            assert.deepEqual(r.issues.map(i => [i.rule, i.originalFlag, i.severity]), [['BR-CL-13', 'fatal', 'info']]);
            assert.deepEqual(r.schematron.stages.map(s => s.key), ['cen', 'xrechnung']);
            r.customLevels['BR-CL-13'] = 'error';
        }
        // Keep the same item. The temporary UNTDID 7143 exception only
        // belongs to the CVD scenario, including when both use cached XSLTs.
        const ordinary = await v.validateXml(original.replace(CVD_ID, XR_ID));
        assert.equal(ordinary.status, 'invalid');
        assert.ok(ordinary.issues.some(i => i.rule === 'BR-CL-13' && i.severity === 'error'));
        assert.equal((await v.validateXml(original)).status, 'valid');
        for (const [field, rule] of [['>clean<', 'BR-DE-CVD-05'], ['>M2<', 'BR-DE-CVD-04'],
            ['>CVD-VERTRAG-1<', 'BR-DE-CVD-01'], ['>CVD-VERGABE-1<', 'BR-DE-CVD-02']]) {
            const bad = await v.validateXml(original.replace(field, field.startsWith('>CVD-') ? '> <' : '>invalid<'));
            assert.equal(bad.status, 'invalid');
            assert.ok(bad.issues.some(i => i.rule === rule && i.severity === 'error'), rule);
        }
    });
});

test('CVD requires the full current identifier and does not combine with Extension', async t => {
    const requests = [];
    const v = await createCore({ SaxonJS, loadAsset: name => requests.push(name) });
    t.after(() => v.dispose());
    for (const xml of [cii, invoice, credit]) {
        for (const value of [CVD_ID + ' ', ' ' + CVD_ID, CVD_ID + '.1', CVD_ID.replace('cvd_0.9', 'cvd_1.0'),
            CVD_ID.replace(XR_ID, extension('3.0')), CVD_ID.replace(XR_ID, XR_ARCHIVES['2.3'].profileId),
            CVD_ID.replace('#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_', '#conformant#urn:xeinkauf.de:kosit:xrechnung:cvd_')]) {
            const r = await v.validateXml(xml.replace(XR_ID, value));
            assert.equal(r.status, 'unsupported');
            assert.equal(r.issues[0].rule, 'PROFILE-UNSUPPORTED');
        }
    }
    assert.deepEqual(requests, []);
});
