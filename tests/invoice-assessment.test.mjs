import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import SaxonJS from 'saxon-js';
import { createValidator as createCore, sha256, PROFILE_ID } from '../src/xml-validator/core.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';

const read = file => readFile(new URL(file, import.meta.url), file.endsWith('.gz') ? undefined : 'utf8');
const xml = await read('fixtures/invoice.xml');
const basic = await read('fixtures/invoice-basic.xml');
const hrk = xml.replaceAll('EUR', 'HRK');
const layer = (r, id) => r.assessment.layers.find(item => item.id === id);
const validator = await createValidator();
test.after(() => validator.dispose());

test('One input snapshot and one serialization serve all layers and retain the low-level API', async () => {
    const bytes = Buffer.from(xml);
    const digest = await sha256(bytes);
    const copies = [];
    const job = validator.validateInvoice(bytes, { onSourceText: text => copies.push(text) });
    bytes.fill(0);
    await assert.rejects(validator.validateXml(xml), /bereits/);
    const r = await job;
    assert.equal(copies.length, 1);
    assert.equal(r.sourceSha256, digest);
    assert.equal(r.xmlSha256, digest);
    assert.equal(r.assessment.status, 'pass');
    assert.equal(r.summary.status, r.assessment.status);
    assert.equal(r.assessment.history.reason, 'not-needed');
    assert.equal(r.historicalXml, undefined);
    for (const part of [r.xmlValidation, r.xmlValidation.en16931, ...Object.values(r.xmlValidation.versions), r.germanVat]) {
        assert.equal(part.sourceSha256, digest);
    }
    for (const id of ['syntax', 'en16931', 'zugferd-2.5.2', 'zugferd-2.6.0']) assert.equal(layer(r, id).status, 'pass');
    assert.equal(layer(r, 'german-vat').status, 'warning');
    assert.equal(layer(r, 'pdfa').status, 'not-applicable');
    assert.equal(r.assessment.technical, undefined);
    assert.equal(r.assessment.visualReview, undefined);
    assert.equal((await validator.validateXml(xml)).release, '2.5.2');
});

test('A mixed FeRD result stays open for a profile without a standalone EN verdict', async () => {
    const r = await validator.validateInvoice(basic.replace('unitCode="C62"', 'unitCode=""'));
    assert.equal(layer(r, 'en16931'), undefined);
    assert.equal(layer(r, 'zugferd-2.5.2').status, 'pass');
    assert.equal(layer(r, 'zugferd-2.6.0').status, 'fail');
    assert.equal(r.assessment.history.reason, 'not-needed');
    assert.equal(r.assessment.reason, 'version-uncertain');
    assert.equal(r.summary.status, 'unknown');
});

test('An independent EN result survives a missing FeRD package but cannot replace it in a PDF', async t => {
    const v = await createCore({ SaxonJS, loadAsset: name => {
        if (name.startsWith('en16931-260/')) throw new Error('absent');
        return read('../rules/' + name);
    } });
    t.after(() => v.dispose());
    const r = await v.validateInvoice(xml);
    assert.equal(r.summary.status, 'pass');
    assert.equal(layer(r, 'zugferd-2.6.0').status, 'unknown');
    assert.equal(r.assessment.history.reason, 'not-needed');
    const pdf = await v.validateInvoice(xml, { isPdf: true, sourceSha256: 'a'.repeat(64) });
    assert.equal(pdf.assessment.reason, 'rules-unavailable');
    assert.equal(pdf.summary.status, 'unknown');
    assert.equal(layer(pdf, 'pdfa').status, 'unknown');
    assert.equal(pdf.assessment.technical['2.5.2'].xml, 'pass');
    assert.equal(pdf.assessment.technical['2.6.0'].xml, 'unknown');
    assert.ok(Object.values(pdf.assessment.technical).every(v => v.status === 'unknown'));
});

test('Missing European rules, an unsupported profile and an invalid document are distinct', async t => {
    const v = await createCore({ SaxonJS, loadAsset: name => {
        if (name.startsWith('en16931-eu/')) throw new Error('absent');
        return read('../rules/' + name);
    } });
    t.after(() => v.dispose());
    const missing = await v.validateInvoice(xml);
    assert.equal(missing.xmlAssessment.status, 'pass');
    assert.equal(missing.assessment.reason, 'rules-unavailable');
    assert.equal(missing.assessment.status, 'unknown');
    const unsupported = await v.validateInvoice(xml.replace(PROFILE_ID, 'urn:other'));
    assert.equal(unsupported.assessment.reason, 'unsupported-profile');
    assert.equal(unsupported.summary.status, 'unknown');
    assert.equal(layer(unsupported, 'syntax').status, 'pass');
    const absent = await v.validateInvoice(xml.replace(PROFILE_ID, ''));
    assert.equal(absent.summary.status, 'fail');
    assert.equal(layer(absent, 'profile').status, 'fail');
    for (const data of ['<broken>', '<!DOCTYPE xml><xml/>']) {
        const invalid = await v.validateInvoice(data);
        assert.equal(invalid.assessment.reason, 'technical-error');
        assert.equal(invalid.summary.status, 'fail');
        assert.equal(invalid.xmlValidation.issues[0].rule, 'XML-PARSE');
        assert.equal(layer(invalid, 'syntax').status, 'fail');
        assert.equal(invalid.germanVat.status, 'not-assessed');
    }
});

