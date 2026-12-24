// Optional original-archive test. Run with npm run test:ferd:historical.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { historicalArchives, profileFiles } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { createHarness } from './ferd-test-harness.mjs';

const release = '2.0.1';
const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));
const en = 'urn:cen.eu:en16931:2017';
const ids = {
    BASIC: en + '#compliant#urn:zugferd.de:2p0:basic',
    EN16931: en,
    EXTENDED: en + '#conformant#urn:zugferd.de:2p0:extended',
    MINIMUM: 'urn:zugferd.de:2p0:minimum',
    'BASIC-WL': 'urn:zugferd.de:2p0:basicwl',
};

function assertChecked(report, label, rules = []) {
    assert.equal(report.profile, label);
    assert.equal(report.profileId, ids[label]);
    assert.equal(report.xsd.status, 'valid');
    assert.deepEqual(report.schematron.stages.map(s => s.key), ['ferd']);
    const [stage] = report.schematron.stages;
    assert.ok(stage.fired > 0 && stage.lookups > 0);
    assert.deepEqual(report.issues.map(i => i.rule), rules);
    assert.ok(report.issues.every(i => i.severity === 'error' && i.layer === 'ferd'));
    assert.equal(report.status, rules.length ? 'invalid' : 'valid');
    assert.equal(stage.status, report.status);
    return stage;
}

