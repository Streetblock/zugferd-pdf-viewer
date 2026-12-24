import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import SaxonJS from 'saxon-js';
import { createValidator as createCore, sha256 } from '../src/xml-validator/core.mjs';
import { EN_SOURCES } from '../src/xml-validator/en16931-data.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';
import { en16931Controls, enId } from './en16931-samples.mjs';
import { XR_ID } from './xrechnung-cases.mjs';

// This suite runs from the checkout alone. Only test:en16931 needs the
// upstream archives, KoSIT CLI and SaxonJ.
const controls = await en16931Controls();
const input = id => controls.find(s => s.id === id).bytes;
const read = name => readFile(new URL('../rules/' + name, import.meta.url), name.endsWith('.gz') ? undefined : 'utf8');
const errors = report => [...new Set(report.issues.filter(i => i.severity === 'error').map(i => i.rule))].sort();

test('The three EN scenarios run a single CEN stage after their own XSD', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    assert.equal(controls.length, 63);
    assert.equal(controls.filter(s => s.previousFatal).length, 6);
    for (const sample of controls) await t.test(sample.id, async () => {
        const { bytes, syntax, fatal, previousFatal, warning, xsdError } = sample;
        const meta = EN_SOURCES[syntax === 'cii' ? 'cii' : 'ubl'];
        const result = await validator.validateEn16931(bytes);
        assert.equal(result.syntax, syntax);
        assert.equal(result.cenVersion, '1.3.17');
        assert.equal(result.sourceArchiveSha256, meta.sourceArchiveSha256);
        assert.equal(result.stylesheetSha256, meta.sourceSha256);
        assert.equal(result.schemaSha256, meta.schemaSha256);
        assert.equal(result.rulesetSha256, meta.sha256);
        assert.equal(result.status, xsdError || fatal.length ? 'invalid' : 'valid');
        assert.deepEqual(errors(result), xsdError ? ['XSD'] : [...fatal].sort());
        if (xsdError) {
            assert.equal(result.xsd.status, 'invalid');
            assert.equal(result.schematron.status, 'not-checked');
            assert.equal(result.schematron.fired, 0);
            return;
        }
        assert.equal(result.xsd.status, 'valid');
        assert.deepEqual(result.schematron.stages.map(s => s.key), ['cen']);
        assert.deepEqual(result.customLevels, {});
        assert.ok(result.schematron.fired > 0);
        if (warning) assert.ok(result.issues.some(i => i.rule === warning && i.severity === 'warning'));
        if (previousFatal) {
            const previous = await validator.validateEn16931(bytes, { cenVersion: '1.3.16' });
            assert.equal(previous.status, 'invalid');
            assert.equal(previous.cenVersion, '1.3.16');
            assert.deepEqual(errors(previous), previousFatal);
            assert.notEqual(previous.rulesetSha256, result.rulesetSha256);
            assert.equal(previous.sourceSha256, result.sourceSha256);
        }
    });
});

test('Generic EN requires unambiguous exact BT-24 and never substitutes another profile', async t => {
    const requests = [];
    const v = await createCore({ SaxonJS, loadAsset: name => requests.push(name) });
    t.after(() => v.dispose());
    for (const syntax of ['cii', 'ubl-invoice', 'ubl-creditnote']) {
        const xml = input(syntax + ' valid').toString();
        const withId = id => Buffer.from(xml.replace(enId, id));
        const tag = syntax === 'cii' ? 'ram:ID' : 'cbc:CustomizationID';
        for (const id of [XR_ID, enId + ' ', ' ' + enId, enId + '#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0',
            enId + '#compliant#urn:factur-x.eu:1p0:basic', enId + '#conformant#urn:factur-x.eu:1p0:extended']) {
            const report = await v.validateEn16931(withId(id));
            assert.equal(report.status, 'unsupported');
            assert.equal(report.issues[0].rule, 'PROFILE-UNSUPPORTED');
        }
        for (const id of ['urn:<!--split-->cen.eu:en16931:2017', 'urn:<?split text?>cen.eu:en16931:2017',
            '<nested>' + enId + '</nested>', enId + '</' + tag + '><' + tag + '>' + enId]) {
            assert.equal((await v.validateEn16931(withId(id))).issues[0].rule, 'PROFILE-AMBIGUOUS');
        }
        assert.equal((await v.validateEn16931(withId(''))).issues[0].rule, 'PROFILE-MISSING');
        if (syntax !== 'cii') assert.equal((await v.validateXml(withId(enId), { release: '2.3' })).status, 'unsupported');
    }
    await assert.rejects(v.validateEn16931(input('cii valid'), { cenVersion: 'future' }), /Regelstand/);
    assert.equal((await v.validateEn16931(Buffer.from('<!DOCTYPE root><root/>'))).issues[0].rule, 'XML-PARSE');
    assert.deepEqual(requests, []);
});

