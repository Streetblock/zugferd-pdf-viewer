import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { JSDOM } from 'jsdom';
import { createValidator, PROFILE_ID } from '../src/xml-validator/node.mjs';
import pins from '../src/xml-rule-pins.js';
import { UBL_PROFILE } from '../src/xml-validator/ubl-profiles.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const { window } = new JSDOM('', { runScripts: 'outside-only' });
window.eval(await read('../src/xml-rule-pins.js'));
window.eval(await read('../src/validation.js'));
const v = window.InvoiceValidation;
const validator = await createValidator();
after(() => { validator.dispose(); window.close(); });
const options = { release: 'both', includeEn16931: true };
const validate = xml => validator.validateXml(xml, options);
const preflight = (xml, context) => ({
    ...v.preflight(xml, context), xmlSha256: createHash('sha256').update(xml).digest('hex')
});
const apply = (xml, report, context) => v.applyXmlReport(preflight(xml, context), report, options);
const check = (result, id) => result.checks.find(c => c.id === id);
const cii = await read('fixtures/invoice.xml');
const invoice = (await read('fixtures/invoice-xrechnung-ubl.xml')).replace(UBL_PROFILE, PROFILE_ID);
const credit = (await read('fixtures/creditnote-xrechnung-ubl.xml')).replace(UBL_PROFILE, PROFILE_ID);

for (const [xml, label] of [[cii, 'CII'], [invoice, 'UBL Invoice'], [credit, 'UBL CreditNote']]) {
    test('EN 16931 ' + label + ' reports the European result and identifies its own errors', async () => {
        const result = apply(xml, await validate(xml));
        assert.equal(result.profileId, PROFILE_ID);
        assert.equal(check(result, 'xml').title, 'EN 16931 (' + label + ') · CEN 1.3.17');
        assert.equal(check(result, 'xml').status, 'pass');
        assert.equal(v.summary(result).label, 'XML-Prüfung bestanden · EN 16931 (' + label + ')');
        assert.equal(v.summary(result).status, 'pass');
        if (xml !== cii) {
            assert.equal(result.xmlReleases, undefined);
            assert.equal(check(result, 'ferd-comparison'), undefined);
            assert.throws(() => preflight(xml, { isPdf: true }), /eingebettete CII/);
        }
        const invalid = xml.replace('unitCode="C62"', 'unitCode="INVALID"');
        const failed = apply(invalid, await validate(invalid));
        assert.equal(v.summary(failed).status, 'fail');
        assert.ok(failed.issues.some(i => i.rule === 'BR-CL-23' && i.cenVersion === '1.3.17' && !i.release));
        const badDecimal = xml.replace(/119\.00<\/(ram:DuePayableAmount|cbc:PayableAmount)>/, 'abc</$1>');
        const badXsd = apply(badDecimal, await validate(badDecimal));
        assert.equal(v.summary(badXsd).status, 'fail');
        assert.ok(badXsd.issues.some(i => i.rule === 'XSD' && i.cenVersion === '1.3.17'));
    });

    test('EN 16931 ' + label + ' requires an exact and unambiguous BT-24', async () => {
        for (const id of [' ' + PROFILE_ID, PROFILE_ID + '#unknown']) {
            const other = xml.replace(PROFILE_ID, id);
            const result = apply(other, await validate(other));
            assert.equal(result.profile, 'Unbekannt');
            assert.equal(result.en16931Assessment, undefined);
            assert.equal(v.summary(result).status, 'unknown');
        }
        const split = xml.replace(PROFILE_ID, 'urn:cen.<!--split-->eu:en16931:2017');
        const ambiguous = apply(split, await validate(split));
        assert.equal(v.summary(ambiguous).status, 'fail');
        assert.ok(ambiguous.issues.some(i => i.rule === 'PROFILE-AMBIGUOUS'));
    });
}

