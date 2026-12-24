import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import SaxonJS from 'saxon-js';
import { createValidator as createCore } from '../src/xml-validator/core.mjs';
import { createValidator, SUPPORTED_PROFILES } from '../src/xml-validator/node.mjs';
import { XR_ARCHIVES, XR_PACKS } from '../src/xml-validator/xrechnung-archives.mjs';
import { XR_MANIFEST_HASHES } from '../src/xml-validator/xrechnung-manifests.mjs';
import { sha256 } from '../tools/pinned-zip.mjs';
import { XR_ID } from './xrechnung-cases.mjs';

const read = name => readFile(new URL('../rules/' + name, import.meta.url), name.endsWith('.gz') ? undefined : 'utf8');
const fixture = name => readFile(new URL('fixtures/' + name + '.xml', import.meta.url), 'utf8');
const originals = {
    cii: await fixture('invoice-xrechnung'), 'ubl-invoice': await fixture('invoice-xrechnung-ubl'),
    'ubl-creditnote': await fixture('creditnote-xrechnung-ubl')
};
const example = p => originals[p.syntax].replace(XR_ID, p.archive.profileId);

test('Retired XRechnung manifests, two executable stages, original schemas and IBAN evidence', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    assert.equal(XR_PACKS.length, 18);
    for (const pack of XR_PACKS) await t.test(pack.key, async () => {
        const { archive, assetKey, syntax } = pack;
        for (const id of archive.ids) assert.ok(SUPPORTED_PROFILES.includes(id));
        const raw = await read(assetKey + '/manifest.json');
        assert.equal(sha256(raw), XR_MANIFEST_HASHES[archive.version]);
        const manifest = JSON.parse(raw);
        assert.equal(manifest.source, archive.url);
        const xml = example(pack);
        const r = await validator.validateXml(xml, { release: 'both' });
        assert.equal(r.status, 'valid');
        assert.deepEqual(r.issues, []);
        assert.equal(r.sourceArchiveSha256, archive.sha256);
        assert.equal(r.sourceSha256, sha256(xml));
        assert.equal(r.syntax ?? 'cii', syntax);
        assert.equal(r.schemaEntry, pack.schema);
        assert.equal(r.schemaSha256, sha256(await read(pack.schemaKey + '/schemas.json')));
        assert.equal(r.release, undefined);
        assert.equal(r.versions, undefined);
        assert.equal(r.xrechnungRelease, archive.release);
        assert.equal(r.configurationDate, archive.date);
        const digests = pack.stages.map(stage => manifest.stages[stage.sef].sha256);
        assert.equal(r.rulesetSha256, sha256(digests.join('\n')));
        assert.deepEqual(r.schematron.stages.map(s => s.sha256), digests);
        for (const stage of r.schematron.stages) assert.ok(stage.fired > 0 && stage.svrl.includes('schematron-output'));
        const bad = await validator.validateXml(xml.replace('DE02100100100006820101', 'DE03100100100006820101'));
        assert.equal(bad.status, 'valid');
        assert.deepEqual(bad.issues.map(i => [i.rule, i.severity]), archive.version === '1.1' ? [] : [['BR-DE-19', 'warning']]);
        if (archive.version !== '1.1') assert.match(bad.issues[0].test, /xs:integer\(/, 'SVRL retains the original predicate');
        const misplaced = await validator.validateXml(xml, { release: '2.3' });
        assert.equal(misplaced.status, 'unsupported', 'Explicit ZUGFeRD 2.3 cannot stand in for KoSIT');
    });
});

