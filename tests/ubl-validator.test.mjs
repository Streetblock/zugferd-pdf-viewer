import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import SaxonJS from 'saxon-js';
import { createValidator } from '../src/xml-validator/node.mjs';
import { createValidator as createCore } from '../src/xml-validator/core.mjs';
import { UBL_PACKS, UBL_PROFILE, UBL_CONFIG_HASH } from '../src/xml-validator/ubl-profiles.mjs';
import { ublKositCases } from './kosit-ubl-cases.mjs';

const fixture = kind => readFile(new URL('fixtures/' + kind + '-xrechnung-ubl.xml', import.meta.url), 'utf8');
const read = name => readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
const invoice = await fixture('invoice');
const credit = await fixture('creditnote');

test('UBL project fixtures and single-field controls exercise the right XSD and both CIUS stages', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    for (const pack of UBL_PACKS) {
        const xml = await fixture(pack.root.toLowerCase());
        for (const c of ublKositCases(xml, pack.syntax)) await t.test(c.name, async () => {
            const report = await validator.validateXml(c.bytes, { release: 'both' });
            assert.equal(report.sourceSha256, createHash('sha256').update(c.bytes).digest('hex'));
            assert.equal(report.sourceArchiveSha256, UBL_CONFIG_HASH);
            assert.equal(report.status, c.status, JSON.stringify(report.issues));
            assert.equal(report.syntax, c.syntax);
            assert.equal(report.schemaEntry, pack.schema);
            assert.equal(report.profile, 'XRechnung 3.0 (UBL)');
            assert.equal(report.versions, undefined);
            if (c.rule) {
                const issue = report.issues.find(i => i.rule === c.rule);
                assert.ok(issue, JSON.stringify(report.issues));
                if (c.severity) assert.equal(issue.severity, c.severity);
            } else assert.deepEqual(report.issues, []);
            if (c.rule === 'XSD') {
                assert.equal(report.xsd.status, 'invalid');
                assert.equal(report.schematron.fired, 0);
                return;
            }
            assert.deepEqual(report.customLevels, pack.customLevels);
            assert.equal(report.xsd.status, 'valid');
            const { stages, fired } = report.schematron;
            assert.deepEqual(stages.map(s => s.key), ['cen', 'xrechnung']);
            assert.equal(fired, stages[0].fired + stages[1].fired);
            for (const stage of stages) assert.ok(stage.fired > 0 && stage.svrl && stage.sha256.length === 64);
        });
    }
});

test('UBL routing rejects unknown, ambiguous, misplaced or foreign BT-24 without consulting any rules', async t => {
    const requests = [];
    const v = await createCore({ SaxonJS, loadAsset: name => requests.push(name) });
    t.after(() => v.dispose());
    const element = '<cbc:CustomizationID>' + UBL_PROFILE + '</cbc:CustomizationID>';
    for (const value of ['urn:cen.eu:en16931:2017 ', 'urn:factur-x.eu:1p0:minimum', UBL_PROFILE + ' ',
        UBL_PROFILE + '#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0 ',
        UBL_PROFILE + '#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9.1', UBL_PROFILE.replace('3.0', '2.3')]) {
        const r = await v.validateXml(invoice.replace(UBL_PROFILE, value));
        assert.equal(r.status, 'unsupported');
        assert.equal(r.issues[0].rule, 'PROFILE-UNSUPPORTED');
    }
    for (const xml of [invoice.replace(element, element.repeat(2)),
        credit.replace(UBL_PROFILE, '<cbc:ID>' + UBL_PROFILE + '</cbc:ID>')]) {
        assert.equal((await v.validateXml(xml)).issues[0].rule, 'PROFILE-AMBIGUOUS');
    }
    for (const xml of [invoice.replace(element, '<cac:Party>' + element + '</cac:Party>'),
        credit.replace(element, '<cbc:ProfileID>' + UBL_PROFILE + '</cbc:ProfileID>'),
        invoice.replaceAll('cbc:CustomizationID', 'cac:CustomizationID')]) {
        assert.equal((await v.validateXml(xml)).issues[0].rule, 'PROFILE-MISSING');
    }
    assert.equal((await v.validateXml(invoice.replace('xsd:Invoice-2', 'xsd:CreditNote-2'))).status, 'unsupported');
    assert.equal((await v.validateXml(credit, { release: '2.1' })).status, 'unsupported');
    assert.equal((await v.validateXml(credit.replace('<CreditNote ', '<!DOCTYPE CreditNote><CreditNote '))).status, 'invalid');
    assert.deepEqual(requests, []);
});

test('one UBL download serves separate Invoice and CreditNote schemas in either order', async () => {
    for (const pair of [[invoice, credit], [credit, invoice]]) {
        const requests = [];
        const v = await createCore({ SaxonJS, loadAsset: name => { requests.push(name); return read(name); } });
        try {
            for (const xml of [...pair, ...pair]) {
                const r = await v.validateXml(xml.replaceAll('cbc:', 'x:').replace('xmlns:cbc=', 'xmlns:x='));
                assert.equal(r.status, 'valid');
            }
            assert.deepEqual(requests, ['manifest.json', 'schemas.json', 'cen.sef.json', 'xrechnung.sef.json']
                .map(n => 'xrechnung-ubl/' + n));
        } finally { v.dispose(); }
    }
});

test('a stale UBL scenario or broken stage stays open and can be retried', async t => {
    let fault;
    const v = await createCore({ SaxonJS, loadAsset: async name => {
        const text = await read(name);
        if (fault === 'manifest' && name.endsWith('/manifest.json')) {
            return text.replace('UBL-Invoice-2.1.xsd",', 'UBL-CreditNote-2.1.xsd",');
        }
        if (name.endsWith('/' + fault)) return text + ' ';
        return text;
    } });
    t.after(() => v.dispose());
    for (fault of ['manifest', 'schemas.json', 'cen.sef.json', 'xrechnung.sef.json']) {
        const r = await v.validateXml(invoice);
        assert.equal(r.status, 'not-checked', fault);
        assert.equal(r.issues[0].rule, 'ENGINE-ERROR');
    }
    fault = null;
    assert.equal((await v.validateXml(invoice)).status, 'valid');
    assert.equal((await v.validateXml(credit)).status, 'valid');
});
