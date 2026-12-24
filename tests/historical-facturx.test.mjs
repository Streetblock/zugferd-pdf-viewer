// Optional local archive tests. npm run test:ferd:historical builds the pinned plans.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import SaxonJS from 'saxon-js';
import { createValidator } from '../src/xml-validator/core.mjs';
import { historicalArchives, historicalProfiles, planAsset, profileFiles } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { createHarness } from './ferd-test-harness.mjs';
import { historicalVectors, withZeroTotals } from './historical-vectors.mjs';

// Sample counts and fired rules per delivery form from the unmodified XSLTs (Saxon-HE 12.9).
const samples = {
    '2.3': { MINIMUM: [2, 50], 'BASIC-WL': [1, 42], BASIC: [3, 227], EN16931: [7, 689],
        EXTENDED: [6, 955], XRECHNUNG: [4, 0] },
    '2.3.2': { MINIMUM: [2, 50], 'BASIC-WL': [1, 42], BASIC: [3, 227], EN16931: [22, 2200],
        EXTENDED: [6, 961], XRECHNUNG: [4, 0] },
    '2.3.3': { MINIMUM: [2, 54], 'BASIC-WL': [2, 94], BASIC: [3, 256], EN16931: [22, 2639],
        EXTENDED: [6, 1133], XRECHNUNG: [4, 0] },
    '2.4': { MINIMUM: [2, 54], 'BASIC-WL': [2, 94], BASIC: [3, 267], EN16931: [25, 3051],
        EXTENDED: [19, 4300], XRECHNUNG: [4, 0] },
};
const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));
const fixture = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const extended = fixture.replace(historicalProfiles.EN16931[0], historicalProfiles.EXTENDED[0]);

function assertResult(release, report, profile, rules = []) {
    const warning = id => id === 345 || (release === '2.4' && id === 372);
    const status = rules.some(id => !warning(id)) ? 'invalid' : 'valid';
    assert.equal(report.release, release);
    assert.equal(report.profile, profile);
    assert.equal(report.xsd.status, 'valid');
    assert.deepEqual(report.issues.map(i => [i.layer, i.rule, i.severity]), rules.map(id =>
        ['ferd', typeof id === 'string' ? id : 'FX-SCH-A-' + String(id).padStart(6, '0'), warning(id) ? 'warning' : 'error']));
    assert.equal(report.status, status);
    assert.equal(report.schematron.status, status);
    assert.deepEqual(report.schematron.stages.map(s => [s.key, s.status]), [['ferd', status]]);
    assert.ok(report.schematron.fired > 0);
}