test('Automatic comparison discovers only on joint failure and reports unavailable archives separately', async t => {
    const plans = [];
    let discoveries = 0;
    const v = await createCore({ SaxonJS, discoverHistory() { discoveries++; return ['2.1', '2.0.1']; },
        loadAsset: name => {
            if (name.startsWith('historical/')) { plans.push(name); throw new Error('absent'); }
            return read('../rules/' + name);
        }
    });
    t.after(() => v.dispose());
    for (const data of [xml, xml.replace('unitCode="C62"', 'unitCode=""'), await read('fixtures/invoice-xrechnung.xml')]) {
        assert.equal((await v.validateInvoice(data)).historicalXml, undefined);
    }
    assert.equal((await v.validateInvoice(hrk, { history: 'off' })).assessment.history.reason, 'disabled');
    assert.equal(discoveries, 0);
    assert.equal(plans.length, 0);
    const r = await v.validateInvoice(hrk);
    assert.equal(discoveries, 1);
    assert.equal(plans.length, 2);
    assert.equal(r.assessment.history.reason, 'rules-unavailable');
    assert.equal(r.assessment.history.unavailable.length, 10);
    assert.equal(r.xmlAssessment.reason, 'current-fail');
    assert.equal(r.assessment.reason, 'technical-error');
    assert.equal(layer(r, 'history').status, 'unknown');
    assert.deepEqual(Object.keys(r.historicalXml), ['2.0.1', '2.1']);
    assert.ok(Object.values(r.historicalXml).every(p => p.status === 'not-checked'));
    const selected = await v.validateInvoice(xml, { history: ['2.1', '2.1'] });
    assert.deepEqual(Object.keys(selected.historicalXml), ['2.1']);
    assert.equal(selected.summary.status, 'pass');
    assert.equal(discoveries, 1);
    const unavailable = await v.validateInvoice(hrk, { availableReleases: [] });
    assert.equal(unavailable.assessment.history.reason, 'rules-unavailable');
    assert.equal(unavailable.historicalXml, undefined);
    const all = await v.validateInvoice(xml, { history: 'all', availableReleases: ['2.1'] });
    assert.deepEqual(Object.keys(all.historicalXml), ['2.1']);
    assert.equal(all.assessment.history.mode, 'manual');
    assert.equal(discoveries, 1);
});

test('B2G and PDF/A failures remain independent of successful XML validation and VAT evidence', async () => {
    const r = await validator.validateInvoice(xml, { b2g: true });
    assert.equal(layer(r, 'reference').status, 'fail');
    assert.equal(r.en16931Assessment.status, 'pass');
    assert.equal(r.assessment.status, 'fail');
    const pdfReport = { sourceSha256: 'b'.repeat(64), xmlSha256: r.xmlSha256, status: 'invalid',
        pdfA: { status: 'invalid' }, checks: [{ id: 'pdf', status: 'fail', detail: 'PDF/A' }], issues: [] };
    const options = { pdfReport, sourceSha256: pdfReport.sourceSha256 };
    const pdf = await validator.validateInvoice(xml, options);
    assert.equal(layer(pdf, 'pdfa').status, 'fail');
    assert.equal(pdf.assessment.status, 'fail');
    assert.deepEqual(pdf.germanVat, r.germanVat);
    assert.equal(pdf.xmlAssessment.status, 'pass');
    await assert.rejects(validator.validateInvoice(xml, { ...options, sourceSha256: 'c'.repeat(64) }), /Prüfsumme/);
    await assert.rejects(validator.validateInvoice(hrk, options), /Prüfsumme/);
    await assert.rejects(validator.validateInvoice(xml, { pdfReport }), /Prüfsumme/);
    const otherChecks = ['embedding', 'metadata', 'pdf', 'reference', 'syntax'].map(id =>
        ({ id, status: 'pass', detail: 'Untrusted' }));
    const spoofed = await validator.validateInvoice(xml, { ...options, b2g: true, pdfReport: {
        ...pdfReport, status: 'valid', pdfA: { status: 'valid' }, checks: otherChecks,
    } });
    assert.equal(layer(spoofed, 'reference').status, 'fail');
    assert.notEqual(layer(spoofed, 'syntax').detail, 'Untrusted');
    assert.equal(spoofed.summary.status, 'fail');
});

test('Historical selection cannot inject release names, bypass the instance lock or outlive cancellation', async t => {
    for (const history of ['2.1', 'latest', ['2.3.1'], ['../xrechnung'], []]) {
        await assert.rejects(validator.validateInvoice(xml, { history }), /historisch/);
    }
    const controller = new AbortController();
    const v = await createCore({ SaxonJS, discoverHistory: () => {
        assert.throws(() => v.dispose(), /läuft/);
        assert.throws(() => v.clearHistoricalCache(), /läuft/);
        controller.abort();
        return ['2.1'];
    }, loadAsset: name => read('../rules/' + name) });
    t.after(() => v.dispose());
    await assert.rejects(v.validateInvoice(hrk, { signal: controller.signal }), { name: 'AbortError' });
    assert.equal((await v.validateInvoice(xml)).summary.status, 'pass');
});
