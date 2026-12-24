import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createValidator } from '../src/xml-validator/node.mjs';
import { cenAmountCases } from './cen-amount-cases.mjs';
import { cenCodeCases } from './cen-code-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const withUnit = code => xml.replace('unitCode="C62"', `unitCode="${code}"`);
const withGlobalId = (tag, scheme) => xml.replace(`<ram:${tag}>`,
    `<ram:${tag}><ram:GlobalID schemeID="${scheme}">12345678</ram:GlobalID>`);

const pass = { status: 'valid' };
const xsdError = { status: 'invalid', xsd: 'invalid' };
const error = rule => ({ status: 'invalid', rule, severity: 'error' });
const warning = rule => ({ status: 'valid', rule, severity: 'warning' });

// Expected outcomes from running the original FeRD XSD and XSLT for each release.
// The same EN 16931 identifier occurs in both, even when only one release accepts the XML.
const differences = [
    ...['INVALID', 'C622'].map(code => ({
        name: `overlong unit ${code}`, input: withUnit(code),
        old: error('FX-SCH-A-000613'), current: xsdError
    })),
    {
        name: 'missing delivery block',
        input: xml.replace(/<ram:ApplicableHeaderTradeDelivery>.*?<\/ram:ApplicableHeaderTradeDelivery>/s, ''),
        old: xsdError, current: pass
    },
    ...['0249', '0251'].map(scheme => ({
        name: `product scheme ${scheme}`, input: withGlobalId('SpecifiedTradeProduct', scheme),
        old: error('FX-SCH-A-000626'), current: pass
    })),
    {
        name: 'electronic address scheme 9960',
        input: xml.replace('</ram:BuyerTradeParty>', '<ram:URIUniversalCommunication>' +
            '<ram:URIID schemeID="9960">12345678</ram:URIID></ram:URIUniversalCommunication></ram:BuyerTradeParty>'),
        old: error('FX-SCH-A-000571'), current: pass
    },
    ...['0241', '0251'].map(scheme => ({
        name: `buyer scheme ${scheme}`, input: withGlobalId('BuyerTradeParty', scheme),
        old: error('FX-SCH-A-000567'), current: pass
    })),
    { name: 'empty unit', input: withUnit(''), old: pass, current: xsdError },
    {
        name: 'extra schemeID on invoice number',
        input: xml.replace('<ram:ID>TEST-2026-001', '<ram:ID schemeID="ZZ">TEST-2026-001'),
        old: error('SCHEMATRON'), current: warning('FX-SCH-R-001520')
    },
    {
        name: 'an XPath predicate in an unnumbered report is not a rule identifier',
        input: xml.replace('</ram:ApplicableHeaderTradeAgreement>',
            '<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>REF</ram:IssuerAssignedID>'
            + '<ram:TypeCode>123</ram:TypeCode></ram:AdditionalReferencedDocument>$&'),
        old: error('SCHEMATRON'), current: warning('FX-SCH-R-001765')
    },
    {
        name: 'positive amount due without due date or payment terms',
        input: xml.replace(/<ram:SpecifiedTradePaymentTerms>.*?<\/ram:SpecifiedTradePaymentTerms>/s, ''),
        old: pass, current: warning('BR-CO-25')
    }
];

function assertOutcome(report, release, expected) {
    assert.equal(report.release, release);
    assert.equal(report.profile, 'EN16931');
    assert.equal(report.status, expected.status, JSON.stringify(report.issues));
    assert.equal(report.xsd.status, expected.xsd ?? 'valid');
    if (expected.xsd === 'invalid') {
        assert.equal(report.schematron.status, 'not-checked');
        assert.equal(report.schematron.fired, 0);
        assert.ok(report.issues.some(i => i.stage === 'xsd' && i.severity === 'error'));
    } else {
        assert.equal(report.schematron.status, expected.status);
        assert.ok(report.schematron.fired > 0);
        assert.deepEqual(report.issues.map(i => [i.stage, i.rule, i.severity]),
            expected.rule ? [['schematron', expected.rule, expected.severity]] : []);
    }
}