for (const release of Object.keys(samples)) test(release + ' · independent embedded and detached XML against the original profile XSLTs', async t => {
    const { file, hash, base } = historicalArchives[release];
    const examples = base + 'Beispiele/';
    // The 2.4 package also includes validation reports and standalone attachments.
    const genericNames = release === '2.3' || release === '2.3.2';
    const invoice = release === '2.4' ? /(?:_fx\.pdf|\.xml)$/ : /\.(pdf|xml)$/;
    const files = await readPinnedZip(await readFile(join(directory, file)), hash, name =>
        (name.startsWith(examples) && !name.includes('/attachments/') && invoice.test(name)) ||
        (name.startsWith(base + 'Schema/') && /\.(xslt|xml)$/.test(name)));
    const harness = await createHarness(t);
    const pairs = new Map(), originals = new Map();
    const counts = { pdf: {}, xml: {} };
    for (const [path, data] of files) {
        if (!path.startsWith(examples)) continue;
        await t.test(path, async () => {
            const type = path.split('.').at(-1);
            const bytes = type === 'pdf' ? (await harness.extract(data)).bytes : data;
            const report = await harness.validateXml(bytes, { release });
            const [, profile, name] = path.slice(base.length).split('/');
            const label = profile.slice(3).replace(' ', '-');
            // 2.3 and 2.3.2 pair factur-x.xml or xrechnung.xml by directory. Later editions can have several pairs per directory.
            const stem = genericNames ? path.slice(0, path.lastIndexOf('/')) : path.replace(/(?:_fx)?\.pdf$|\.xml$/, '');
            if (!pairs.has(stem)) pairs.set(stem, {});
            const pair = pairs.get(stem);
            assert.ok(!pair[type]);
            pair[type] = sha256(bytes);
            assert.equal(report.sourceSha256, pair[type]);
            const total = counts[type][label] ??= [0, 0];
            total[0]++;
            total[1] += report.schematron.fired;
            if (label === 'XRECHNUNG') {
                assert.match(report.profileId, !genericNames && name.endsWith('Betriebskostenabrechnung') ? /:xrechnung_2\.1$/ : /:xrechnung_3\.0$/);
                assert.equal(report.status, 'unsupported');
                assert.equal(report.issues[0].rule, 'PROFILE-UNSUPPORTED');
                assert.equal(report.xsd.status, 'not-checked');
                return;
            }
            const coffee = release === '2.4' && name === 'Subinvoiceline Kaffee Bundle Set Bsp 4';
            const transit = release === '2.4' && name === 'EN16931_OEPNV';
            const missingTotals = release === '2.3' && ['EXTENDED_InnergemeinschLieferungMehrereBestellungen',
                'EXTENDED_Projektabschlussrechnung'].includes(name);
            const errors = missingTotals ? [304, 305] : coffee ? [250, 250] : transit ? [372, 372, 372] : [];
            assertResult(release, report, label, errors);
            if (missingTotals) {
                assert.match(report.issues[0].message, /BR-FXEXT-CO-11/);
                assert.match(report.issues[1].message, /BR-FXEXT-CO-12/);
                assert.match(report.issues[0].note, /BT-107/);
                assert.match(report.issues[1].note, /BT-108/);
            }
            if (coffee || transit) {
                for (const issue of report.issues) assert.match(issue.message, coffee ? /BR-S-05/ : /PEPPOL-EN16931-R008/);
                assert.equal(new Set(report.issues.map(i => i.location)).size, report.issues.length);
            }
            assert.equal(report.profileId, historicalProfiles[label][0]);
            assert.equal(report.sourceArchiveSha256, hash);
            const { folder, ruleFile, codeFile } = profileFiles(release, label);
            assert.equal(report.rulesetSha256, sha256(files.get(folder + ruleFile)));
            assert.equal(report.codeListSha256, sha256(files.get(folder + codeFile)));
            if (!originals.has(label)) originals.set(label, harness.decodeXml(bytes));
            if (name === 'EN16931_ElektronischeAdresse') originals.set('endpoint', harness.decodeXml(bytes));
            if (['BASIC', 'EN16931', 'EXTENDED'].includes(label)) {
                const current = await harness.validateXml(bytes, { release: 'both' });
                assert.equal(current.sourceSha256, report.sourceSha256);
                for (const version of ['2.5.2', '2.6.0']) {
                    const result = current.versions[version];
                    assert.equal(result.status, coffee ? 'invalid' : 'valid');
                    if (coffee) assert.deepEqual(result.issues.filter(i => i.severity === 'error').map(i => i.rule),
                        ['BR-S-05', 'BR-S-05']);
                }
            }
        });
    }
    const expected = samples[release];
    assert.deepEqual(counts, { pdf: expected, xml: expected });
    assert.equal(pairs.size, Object.values(expected).reduce((sum, [n]) => sum + n, 0));
    for (const [stem, pair] of pairs) {
        assert.ok(pair.pdf && pair.xml, stem);
        const different = release === '2.4' || release === '2.3.3' &&
            ['EXTENDED_Projektabschlussrechnung', 'XRECHNUNG_Einfach'].includes(stem.split('/')[2]);
        assert.equal(pair.pdf !== pair.xml, different, stem);
    }
    for (const [label, ids] of Object.entries(historicalProfiles)) {
        if (ids.length === 1) continue;
        await t.test(label + ' · deprecated 2p0 identifier follows the original code list', async () => {
            const part = await harness.validateXml(originals.get(label).replace(ids[0], ids[1]), { release });
            assert.equal(part.profileId, ids[1]);
            if (release === '2.3') {
                assert.equal(part.status, 'unsupported');
                assert.equal(part.schematron.fired, 0);
            } else assertResult(release, part, label);
        });
    }
    if (release === '2.3') return; // No ElektronischeAdresse sample in the first edition.
    await t.test('both invalid endpoint identifiers are reported', async () => {
        const input = originals.get('endpoint').replace(/<ram:URIID schemeID="[^"]+">/g, '<ram:URIID schemeID="9958">');
        const part = await harness.validateXml(input, { release });
        assertResult(release, part, 'EN16931', [31, 31]);
        assert.notEqual(part.issues[0].location, part.issues[1].location);
    });
});

