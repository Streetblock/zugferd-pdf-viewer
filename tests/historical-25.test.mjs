// Targeted controls for the two June 2026 releases. Do not silently use the
// identical XSLT files from the archives instead of the two .sch sources.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import SaxonJS from 'saxon-js';
import { createValidator } from '../src/xml-validator/core.mjs';
import { historicalArchives, planAsset } from '../src/xml-validator/historical-profiles.mjs';
import { createHarness } from './ferd-test-harness.mjs';
import { groupedInvoice } from './historical-vectors.mjs';

const invoice = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const extended = await readFile(new URL('fixtures/invoice-extended.xml', import.meta.url), 'utf8');
const releases = ['2.5', '2.5.1'];
const original = [['BR-FXEXT-S08b', 'error'], ['BR-FXEXT-S-08ini', 'warning'], ['BR-FXEXT-S-08rev', 'warning']];
const grouped = groupedInvoice(extended);

test('2.5.1 · count the DETAIL once, exclude GROUP and INFORMATION, still verify the subtotal', async t => {
    const { validateXml } = await createHarness(t);
    const information = grouped.replace('>GROUP<', '>INFORMATION<');
    const wrong = grouped.replace('<ram:LineTotalAmount>100.00', '<ram:LineTotalAmount>100.01');
    const hashes = [];
    for (const release of releases) {
        const expected = release === '2.5' ? original : [];
        const normal = await validateXml(extended, { release });
        assert.equal(normal.status, 'valid');
        assert.equal(normal.sourceArchiveSha256, historicalArchives[release].hash);
        hashes.push(normal);
        for (const xml of [grouped, information, wrong]) {
            assert.notEqual(xml, extended);
            const part = await validateXml(xml, { release });
            const findings = xml === wrong ? [...expected, ['BR-FXEXT-08', 'error'], ['BR-FXEXT-08', 'error']] : expected;
            assert.equal(part.xsd.status, 'valid');
            assert.equal(part.status, findings.length ? 'invalid' : 'valid');
            assert.deepEqual(part.issues.map(i => [i.rule, i.severity]), findings);
            assert.ok(part.issues.every(i => i.location && i.test));
        }
    }
    assert.equal(hashes[0].schemaSha256, hashes[1].schemaSha256);
    assert.equal(hashes[0].codeListSha256, hashes[1].codeListSha256);
    assert.notEqual(hashes[0].rulesetSha256, hashes[1].rulesetSha256);
});

test('2.5 and 2.5.1 · inclusive one-cent tolerance, original flags and SVRL tests', async t => {
    const { validateXml } = await createHarness(t);
    // EXTENDED p. 220. Adjust both the line and BT-106, leaving BT-109 unchanged.
    for (const release of releases) {
        for (const amount of ['100.01', '100.02']) {
            const xml = extended.replaceAll('LineTotalAmount>100.00', 'LineTotalAmount>' + amount);
            const report = await validateXml(xml, { release });
            const allowed = amount === '100.01';
            assert.equal(report.status, allowed ? 'valid' : 'invalid');
            assert.deepEqual(report.issues.map(i => [i.rule, i.severity]), allowed ? [] : [...original, ['BR-FXEXT-CO-13', 'error']]);
            if (!allowed) {
                assert.match(report.issues.at(-1).test, /xs:decimal\(100\)/);
                assert.equal(report.issues[1].originalFlag, 'warning');
            }
        }
        const warning = await validateXml(invoice.replace('<ram:CityName>Berlin', '<ram:LineTwo>  </ram:LineTwo>$&'), { release });
        assert.equal(warning.status, 'valid');
        assert.deepEqual(warning.issues.map(i => [i.rule, i.severity]), [['PEPPOL-EN16931-R008', 'warning']]);
    }
});

test('2.5 and 2.5.1 · historical code lists and rule boundaries', async t => {
    const { validateXml } = await createHarness(t);
    const versions = ['2.4', ...releases, '2.5.2'];
    const payments = (a, b) => invoice.replace('</ram:InvoiceCurrencyCode>', '$&' + [a, b].map(code =>
        '<ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>' + code
        + '</ram:TypeCode></ram:SpecifiedTradeSettlementPaymentMeans>').join(''));
    const included = extended.replace('</ram:SpecifiedTradeProduct>', '<ram:IncludedReferencedProduct>'
        + '<ram:GlobalID schemeID="0245">X</ram:GlobalID><ram:Name>Test</ram:Name></ram:IncludedReferencedProduct>$&');
    for (const [name, xml, valid] of [
        ['XCG', invoice.replaceAll('EUR', 'XCG'), [false, true, true, true]],
        ['BGN', invoice.replaceAll('EUR', 'BGN'), [true, false, false, false]],
        ['0245 for an included product', included, [false, false, false, true]],
        ['two identical payment types', payments(10, 10), [true, true, true, true]],
        ['different payment types', payments(10, 20), [true, true, true, false]],
    ]) await t.test(name, async () => {
        for (const [index, release] of versions.entries()) {
            const report = await validateXml(xml, { release });
            assert.equal(report.xsd.status, 'valid');
            assert.equal(report.status, valid[index] ? 'valid' : 'invalid', release);
            if (releases.includes(release) && !valid[index]) {
                assert.equal(report.issues.length, xml === included ? 1 : 2);
                for (const issue of report.issues) {
                    assert.match(issue.rule, /^FeRD-P\d+-R\d+-\d+$/);
                    assert.match(issue.test, /document\('Factur-X_1\.09_.*_codedb\.xml'\)/);
                }
            }
            if (name === 'different payment types' && release === '2.5.2') {
                assert.ok(report.issues.some(i => i.rule === 'CII-SR-467'));
            }
        }
    });
});

test('2.5.1 · reject substituted 2.5 EXTENDED rules or modified code lists and recover on retry', async t => {
    const read = release => readFile(new URL('../rules/' + planAsset(release, 'EXTENDED'), import.meta.url), 'utf8');
    const corrected = await read('2.5.1');
    const altered = JSON.parse(corrected);
    altered.codeList += ' ';
    let data;
    const validator = await createValidator({ SaxonJS, loadAsset: async name => {
        assert.equal(name, planAsset('2.5.1', 'EXTENDED'));
        return data;
    } });
    t.after(() => validator.dispose());
    for (data of [await read('2.5'), JSON.stringify(altered)]) {
        const report = await validator.validateXml(grouped, { release: '2.5.1' });
        assert.equal(report.status, 'not-checked');
        assert.equal(report.issues[0].rule, 'ENGINE-ERROR');
        assert.match(report.issues[0].message, /beschädigt/);
    }
    data = corrected;
    assert.equal((await validator.validateXml(grouped, { release: '2.5.1' })).status, 'valid');
});
