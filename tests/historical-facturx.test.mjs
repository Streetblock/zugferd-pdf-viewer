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
import { historicalVectors } from './historical-vectors.mjs';

// Sample counts and fired rules per delivery form from the unmodified XSLTs (Saxon-HE 12.9).
const samples = {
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
        ['ferd', 'FX-SCH-A-' + String(id).padStart(6, '0'), warning(id) ? 'warning' : 'error']));
    assert.equal(report.status, status);
    assert.equal(report.schematron.status, status);
    assert.deepEqual(report.schematron.stages.map(s => [s.key, s.status]), [['ferd', status]]);
    assert.ok(report.schematron.fired > 0);
}

for (const release of Object.keys(samples)) test(release + ' · independent embedded and detached XML against the original profile XSLTs', async t => {
    const { file, hash, base } = historicalArchives[release];
    const examples = base + 'Beispiele/';
    // The 2.4 package also includes validation reports and standalone attachments.
    const invoice = release === '2.4' ? /(?:_fx\.pdf|\.xml)$/ : /\.(pdf|xml)$/;
    const files = await readPinnedZip(await readFile(join(directory, file)), hash, name =>
        (name.startsWith(examples) && invoice.test(name)) ||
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
            // A single directory can hold several invoices. Match by full stem.
            const stem = path.replace(/(?:_fx)?\.pdf$|\.xml$/, '');
            if (!pairs.has(stem)) pairs.set(stem, {});
            const pair = pairs.get(stem);
            assert.ok(!pair[type]);
            pair[type] = sha256(bytes);
            assert.equal(report.sourceSha256, pair[type]);
            const total = counts[type][label] ??= [0, 0];
            total[0]++;
            total[1] += report.schematron.fired;
            if (label === 'XRECHNUNG') {
                assert.match(report.profileId, name.endsWith('Betriebskostenabrechnung') ? /:xrechnung_2\.1$/ : /:xrechnung_3\.0$/);
                assert.equal(report.status, 'unsupported');
                assert.equal(report.issues[0].rule, 'PROFILE-UNSUPPORTED');
                assert.equal(report.xsd.status, 'not-checked');
                return;
            }
            const coffee = release === '2.4' && name === 'Subinvoiceline Kaffee Bundle Set Bsp 4';
            const transit = release === '2.4' && name === 'EN16931_OEPNV';
            assertResult(release, report, label, coffee ? [250, 250] : transit ? [372, 372, 372] : []);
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
        const different = release === '2.4' ||
            ['EXTENDED_Projektabschlussrechnung', 'XRECHNUNG_Einfach'].includes(stem.split('/')[2]);
        assert.equal(pair.pdf !== pair.xml, different, stem);
    }
    for (const [label, ids] of Object.entries(historicalProfiles)) {
        if (ids.length === 1) continue;
        await t.test(label + ' · deprecated 2p0 identifier in the original code list', async () => {
            const part = await harness.validateXml(originals.get(label).replace(ids[0], ids[1]), { release });
            assert.equal(part.profileId, ids[1]);
            assertResult(release, part, label);
        });
    }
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
        ['SLE', ['invalid', 'valid', 'valid']], ['HRK', ['valid', 'invalid', 'invalid']],
        ['BGN', ['valid', 'valid', 'invalid']], ['XCG', ['invalid', 'invalid', 'valid']],
    ]) await t.test(currency, async () => {
        const input = fixture.replaceAll('EUR', currency);
        const statuses = [];
        for (const version of ['2.2', release, '2.5.2']) {
            const report = await harness.validateXml(input, { release: version });
            statuses.push(report.status);
            if (version === release) assertResult(release, report, 'EN16931', expected[1] === 'valid' ? [] : [40, 45]);
        }
        assert.deepEqual(statuses, expected);
    });
    const vector = historicalVectors.find(v => v.profile === 'EN16931' && v.name.startsWith('listed classification'));
    const classified = vector.edit(fixture).replace('listID="TST"', 'listID="EMD"');
    assert.equal((await harness.validateXml(classified, { release: '2.2' })).status, 'invalid');
    assertResult(release, await harness.validateXml(classified, { release }), 'EN16931');
    const invalid = fixture.replace('unitCode="C62"', 'unitCode="INVALID"');
    assertResult(release, await harness.validateXml(invalid, { release }), 'EN16931', [275]);
});

for (const release of Object.keys(samples)) test(release + ' · EXTENDED decimal tolerances and the article attribute warning', async t => {
    const harness = await createHarness(t);
    const validate = input => harness.validateXml(input, { release });
    // The same business rules carry different numeric IDs in the two editions.
    const [s08, s09, co10, co13, co15] = release === '2.3.3' ? [299, 300, 303, 306, 307] : [356, 357, 365, 366, 374];
    const attribute = (xml, code) => xml.replace('</ram:SpecifiedTradeProduct>',
        '<ram:ApplicableProductCharacteristic><ram:TypeCode>' + code + '</ram:TypeCode>'
        + '<ram:Description>Farbe</ram:Description><ram:Value>Rot</ram:Value></ram:ApplicableProductCharacteristic>$&');
    for (const code of ['COLOR_TEXT', 'MATERIAL', 'ZZZ', 'FREEFORM', 'INVALID', 'X', 'COLOR_CUSTOM']) {
        const part = await validate(attribute(extended, code));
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
        // EXTENDED pp. 208 (2.3.3) and 219 (2.4) include equality. Saxon-HE's double-to-decimal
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
            ['BT-131 and attribute', attribute(line, 'FREEFORM'), [345], [s08, 345, co10, co13]],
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