for (const release of Object.keys(samples)) test(release + ' · code lists are bound to their own release', async t => {
    const harness = await createHarness(t);
    for (const [currency, expected] of [
        ['SLE', ['invalid', 'valid', 'valid']], ['HRK', ['valid', release === '2.3' ? 'valid' : 'invalid', 'invalid']],
        ['BGN', ['valid', 'valid', 'invalid']], ['XCG', ['invalid', 'invalid', 'valid']],
    ]) await t.test(currency, async () => {
        const input = fixture.replaceAll('EUR', currency);
        const statuses = [];
        for (const version of ['2.2', release, '2.5.2']) {
            const report = await harness.validateXml(input, { release: version });
            statuses.push(report.status);
            if (version === release) {
                // In 2.3 only EXTENDED supplies technical assertion IDs.
                const ids = release === '2.3' ? ['SCHEMATRON', 'SCHEMATRON'] : [40, 45];
                assertResult(release, report, 'EN16931', expected[1] === 'valid' ? [] : ids);
                if (release === '2.3' && expected[1] === 'invalid') {
                    assert.match(report.issues[0].message, /InvoiceCurrencyCode/);
                    assert.match(report.issues[1].message, /currencyID/);
                }
            }
        }
        assert.deepEqual(statuses, expected);
    });
    const vector = historicalVectors.find(v => v.profile === 'EN16931' && v.name.startsWith('listed classification'));
    const classified = vector.edit(fixture).replace('listID="TST"', 'listID="EMD"');
    assert.equal((await harness.validateXml(classified, { release: '2.2' })).status, 'invalid');
    assertResult(release, await harness.validateXml(classified, { release }), 'EN16931');
    const invalid = fixture.replace('unitCode="C62"', 'unitCode="INVALID"');
    const part = await harness.validateXml(invalid, { release });
    assertResult(release, part, 'EN16931', release === '2.3' ? ['SCHEMATRON'] : [275]);
    assert.match(part.issues[0].message, /unitCode/);
});