test('European CII success can stand alone but cannot turn a failed ZUGFeRD document green', async () => {
    const xml = cii.replace('</ram:SpecifiedLineTradeSettlement>', '<ram:AdditionalReferencedDocument>' +
        '<ram:IssuerAssignedID>TEST</ram:IssuerAssignedID></ram:AdditionalReferencedDocument>$&');
    const report = await validate(xml);
    const standalone = apply(xml, report);
    assert.equal(v.summary(standalone).status, 'pass');
    assert.equal(standalone.xmlAssessment.status, 'fail');
    assert.equal(check(standalone, 'ferd-comparison').status, 'info');
    for (const release of ['2.5.2', '2.6.0']) {
        assert.ok(check(standalone, 'ferd-comparison').detail.includes('ZUGFeRD ' + release + ' · Fehler'));
        assert.ok(standalone.issues.some(i => i.rule === 'FX-SCH-A-000616' && i.release === release && !i.cenVersion));
    }
    const hybrid = apply(xml, report, { isPdf: true });
    assert.equal(check(hybrid, 'xml').status, 'fail');
    assert.equal(check(hybrid, 'en16931').status, 'info');
    assert.equal(v.summary(hybrid).status, 'fail');
    const single = await validator.validateXml(xml, { release: '2.6.0', includeEn16931: true });
    const withSingle = apply(xml, single);
    assert.equal(v.summary(withSingle).status, 'pass');
    assert.match(check(withSingle, 'ferd-comparison').detail, /2\.6\.0 · Fehler/);
    assert.ok(withSingle.issues.some(i => i.rule === 'FX-SCH-A-000616' && i.release === '2.6.0'));
    assert.equal(v.summary(apply(xml, single, { isPdf: true })).status, 'fail');
    const missing = apply(xml, report.en16931, { isPdf: true });
    assert.equal(check(missing, 'xml').status, 'unknown');
    assert.equal(v.summary(missing).status, 'unknown');
});

test('EN 16931 requires a matching, complete CEN report even if both FeRD editions pass', async () => {
    const report = await validate(cii);
    const eu = report.en16931;
    const sch = eu.schematron;
    for (const change of [
        { sourceSha256: 'unrelated' }, { profileId: UBL_PROFILE }, { profile: 'EN16931' },
        { syntax: 'ubl-invoice' }, { scope: 'XRechnung' }, { cenVersion: '1.3.16' }, { scenario: 'XRechnung' },
        { customLevels: { 'BR-CL-23': 'warning' } }, { xsd: { status: 'not-checked' } },
        { schematron: { ...sch, stages: [] } }, { schematron: { ...sch, fired: 0 } },
        { schematron: { ...sch, stages: [{ ...sch.stages[0], key: 'xrechnung' }] } },
        { issues: [{ severity: 'error' }] }, { issues: undefined }
    ]) {
        const result = apply(cii, { ...report, en16931: { ...eu, ...change } });
        assert.equal(result.xmlAssessment.status, 'pass');
        assert.equal(v.summary(result).status, 'unknown');
    }
    assert.throws(() => apply(invoice, eu), /Prüfsumme/);
    const old = await validator.validateXml(cii, { release: 'both' });
    assert.equal(v.summary(v.applyXmlReport(preflight(cii), old)).status, 'pass');
    assert.equal(v.summary(apply(cii, old)).status, 'unknown');
    assert.equal(check(apply(cii, old, { isPdf: true }), 'xml').status, 'pass');
    assert.equal(v.summary(apply(cii, report, { b2g: true })).status, 'fail');
});

test('Historical compatibility leaves current CEN errors visible and the original edition open', async () => {
    const xml = cii.replaceAll('EUR', 'HRK');
    const result = apply(xml, await validate(xml));
    assert.equal(v.summary(result).status, 'fail');
    const pin = pins.find(p => p.fields.release === '2.3' && p.ids.includes(PROFILE_ID));
    const svrl = '<svrl:schematron-output xmlns:svrl="http://purl.oclc.org/dsdl/svrl"><svrl:fired-rule context="/"/></svrl:schematron-output>';
    const history = {
        ...pin.fields, status: 'valid', profileId: PROFILE_ID, sourceSha256: result.xmlSha256,
        xsd: { status: 'valid' }, issues: [], customLevels: {}, svrl,
        schematron: { status: 'valid', fired: 1, stages: [{ ...pin.stages[0], status: 'valid', fired: 1, svrl }] }
    };
    v.applyHistoricalXmlReports(result, { '2.3': history }, ['2.3']);
    assert.equal(result.en16931Assessment.status, 'fail');
    assert.equal(v.summary(result).status, 'unknown');
    assert.match(v.summary(result).label, /nur nach älteren Regeln/);
    assert.ok(result.issues.some(i => i.severity === 'error' && i.cenVersion === '1.3.17'));
    v.applyHistoricalXmlReports(result, {}, []);
    assert.equal(v.summary(result).status, 'fail');
    assert.equal(result.checks.filter(c => c.id === 'ferd-comparison').length, 1);
});
