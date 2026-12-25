import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assessPdfAFile, sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaSignatureRulesCases, makePdfaSignatureExceptionCases, signatureRuleIds } from './pdfa-signature-rules-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const cases = makePdfaSignatureRulesCases(xml);
const exceptions = makePdfaSignatureExceptionCases(xml);
const rules = report => report.rules.filter(rule => signatureRuleIds.includes(rule.id));

async function check({ bytes, expect, name }, profile) {
    const hash = await sha256(bytes);
    const report = await validatePdfA(bytes, { profile });
    assert.equal(report.sourceSha256, hash);
    assert.equal(await sha256(bytes), hash);
    const findings = rules(report);
    const format = report.rules.find(rule => rule.id === 'PDF-SIGNATURE-HEX');
    assert.equal(format.specification, 'ISO 32000-1:2008');
    const encoding = {
        'literal': 'fail', 'missing-contents': 'fail', 'wrong-contents-type': 'fail',
        'indirect-contents': 'unknown', 'unresolved-contents': 'unknown', 'missing-range': 'not-applicable',
    };
    assert.equal(format.status, encoding[name.slice('signature-rules-'.length, -4)] ?? 'pass', name);
    if (format.status === 'fail') assert.equal(report.status, 'invalid');
    assert.deepEqual(findings.map(rule => rule.id), signatureRuleIds);
    for (const [index, rule] of findings.entries()) {
        assert.equal(rule.status, expect[rule.id], JSON.stringify(rule));
        assert.equal(rule.applicability, 'applicable');
        assert.equal(rule.clause, '6.4.3');
        assert.ok(rule.evidence);
        assert.ok(rule.location.endsWith(index ? '/Contents' : '/ByteRange'), rule.location);
        if (rule.status === 'fail') assert.equal(report.status, 'invalid');
    }
    return findings;
}

test('PDF/A signatures preserve separate range, certificate and signer findings', async t => {
    const all = [...cases, ...exceptions];
    assert.equal(new Set(all.map(c => c.name)).size, all.length);
    for (const c of all) {
        await t.test(c.name, async () => {
            const [coverage, cert, signers] = await check(c, c.profile);
            if (c.name === 'signature-rules-signed-control.pdf') {
                assert.match(coverage.evidence, new RegExp('offset ' + c.bytes.length + ','));
                assert.match(cert.evidence, /matching embedded X\.509/);
                assert.match(signers.evidence, /1 top-level SignerInfo/);
            }
            if (c.name === 'signature-rules-two-signers.pdf') assert.match(signers.evidence, /2 top-level/);
            if (c.name === 'signature-rules-wrong-serial.pdf') assert.match(cert.evidence, /does not match/);
        });
    }
});

test('Signature checks apply across PDF/A-3 profiles, including earlier revisions', async () => {
    for (const label of ['two-revisions', 'first-bad-range', 'second-bad-signer']) {
        const c = cases.find(item => item.name === 'signature-rules-' + label + '.pdf');
        for (const profile of ['3a', '3b']) await check(c, profile);
    }
});

test('A signature verdict requires unique evidence from the original document graph', () => {
    const { bytes } = cases[0];
    const checks = signatureRuleIds.map(id => ({ id, applicability: 'applicable', status: 'pass',
        location: '/AcroForm/Fields[0]/V', detail: 'Verified structure.' }));
    const parser = { recoveryMode: false, xrefSectionsComplete: true };
    const trusted = { version: 1, parser, trailer: { hasEncrypt: false }, document: { checks } };
    const read = inspection => rules(assessPdfAFile(bytes, { inspection })).map(r => r.status);
    assert.deepEqual(read(trusted), ['pass', 'pass', 'pass']);
    for (const inspection of [
        { ...trusted, document: undefined, fonts: { checks } },
        { ...trusted, document: { checks: checks.concat(checks) } },
        { ...trusted, document: { checks: checks.map(c => ({ ...c, applicability: 'unknown' })) } },
        { ...trusted, parser: { ...parser, xrefSectionsComplete: false } },
        { ...trusted, parser: { ...parser, recoveryMode: true } },
        { ...trusted, trailer: { hasEncrypt: true } },
    ]) assert.deepEqual(read(inspection), ['unknown', 'unknown', 'unknown']);
});