test('2.0.1 · original October package and profile-specific counterexamples', async t => {
    const { file, base, hash } = historicalArchives[release];
    const files = await readPinnedZip(await readFile(join(directory, file)), hash, name =>
        name.startsWith(base + 'Beispiele/') && name.endsWith('.pdf')
        || name.startsWith(base + 'Schema/') && /\.(sch|xml)$/.test(name));
    const harness = await createHarness(t);
    const validate = input => harness.validateXml(input, { release });
    const samples = new Map(), totals = {};
    for (const [path, pdf] of files) {
        if (!path.startsWith(base + 'Beispiele/')) continue;
        const label = path.split('/').at(-2);
        const name = path.split('/').at(-1).replace(/^zugferd_2p0_|\.pdf$/g, '');
        await t.test(name, async () => {
            const { bytes } = await harness.extract(pdf);
            const xml = harness.decodeXml(bytes);
            samples.set(name, xml);
            const report = await validate(bytes);
            const { folder, ruleFile, codeFile } = profileFiles(release, label);
            assert.equal(report.release, release);
            assert.equal(report.sourceSha256, sha256(bytes));
            assert.equal(report.sourceArchiveSha256, hash);
            assert.equal(report.rulesetSha256, sha256(files.get(folder + ruleFile)));
            assert.equal(report.codeListSha256, sha256(files.get(folder + codeFile)));
            const count = totals[label] ??= { valid: 0, invalid: 0, fired: 0, lookups: 0 };
            count[report.status]++;
            if (label === 'MINIMUM') {
                assert.equal(report.profileId, ids.MINIMUM);
                assert.equal(report.status, 'invalid');
                assert.equal(report.xsd.status, 'invalid');
                assert.equal(report.schematron.status, 'not-checked');
                assert.equal(report.schematron.fired, 0);
                assert.match(report.issues[0].message, /ApplicableTradeTax/);
                return;
            }

            const reason = /^EN16931_(1_Teilrechnung|Rabatte|Rechnungskorrektur)$/.test(name);
            const packaging = name === 'EXTENDED_Rechnungskorrektur' ? 2 : name === 'EXTENDED_Warenrechnung' ? 6 : 0;
            const stage = assertChecked(report, label, reason ? ['FeRD-P1192-1'] : Array(packaging).fill('FeRD-P2720-1'));
            count.fired += stage.fired;
            count.lookups += stage.lookups;
            assert.equal(stage.successfulReports, Number(reason));
            assert.equal(stage.failedAssertions, packaging);
            if (reason) {
                // Erratum 3 excludes the free-text Reason. This is distinct
                // from the ChargeIndicator report in 2.1 and 2.1.1.
                assert.match(report.issues[0].location, /AppliedTradeAllowanceCharge\/ram:Reason\b/);
                const fixed = xml.replace(/(<ram:AppliedTradeAllowanceCharge>[\s\S]*?)<ram:Reason>[^<]+<\/ram:Reason>/, '$1');
                assert.notEqual(fixed, xml);
                assertChecked(await validate(fixed), label);
            }
            if (packaging) {
                assert.ok(report.issues.every(i => i.codeList === '9' && i.location.includes('ram:PackageQuantity')));
                const fixed = xml.replaceAll('<ram:PackageQuantity unitCode="', '<ram:PackageQuantity unitCode="X');
                assert.notEqual(fixed, xml);
                assertChecked(await validate(fixed), label);
            }
        });
    }
    // Reference totals from independent original XSD and ISO Schematron
    // evaluation. The XSD gate stops the MINIMUM example before Schematron.
    assert.deepEqual(totals, {
        BASIC: { valid: 3, invalid: 0, fired: 197, lookups: 35 },
        EN16931: { valid: 17, invalid: 3, fired: 1827, lookups: 353 },
        EXTENDED: { valid: 3, invalid: 2, fired: 713, lookups: 152 },
        MINIMUM: { valid: 0, invalid: 1, fired: 0, lookups: 0 },
    });

    const invoice = samples.get('EN16931_Einfach');
    for (const unit of ['43', 'X43', 'INVALID']) await t.test('unit ' + unit, async () => {
        const input = invoice.replace('unitCode="C62"', 'unitCode="' + unit + '"');
        assert.notEqual(input, invoice);
        const report = await validate(input);
        assertChecked(report, 'EN16931', unit === 'X43' ? [] : ['FeRD-P1251-1']);
        if (unit !== 'X43') assert.equal(report.issues[0].codeList, '7');
    });

    await t.test('MINIMUM and BASIC-WL share the original schema and rules but keep distinct BT-24', async () => {
        const tax = invoice.match(/<ram:ApplicableTradeTax>[\s\S]*?<\/ram:ApplicableTradeTax>/g).at(-1);
        const due = '<ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime>'
            + '<udt:DateTimeString format="102">20180704</udt:DateTimeString>'
            + '</ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>';
        const totalsTag = '<ram:SpecifiedTradeSettlementHeaderMonetarySummation>';
        const withTax = samples.get('MINIMUM').replace(totalsTag, tax + totalsTag);
        assertChecked(await validate(withTax), 'MINIMUM', ['FeRD-P56-23']);
        const complete = withTax.replace(totalsTag, due + totalsTag);
        const minimum = await validate(complete);
        const basicWL = await validate(complete.replace(ids.MINIMUM, ids['BASIC-WL']));
        assertChecked(minimum, 'MINIMUM');
        assertChecked(basicWL, 'BASIC-WL');
        assert.equal(minimum.schemaSha256, basicWL.schemaSha256);
        assert.equal(minimum.rulesetSha256, basicWL.rulesetSha256);
    });

    await t.test('preserve the original XPath 1.0 totals check, including its rounding edge case', async () => {
        const fixture = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
        for (const [discount, net, gross, fails] of [
            ['7.04', '194.44', '231.38', false],
            // Decimal arithmetic is correct, but 201.48 - 7.05 does not equal 194.43 in XPath 1.0.
            ['7.05', '194.43', '231.37', true],
            ['7.05', '194.42', '231.36', true],
        ]) {
            const allowance = '<ram:SpecifiedTradeAllowanceCharge>'
                + '<ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>'
                + '<ram:ActualAmount>' + discount + '</ram:ActualAmount><ram:Reason>Rabatt</ram:Reason>'
                + '<ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode>'
                + '<ram:RateApplicablePercent>19</ram:RateApplicablePercent></ram:CategoryTradeTax>'
                + '</ram:SpecifiedTradeAllowanceCharge>';
            const input = fixture.replaceAll('>119.00<', '>' + gross + '<').replaceAll('>19.00<', '>36.94<')
                .replace('<ram:BasisAmount>100.00', '<ram:BasisAmount>' + net)
                .replace('<ram:TaxBasisTotalAmount>100.00', '<ram:AllowanceTotalAmount>' + discount
                    + '</ram:AllowanceTotalAmount><ram:TaxBasisTotalAmount>' + net)
                .replaceAll('>100.00<', '>201.48<')
                .replace('<ram:SpecifiedTradePaymentTerms>', allowance + '$&');
            const report = await validate(input);
            assertChecked(report, 'EN16931', fails ? ['FeRD-P36-7'] : []);
            if (net === '194.43') assert.match(report.issues[0].note, /exakter Dezimalrechnung/);
            else assert.equal(report.issues[0]?.note, undefined);
        }
    });

    await t.test('only exact historical identifiers select the German package', async () => {
        const basic = samples.get('BASIC_Einfach');
        const extended = samples.get('EXTENDED_Kostenrechnung');
        for (const input of [
            basic.replace(en, 'urn:cen.eu:EN16931:2017'),
            basic.replace('urn:zugferd.de:2p0:', 'urn:factur-x.eu:1p0:'),
            extended.replace('urn:zugferd.de:2p0:', 'urn:factur-x.eu:1p0:'),
            invoice.replace(en, en + '#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0'),
        ]) {
            const report = await validate(input);
            assert.equal(report.status, 'unsupported');
            assert.equal(report.issues[0].rule, 'PROFILE-UNSUPPORTED');
            assert.equal(report.schematron.fired, 0);
        }
    });
});
