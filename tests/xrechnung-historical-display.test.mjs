import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { JSDOM } from 'jsdom';
import { XR_ARCHIVES, XR_PACKS } from '../src/xml-validator/xrechnung-archives.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';
import { UBL_PROFILE } from '../src/xml-validator/ubl-profiles.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const { window } = new JSDOM('', { runScripts: 'outside-only' });
window.eval(await read('../src/validation.js'));
const v = window.InvoiceValidation;
const fixtures = {
    cii: await read('fixtures/invoice-xrechnung.xml'),
    'ubl-invoice': await read('fixtures/invoice-xrechnung-ubl.xml'),
    'ubl-creditnote': await read('fixtures/creditnote-xrechnung-ubl.xml')
};
const validator = await createValidator();
after(() => validator.dispose());
const validate = xml => validator.validateXml(xml, { release: 'both' });
const preflight = (xml, isPdf = false) => ({
    ...v.preflight(xml, { isPdf }), xmlSha256: createHash('sha256').update(xml).digest('hex')
});
const check = (result, id) => result.checks.find(c => c.id === id);

for (const pack of XR_PACKS) {
    const { archive, syntax, label } = pack;
    test(label + ' ' + pack.root + ' separates historical XML success from current acceptance', async () => {
        for (const id of archive.ids) {
            const xml = fixtures[syntax].replace(UBL_PROFILE, id);
            const report = await validate(xml);
            const result = v.applyXmlReport(preflight(xml), report);
            assert.equal(result.profile, label);
            assert.equal(result.profileId, id);
            assert.match(check(result, 'profile').detail, /heutige Einreichung/);
            assert.match(check(result, 'reference').detail, /BT-10 unabhängig/);
            assert.equal(check(result, 'xml').status, 'pass');
            assert.ok(check(result, 'xml').detail.includes('XRechnung ' + archive.release + ' · KoSIT ' + archive.date));
            assert.equal(v.summary(result).status, 'unknown');
            assert.equal(v.summary(result).label, 'Historische XML-Prüfung bestanden · ' + label);
            assert.equal(v.supportsHistoricalXml(report), false);
            v.applyHistoricalXmlReports(result, {});
            assert.equal(result.historicalXml, undefined);
            assert.equal(result.xmlReleases, undefined);
            const missing = xml.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, '');
            const failed = v.applyXmlReport(preflight(missing), await validate(missing));
            assert.ok(failed.issues.some(i => i.rule === 'BR-DE-15' && i.severity === 'error'));
            assert.equal(v.summary(failed).status, 'fail');
            assert.match(v.summary(failed).label, /Historische XML-Prüfung fehlgeschlagen/);
            assert.ok(check(failed, 'xml').detail.includes(archive.date));
        }
    });
}

test('Incomplete or incompatible KoSIT reports cannot confirm historical CII or either UBL syntax', async () => {
    for (const pack of XR_PACKS.filter(p => p.archive.version === '2.3')) {
        const xml = fixtures[pack.syntax].replace(UBL_PROFILE, pack.archive.profileId);
        const report = await validate(xml);
        const { schematron } = report;
        const other = pack.syntax === 'ubl-invoice' ? 'ubl-creditnote' : 'ubl-invoice';
        for (const change of [
            { historical: false }, { profileId: UBL_PROFILE }, { profile: 'XRechnung 3.0 (CII)' },
            { xrechnungVersion: '2.2' }, { xrechnungRelease: '2.2.0' }, { configurationDate: '' },
            { syntax: other }, { xsd: undefined }, { schematron: undefined }, { status: 'not-checked' },
            { schematron: { ...schematron, stages: [...schematron.stages].reverse() } },
            { schematron: { ...schematron, stages: schematron.stages.slice(0, 1) } },
            { schematron: { ...schematron, fired: schematron.fired + 1 } }, { issues: [{ severity: 'error' }] }
        ]) {
            const result = v.applyXmlReport(preflight(xml), { ...report, ...change });
            assert.equal(check(result, 'xml').status, 'unknown');
            assert.equal(v.summary(result).label, 'Historische XML-Prüfung offen · ' + pack.label);
        }
        const current = preflight(fixtures[pack.syntax]);
        v.applyXmlReport(current, { ...report, sourceSha256: current.xmlSha256, profile: current.profile, profileId: current.profileId });
        assert.equal(check(current, 'xml').status, 'unknown');
    }
});

test('Do not infer a historical CIUS from other EN profiles, similar spellings or ambiguous BT-24', () => {
    const id = XR_ARCHIVES['2.3'].profileId;
    for (const [syntax, xml] of Object.entries(fixtures)) {
        const tag = syntax === 'cii' ? 'ram:ID' : 'cbc:CustomizationID';
        for (const other of [
            'urn:cen.eu:en16931:2017', 'urn:ce.eu:en16931:2017', ' ' + id, id + ' ', id + '.1',
            id.replace('2.3', '2.4'), id.replace('xoev-de:kosit:standard', 'xeinkauf.de:kosit'),
            id + '#conformant#urn:xoev-de:kosit:extension:xrechnung_2.3',
            id + '</' + tag + '><' + tag + '>' + id, '<' + tag + '>' + id + '</' + tag + '>'
        ]) {
            const result = preflight(xml.replace(UBL_PROFILE, other));
            assert.doesNotMatch(result.profile, /^XRechnung /);
            assert.doesNotMatch(check(result, 'profile').detail, /Historisches Profil/);
        }
    }
});

test('Historical CII XML cannot override independent PDF failures or turn a hybrid invoice green', async () => {
    const pack = XR_PACKS.find(p => p.archive.version === '2.1' && p.syntax === 'cii');
    const xml = fixtures.cii.replace(UBL_PROFILE, pack.archive.profileId);
    const result = v.applyXmlReport(preflight(xml, true), await validate(xml));
    assert.equal(check(result, 'xml').status, 'pass');
    assert.equal(v.summary(result).status, 'unknown');
    result.pdfValidation = { pdfA: { status: 'invalid' } };
    assert.equal(v.summary(result).status, 'fail');
    assert.throws(() => preflight(fixtures['ubl-invoice'].replace(UBL_PROFILE, pack.archive.profileId), true), /CII/);
});