test('Reject ambiguous, modified, mismatched and undocumented BT-24 without loading any rules', async t => {
    const requested = [];
    const v = await createCore({ SaxonJS, loadAsset: name => requested.push(name) });
    t.after(() => v.dispose());
    for (const [syntax, xml] of Object.entries(originals)) {
        const tag = syntax === 'cii' ? 'ram:ID' : 'cbc:CustomizationID';
        for (const { profileId: id } of Object.values(XR_ARCHIVES)) {
            for (const value of [' ' + id, id + ' ', id + '.1', id + '#conformant#urn:xoev-de:kosit:extension:xrechnung_2.4']) {
                assert.equal((await v.validateXml(xml.replace(XR_ID, value))).status, 'unsupported');
            }
            for (const value of [id + '</' + tag + '><' + tag + '>' + id, '<' + tag + '>' + id + '</' + tag + '>']) {
                const r = await v.validateXml(xml.replace(XR_ID, value));
                assert.equal(r.status, 'invalid');
                assert.equal(r.issues[0].rule, 'PROFILE-AMBIGUOUS');
            }
        }
        for (const value of ['urn:ce.eu:en16931:2017', XR_ARCHIVES['2.3'].profileId.replace('2.3', '2.4'),
            XR_ARCHIVES['1.1'].profileId.replace('1.1', '1.0')]) {
            assert.equal((await v.validateXml(xml.replace(XR_ID, value))).status, 'unsupported');
        }
    }
    for (const tag of ['rsm:ExchangedDocumentContext', 'ram:GuidelineSpecifiedDocumentContextParameter']) {
        const xml = originals.cii.replace(XR_ID, XR_ARCHIVES['2.3'].profileId).replace('<' + tag + '>', '<' + tag + '/>$&');
        assert.equal((await v.validateXml(xml)).issues[0].rule, 'PROFILE-AMBIGUOUS');
    }
    assert.deepEqual(requested, []);
});

test('A damaged manifest, XSD or compressed stage stays open, never falls back and can be retried', async t => {
    const p = XR_PACKS.find(p => p.archive.version === '2.2' && p.syntax === 'ubl-creditnote');
    const requests = [];
    let fault;
    const v = await createCore({ SaxonJS, loadAsset: async name => {
        requests.push(name);
        const bytes = await read(name);
        if (fault === name) return typeof bytes === 'string' ? bytes + ' ' : bytes.subarray(0, -1);
        if (name.endsWith('.gz') && fault === 'decoded') return gunzipSync(bytes);
        if (name.endsWith('.gz') && fault === 'missing') throw new Error('test 404');
        return bytes;
    } });
    t.after(() => v.dispose());
    const names = [p.assetKey + '/manifest.json', p.schemaKey + '/schemas.json', ...p.stages.map(s => p.assetKey + '/' + s.sef)];
    for (fault of [...names, 'missing']) {
        const r = await v.validateXml(example(p));
        assert.equal(r.status, 'not-checked');
        assert.equal(r.historical, true);
        assert.equal(r.schematron.fired, 0);
        assert.equal(r.issues[0].rule, 'ENGINE-ERROR');
    }
    assert.deepEqual(new Set(requests), new Set(names));
    fault = 'decoded';
    assert.equal((await v.validateXml(example(p))).status, 'valid');
    const before = requests.length;
    assert.equal((await v.validateXml(example(p))).status, 'valid');
    assert.equal(requests.length, before);
});

test('Even legacy stages need evidence of rule execution and both complete reports', async t => {
    const p = XR_PACKS[0];
    let calls = 0;
    const v = await createCore({ loadAsset: read, SaxonJS: { ...SaxonJS, transform: (...args) => ++calls === 2
        ? Promise.resolve({ principalResult: '<svrl:schematron-output xmlns:svrl="http://purl.oclc.org/dsdl/svrl"><svrl:active-pattern/></svrl:schematron-output>' })
        : SaxonJS.transform(...args) } });
    t.after(() => v.dispose());
    const r = await v.validateXml(example(p));
    assert.equal(r.status, 'not-checked');
    assert.deepEqual(r.schematron.stages.map(s => s.key), ['cen']);
    assert.equal(r.schematron.status, 'not-checked');
});

test('Reports cannot overwrite the next invoice’s KoSIT severity overrides', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const xml = originals.cii.replace(XR_ID, XR_ARCHIVES['2.3'].profileId).replace('unitCode="C62"', 'unitCode="INVALID"');
    const first = await validator.validateXml(xml);
    assert.equal(first.customLevels['BR-CL-23'], 'warning');
    first.customLevels['BR-CL-23'] = 'error';
    const second = await validator.validateXml(xml);
    assert.equal(second.status, 'valid');
    assert.equal(second.issues.find(i => i.rule === 'BR-CL-23').severity, 'warning');
});