test('2.3 to 2.3.2 · absent totals, BT-131 decimals and the transport mode', async t => {
    const harness = await createHarness(t);
    const zero = withZeroTotals(extended);
    const mode = zero.replace('<ram:ApplicableHeaderTradeDelivery>',
        '<ram:ApplicableHeaderTradeDelivery><ram:RelatedSupplyChainConsignment><ram:SpecifiedLogisticsTransportMovement>'
        + '<ram:ModeCode>99</ram:ModeCode></ram:SpecifiedLogisticsTransportMovement></ram:RelatedSupplyChainConsignment>');
    for (const release of ['2.3', '2.3.2']) {
        const first = release === '2.3';
        const validate = input => harness.validateXml(input, { release });
        assertResult(release, await validate(extended), 'EXTENDED', first ? [304, 305] : []);
        assertResult(release, await validate(zero), 'EXTENDED');
        const charge = '<ram:SpecifiedTradeAllowanceCharge>'
            + '<ram:ChargeIndicator><udt:Indicator>true</udt:Indicator></ram:ChargeIndicator>'
            + '<ram:ActualAmount>2.00</ram:ActualAmount><ram:Reason>Versand</ram:Reason>'
            + '<ram:CategoryTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode>'
            + '<ram:RateApplicablePercent>19</ram:RateApplicablePercent></ram:CategoryTradeTax>'
            + '</ram:SpecifiedTradeAllowanceCharge>';
        const missingCharge = await validate(extended.replace('<ram:SpecifiedTradePaymentTerms>', charge + '<ram:SpecifiedTradePaymentTerms>'));
        assert.equal(missingCharge.xsd.status, 'valid');
        const missingIssue = missingCharge.issues.find(i => i.rule === 'FX-SCH-A-000305');
        assert.equal(missingIssue.severity, 'error');
        assert.equal(missingIssue.note, undefined);
        const wrongCharge = await validate(zero.replace('<ram:ChargeTotalAmount>0.00', '<ram:ChargeTotalAmount>2.00'));
        const chargeIssue = wrongCharge.issues.find(i => i.rule === 'FX-SCH-A-000305');
        assert.equal(chargeIssue.severity, 'error');
        assert.equal(chargeIssue.note, undefined);
        assertResult(release, await validate(mode), 'EXTENDED', first ? [] : [346]);
        for (const profile of ['BASIC', 'EN16931', 'EXTENDED']) {
            const input = zero.replace(historicalProfiles.EXTENDED[0], historicalProfiles[profile][0])
                .replace('<ram:LineTotalAmount>100.00<', '<ram:LineTotalAmount>100.000<');
            const part = await validate(input);
            assertResult(release, part, profile, first ? [] : [211]);
            if (!first) assert.match(part.issues[0].message, /BR-DEC-23/);
        }
    }
});

test('2.3.x · neighbouring currency lists remain distinct even in the same validator', async t => {
    const harness = await createHarness(t);
    for (const release of ['2.3.3', '2.3', '2.3.2', '2.3.3']) {
        for (const [currency, allowed] of [['ZWG', release !== '2.3'], ['CUC', release !== '2.3.3']]) {
            const report = await harness.validateXml(fixture.replaceAll('EUR', currency), { release });
            const rules = release === '2.3' ? ['SCHEMATRON', 'SCHEMATRON'] : [40, 45];
            assertResult(release, report, 'EN16931', allowed ? [] : rules);
            assert.equal(report.sourceArchiveSha256, historicalArchives[release].hash);
        }
    }
});