test('EN 16931 exposes both FeRD outcomes including changes in stage and severity', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    for (const { name, input, old, current } of differences) await t.test(name, async () => {
        assert.notEqual(input, xml);
        const hash = createHash('sha256').update(input).digest('hex');
        const result = await validator.validateXml(input, { release: 'both' });
        assert.equal(result.status, old.status === current.status ? old.status : 'different');
        assert.equal(result.sourceSha256, hash);
        const previous = result.versions['2.5.2'];
        const latest = result.versions['2.6.0'];
        assertOutcome(previous, '2.5.2', old);
        assertOutcome(latest, '2.6.0', current);
        assert.equal(previous.sourceSha256, hash);
        assert.equal(latest.sourceSha256, hash);
        assert.notEqual(previous.schemaSha256, latest.schemaSha256);
        assert.notEqual(previous.rulesetSha256, latest.rulesetSha256);
        assert.notEqual(previous.codeListSha256, latest.codeListSha256);
        assert.equal(previous.sourceArchiveSha256, 'c813c17500f305c8c3bf156eed03d66d19fdf207fc580f7ca086b7ed102dfb43');
        assert.equal(latest.sourceArchiveSha256, '9d0ef87845a3cf5b710bfb0cbb10406e7412d417e95c05bad3d15cbaf3b8fd9e');
        for (const report of [previous, latest]) {
            assert.deepEqual(result.issues.filter(i => i.release === report.release),
                report.issues.map(i => ({ ...i, release: report.release })));
        }
        assert.equal(result.issues.length, previous.issues.length + latest.issues.length);
    });
});

// Keep the targeted cases in the ordinary offline suite too. The full
// reference run checks these expectations with the unchanged EU stylesheet.
test('Current EN16931 profiles reproduce the European amount and code list controls', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const profileIds = {
        'BR-CL-03': 'FX-SCH-A-000606', 'BR-CL-04': 'FX-SCH-A-000595',
        'BR-CL-13': 'FX-SCH-A-000297', 'BR-CL-14': 'FX-SCH-A-000580', 'BR-CL-23': 'FX-SCH-A-000613',
    };
    for (const { id, xml: input, fatal } of [...cenAmountCases(xml), ...cenCodeCases(xml)]) await t.test(id, async () => {
        assert.notEqual(input, xml);
        const result = await validator.validateXml(input, { release: 'both' });
        const expected = fatal.map(rule => profileIds[rule] ?? rule).sort();
        for (const release of ['2.5.2', '2.6.0']) {
            const report = result.versions[release];
            assert.equal(report.status, expected.length ? 'invalid' : 'valid');
            assert.equal(report.xsd.status, 'valid');
            assert.equal(report.schematron.status, report.status);
            assert.ok(report.schematron.fired > 0);
            assert.deepEqual(report.issues.filter(i => i.severity === 'error').map(i => i.rule).sort(), expected);
        }
    });
});

test('single-release checks keep schemas and code lists isolated across switches', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const product = withGlobalId('SpecifiedTradeProduct', '0249');
    for (const release of ['2.6.0', '2.5.2', '2.6.0']) {
        const latest = release === '2.6.0';
        const single = await validator.validateXml(product, { release });
        assert.equal(single.versions, undefined);
        assertOutcome(single, release, latest ? pass : error('FX-SCH-A-000626'));
        assertOutcome(await validator.validateXml(withUnit(''), { release }), release, latest ? xsdError : pass);
        assertOutcome(await validator.validateXml(withGlobalId('SpecifiedTradeProduct', '9999'), { release }),
            release, error('FX-SCH-A-000626'));
    }
    assertOutcome(await validator.validateXml(product, { release: '2.6' }), '2.6.0', pass);
    assertOutcome(await validator.validateXml(product), '2.5.2', error('FX-SCH-A-000626'));
});