test('Automatic UBL dispatch shares the EN program across roots but keeps CIUS severity separate', async t => {
    const requests = [];
    const v = await createCore({ SaxonJS, loadAsset: name => { requests.push(name); return read(name); } });
    t.after(() => v.dispose());
    for (const syntax of ['ubl-invoice', 'ubl-creditnote']) {
        const bytes = input(syntax + ' unknown unit');
        const en = await v.validateXml(bytes, { release: 'both' });
        assert.equal(en.syntax, syntax);
        assert.equal(en.status, 'invalid');
        assert.deepEqual(errors(en), ['BR-CL-23']);
        assert.equal(en.versions, undefined);
        assert.ok(en.schemaEntry.endsWith(syntax === 'ubl-invoice' ? 'UBL-Invoice-2.1.xsd' : 'UBL-CreditNote-2.1.xsd'));
        const xr = await v.validateXml(Buffer.from(bytes.toString().replace(enId, XR_ID)));
        assert.ok(xr.issues.some(i => i.rule === 'BR-CL-23' && i.severity === 'warning'));
        assert.deepEqual(errors(await v.validateXml(bytes)), ['BR-CL-23']);
    }
    assert.equal(requests.filter(name => name === 'en16931-eu/ubl.sef.gz').length, 1);
    assert.equal(requests.filter(name => name === 'xrechnung-ubl/schemas.json').length, 2);
});

test('One CII snapshot yields separate EN and FeRD outcomes while preserving the original API', async t => {
    const v = await createValidator();
    t.after(() => v.dispose());
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const bytes = Buffer.from(xml.replace('</ram:SpecifiedLineTradeSettlement>',
        '<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>TEST</ram:IssuerAssignedID></ram:AdditionalReferencedDocument>$&'));
    const digest = await sha256(bytes);
    const original = await v.validateXml(bytes);
    assert.equal(original.release, '2.5.2');
    assert.equal(original.en16931, undefined);
    let callbacks = 0;
    const pending = v.validateXml(bytes, { release: 'both', includeEn16931: true, onSourceText() { callbacks++; } });
    bytes.fill(0);
    const result = await pending;
    assert.equal(callbacks, 1);
    assert.equal(result.en16931.status, 'valid');
    assert.equal(result.status, 'invalid');
    assert.equal(result.en16931.sourceSha256, digest);
    assert.deepEqual(Object.keys(result.versions), ['2.5.2', '2.6.0']);
    for (const report of Object.values(result.versions)) {
        assert.equal(report.status, 'invalid');
        assert.equal(report.sourceSha256, digest);
    }
});

test('Missing or damaged EU rules never yield a pass or poison a retry or the FeRD comparison', async t => {
    let bad = 'schema';
    const v = await createCore({ SaxonJS, loadAsset: async name => {
        const data = await read(name);
        if (name === 'xrechnung/schemas.json' && bad === 'schema') return data + ' ';
        if (name === 'xrechnung/cen.sef.json' && bad === 'old') return '{}';
        if (name !== 'en16931-eu/cii.sef.gz') return data;
        if (bad === 'missing') throw new Error('Missing EN program');
        if (bad === 'damaged') return data.subarray(5);
        return gunzipSync(data); // Some HTTP hosts decode gzip before delivery.
    } });
    t.after(() => v.dispose());
    const bytes = await readFile(new URL('fixtures/invoice.xml', import.meta.url));
    for (bad of ['schema', 'old', 'damaged', 'missing']) {
        const en = await v.validateEn16931(bytes, { cenVersion: bad === 'old' ? '1.3.16' : '1.3.17' });
        assert.equal(en.status, 'not-checked');
        assert.equal(en.issues[0].rule, 'ENGINE-ERROR');
    }
    const result = await v.validateXml(bytes, { release: 'both', includeEn16931: true });
    assert.equal(result.en16931.status, 'not-checked');
    assert.equal(result.status, 'valid');
    bad = null;
    assert.equal((await v.validateEn16931(bytes)).status, 'valid');
    assert.equal((await v.validateEn16931(bytes, { cenVersion: '1.3.16' })).status, 'valid');
});