for (const release of Object.keys(samples)) test(release + ' · EXTENDED decimal tolerances and the article attribute warning', async t => {
    const harness = await createHarness(t);
    // Explicit zero totals isolate rounding from the empty-sequence bug in 2.3.
    const validate = input => harness.validateXml(release === '2.3' ? withZeroTotals(input) : input, { release });
    // The same business rules carry different numeric IDs from 2.4.
    const [s08, s09, co10, co13, co15] = release !== '2.4' ? [299, 300, 303, 306, 307] : [356, 357, 365, 366, 374];
    const attribute = (xml, code) => xml.replace('</ram:SpecifiedTradeProduct>',
        '<ram:ApplicableProductCharacteristic><ram:TypeCode>' + code + '</ram:TypeCode>'
        + '<ram:Description>Farbe</ram:Description><ram:Value>Rot</ram:Value></ram:ApplicableProductCharacteristic>$&');
    for (const code of ['COLOR_TEXT', 'MATERIAL', 'ZZZ', 'FREEFORM', 'INVALID', 'X', 'COLOR_CUSTOM']) {
        const part = await validate(attribute(extended, code));
        if (release === '2.3') {
            assertResult(release, part, 'EXTENDED', code === 'ZZZ' ? [] : [23]);
            continue;
        }
        const allowed = ['COLOR_TEXT', 'MATERIAL', 'ZZZ'].includes(code);
        assertResult(release, part, 'EXTENDED', allowed ? [] : [345]);
        if (!allowed) {
            assert.equal(part.issues[0].originalFlag, 'warning');
            assert.match(part.issues[0].message, /BR-FXEXT-04/);
        }
    }
    const original = await validate(extended);
    assertResult(release, original, 'EXTENDED');
    assert.ok(original.compilerInputAdaptations.some(note => note.includes('BR-FXEXT-CO-10')));
    for (const delta of [-2, -1, 1, 2]) {
        const amount = cents => ((cents + delta) / 100).toFixed(2);
        const change = tag => extended.replace('<ram:' + tag + '>100.00', '<ram:' + tag + '>' + amount(10000));
        const gross = xml => xml.replaceAll('>119.00<', '>' + amount(11900) + '<');
        const line = change('LineTotalAmount');
        const tax = extended.replace('>19.00<', '>' + amount(1900) + '<');
        // EXTENDED pp. 201 (2.3/2.3.2), 208 (2.3.3) and 219 (2.4) include equality. Saxon-HE's double-to-decimal
        // conversion disagrees only for BT-131 at +/-1 cent, also with the warning.
        for (const [field, input, one, two] of [
            ['BT-106', extended.replace('Summation><ram:LineTotalAmount>100.00</ram:LineTotalAmount><ram:TaxBasisTotalAmount>',
                'Summation><ram:LineTotalAmount>' + amount(10000) + '</ram:LineTotalAmount><ram:TaxBasisTotalAmount>'), [], [co10]],
            ['BT-109', change('TaxBasisTotalAmount'), [], [co13, co15]],
            ['BT-109 with adjusted totals', gross(change('TaxBasisTotalAmount')), [], [co13]],
            ['BT-110', extended.replace('currencyID="EUR">19.00', 'currencyID="EUR">' + amount(1900)), [130], [co15, 130]],
            ['BT-112 with adjusted payable', gross(extended), [], [co15]],
            ['BT-116', change('BasisAmount'), [], [s08]],
            ['BT-117', tax, [130], [s09, 130]],
            ['BT-117 with adjusted totals', gross(extended.replaceAll('>19.00<', '>' + amount(1900) + '<')), [], [s09]],
            ['BT-131', line, [], [s08, co10, co13]],
            ['BT-146', change('ChargeAmount'), [], []],
            ['BT-131 and attribute', attribute(line, 'FREEFORM'), release === '2.3' ? [23] : [345],
                release === '2.3' ? [s08, co10, co13, 23] : [s08, 345, co10, co13]],
        ]) await t.test(field + ' · ' + delta + ' cent', async () => {
            assert.notEqual(input, extended);
            const part = await validate(input);
            assertResult(release, part, 'EXTENDED', Math.abs(delta) === 1 ? one : two);
            for (const issue of part.issues.filter(i => /BR-FXEXT-CO-(10|13)/.test(i.message))) {
                assert.match(issue.test, /xs:decimal\(100\)/);
            }
        });
    }
});

for (const release of Object.keys(samples)) test(release + ' · modified schemas, stylesheets or code lists cannot pass or poison a retry', async t => {
    const name = planAsset(release, 'EN16931');
    const raw = await readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
    let modified;
    const validator = await createValidator({ SaxonJS, loadAsset: async asset => {
        assert.equal(asset, name);
        return modified;
    } });
    t.after(() => validator.dispose());
    for (const change of [plan => { plan.codeList += ' '; }, plan => { plan.sef.C = []; },
        plan => { plan.schemas[profileFiles(release, 'EN16931').schema] += ' '; }]) {
        const plan = JSON.parse(raw);
        change(plan);
        modified = JSON.stringify(plan);
        const report = await validator.validateXml(fixture, { release });
        assert.equal(report.status, 'not-checked');
        assert.equal(report.issues[0].rule, 'ENGINE-ERROR');
        assert.match(report.issues[0].message, /beschädigt/);
    }
    // SEF export time and the associated checksum change at every build.
    // SaxonJS verifies the checksum on first use, after the plan was cached.
    const corrupt = JSON.parse(raw);
    corrupt.sef['Σ'] = '00000000';
    modified = JSON.stringify(corrupt);
    const failed = await validator.validateXml(fixture, { release });
    assert.equal(failed.status, 'not-checked');
    assert.equal(failed.issues[0].rule, 'ENGINE-ERROR');
    modified = raw;
    assertResult(release, await validator.validateXml(fixture, { release }), 'EN16931');
});
