// Optional: npm run test:ferd:historical builds the pinned plans outside Git.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import SaxonJS from 'saxon-js';
import { createValidator } from '../src/xml-validator/core.mjs';
import { cenAsset, historicalArchives, historicalProfiles, planAsset } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { createHarness } from './ferd-test-harness.mjs';
import { historicalVectors } from './historical-vectors.mjs';

const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));
const fixture = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const readAsset = name => readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
// Independent ISO Schematron / Saxon-HE runs on the original documents.
// Counts include repeated rule executions on different invoice lines.
const expected = {
    '2.1': { valid: 35, invalid: 0, unsupported: 5, ferd: 2904, cen: 2377, lookups: 621 },
    '2.1.1': { valid: 34, invalid: 0, unsupported: 4, ferd: 2871, cen: 2281, lookups: 610 },
    '2.2': { valid: 31, invalid: 2, unsupported: 4, ferd: 2467, cen: 2524, lookups: 590 },
};

for (const release of Object.keys(expected)) {
    const { file, base, hash, ext } = historicalArchives[release];
    test(release + ' · original profile rules, code lists and examples', async t => {
        const h = await createHarness(t);
        const files = await readPinnedZip(await readFile(join(directory, file)), hash, name =>
            name.startsWith(base + 'Beispiele/') && /\.(xml|pdf)$/i.test(name)
            || name.startsWith(base + 'Schema/') && /\.(scmt|sch|xml)$/i.test(name));
        const totals = { valid: 0, invalid: 0, unsupported: 0, ferd: 0, cen: 0, lookups: 0 };
        const originals = new Map(), aliases = new Map();
        for (const [name, data] of files) {
            if (!name.startsWith(base + 'Beispiele/')) continue;
            await t.test(name, async () => {
                const bytes = name.endsWith('.pdf') ? (await h.extract(data)).bytes : data;
                const report = await h.validateXml(bytes, { release });
                assert.equal(report.sourceSha256, sha256(bytes));
                assert.equal(report.release, release);
                totals[report.status]++;
                if (/xrechnung/i.test(name)) {
                    assert.match(report.profileId, release === '2.2' ? /:xrechnung_2\.1$/ : /:xrechnung_1\.2$/);
                    assert.equal(report.status, 'unsupported');
                    assert.equal(report.schematron.fired, 0);
                    return;
                }
                // In 2.1.1 both samples filed under BASIC WL actually declare BASIC.
                const folder = name.split('/').at(-2).replace(' ', '-');
                const label = release === '2.1.1' && folder === 'BASIC-WL' ? 'BASIC' : folder;
                const xml = h.decodeXml(bytes);
                originals.set(name.split('/').at(-1), xml);
                if (release === '2.1' && historicalProfiles[label].length > 1 && !aliases.has(label)) {
                    aliases.set(label, xml);
                }
                assert.equal(report.profile, label);
                assert.ok(historicalProfiles[label].includes(report.profileId));
                assert.equal(report.xsd.status, 'valid');
                assert.equal(report.sourceArchiveSha256, hash);
                const stem = base + 'Schema/' + label + '/Schematron/FACTUR-X_' + label;
                assert.equal(report.codeListSha256, sha256(files.get(stem + '_codedb.xml')));
                const stages = report.schematron.stages;
                assert.deepEqual(stages.map(s => s.key), label === 'EN16931' ? ['ferd', 'cen'] : ['ferd']);
                const [ferd, cen] = stages;
                assert.equal(ferd.sha256, sha256(files.get(stem + '.' + ext)));
                assert.equal(ferd.failedAssertions, 0);
                assert.ok(ferd.fired > 0 && ferd.lookups > 0);
                totals.ferd += ferd.fired;
                totals.lookups += ferd.lookups;
                const endpoint = release === '2.2' && /EN16931_(ElektronischeAdresse|RechnungsUebertragung)\.pdf$/.test(name);
                if (cen) {
                    assert.equal(cen.status, endpoint ? 'invalid' : 'valid');
                    assert.equal(cen.sha256, historicalArchives[release].cen.hash);
                    totals.cen += cen.fired;
                }
                assert.equal(ferd.status, 'valid');
                if (endpoint) {
                    assert.match(xml, /schemeID="9958"/);
                    assert.deepEqual(report.issues.map(i => [i.layer, i.rule, i.originalFlag]), [['cen', 'BR-CL-25', 'fatal']]);
                }
                const conflict = release !== '2.2' && /EN16931_(1_Teilrechnung|Rabatte|Rechnungskorrektur)\.pdf$/.test(name);
                assert.equal(ferd.successfulReports, Number(conflict));
                assert.equal(ferd.warnings, Number(conflict));
                assert.equal(report.status, endpoint ? 'invalid' : 'valid');
                if (conflict) {
                    const [issue] = report.issues;
                    assert.equal(issue.rule, 'FeRD-P1181-1');
                    assert.equal(issue.kind, 'report');
                    assert.equal(issue.severity, 'warning');
                    assert.equal(issue.originalFlag, '');
                    assert.match(issue.note, /Preisabschlag.*S\. 35/);
                }
            });
        }
        assert.deepEqual(totals, expected[release]);
        if (release === '2.2') await testEdition22(t, h, originals);
        else await testDiscount(t, h, originals, release);
        // Use the correctly labelled 2.1 BASIC-WL sample to check legacy identifiers.
        if (release === '2.1') assert.equal(aliases.size, 4);
        for (const [label, original] of aliases) {
            const [current, previous] = historicalProfiles[label];
            for (const version of Object.keys(expected)) await t.test(version + ' · ' + previous, async () => {
                const report = await h.validateXml(original.replace(current, previous), { release: version });
                assert.equal(report.profileId, previous);
                if (version === '2.2') {
                    assert.equal(report.status, 'unsupported');
                    return;
                }
                assert.equal(report.profile, label);
                assert.equal(report.status, 'valid');
                assert.ok(report.schematron.stages[0].lookups > 0);
            });
        }
        // Both "Known Issues" documents, §2, restrict the German use of these
        // profiles to 751. Only the MINIMUM Schematron enforces this here.
        if (release === '2.1') for (const label of ['MINIMUM', 'BASIC-WL']) {
            const source = originals.get('zugferd_2p1_' + label + '_Buchungshilfe.pdf');
            assert.equal(source.match(/<ram:CountryID>DE</g)?.length, 2);
            const input = source.replace('<ram:TypeCode>751<', '<ram:TypeCode>380<');
            assert.notEqual(input, source);
            for (const version of ['2.1', '2.1.1']) await t.test(version + ' · ' + label + ' DE/DE 380', async () => {
                const report = await h.validateXml(input, { release: version });
                assert.equal(report.xsd.status, 'valid');
                assert.equal(report.status, label === 'MINIMUM' ? 'invalid' : 'valid');
                if (label === 'MINIMUM') assert.equal(report.issues[0].rule, 'FeRD-P39-1');
            });
        }
        for (const { profile, example, name, edit, expected, cen } of historicalVectors) {
            if (!Object.hasOwn(expected, release)) continue;
            await t.test(profile + ' · ' + name, async () => {
                const source = originals.get(release === '2.2' ? example.replace(/^zugferd_2p1_/, '') : example);
                const input = edit(source);
                assert.notEqual(input, source);
                const report = await h.validateXml(input, { release });
                assert.equal(report.xsd.status, 'valid');
                const issues = report.issues.filter(i => i.layer === 'ferd');
                assert.equal(issues.length, expected[release].length, JSON.stringify(issues));
                if (cen) assert.deepEqual(report.issues.filter(i => i.layer === 'cen').map(i => i.rule), cen[release]);
                assert.equal(report.status, issues.length || cen?.[release].length ? 'invalid' : 'valid');
                assert.equal(report.schematron.stages[0].status, issues.length ? 'invalid' : 'valid');
                for (const [index, { kind, message }] of expected[release].entries()) {
                    assert.equal(issues[index].kind, kind);
                    assert.match(issues[index].message, message);
                }
            });
        }
    });
}

async function testDiscount(t, h, originals, release) {
    const source = originals.get('zugferd_2p1_EN16931_Rabatte.pdf');
    for (const value of ['0', 'true', '1', 'invalid']) await t.test('price indicator ' + value, async () => {
        const input = source.replace(/(<ram:AppliedTradeAllowanceCharge>\s*<ram:ChargeIndicator>\s*<udt:Indicator>)false/,
            (_, start) => start + value);
        assert.notEqual(input, source);
        const report = await h.validateXml(input, { release });
        assert.equal(report.status, value === '0' ? 'valid' : 'invalid');
        if (value === 'invalid') {
            assert.equal(report.xsd.status, 'invalid');
            assert.equal(report.schematron.fired, 0);
            return;
        }
        const issue = report.issues.find(i => i.rule === 'FeRD-P1181-1');
        assert.equal(issue.severity, value === '0' ? 'warning' : 'error');
        assert.equal(!!issue.note, value === '0');
    });
    await t.test('a price discount cannot mask a separate error', async () => {
        const input = source.replace(/(<ram:BilledQuantity unitCode=")[^"]+"/, '$1INVALID"');
        const result = await h.validateXml(input, { release });
        assert.equal(result.status, 'invalid');
        assert.equal(result.schematron.stages[0].status, 'invalid');
        assert.ok(result.issues.some(i => i.severity === 'warning' && i.rule === 'FeRD-P1181-1'));
        assert.ok(result.issues.some(i => i.severity === 'error' && i.layer === 'ferd'));
    });
}

async function testEdition22(t, h, originals) {
    const validate = input => h.validateXml(input, { release: '2.2' });
    const address = originals.get('EN16931_ElektronischeAdresse.pdf');
    for (const [scheme, rules] of [['0088', []], ['XX', ['FeRD-P276-1', 'BR-CL-25']]]) {
        await t.test('BT-49 scheme ' + scheme, async () => {
            const report = await validate(address.replace('schemeID="9958"', 'schemeID="' + scheme + '"'));
            assert.equal(report.status, rules.length ? 'invalid' : 'valid');
            assert.deepEqual(report.issues.map(i => i.rule), rules);
        });
    }
    // Independent Saxon-HE results, including the strict < 1 boundary in P2-6.
    const original = originals.get('EXTENDED_Rechnungskorrektur.pdf');
    for (const [before, after, findings] of [
        ['-0.92', '-1.91', ['FeRD-P4-1', 'FeRD-P37-1']],
        ['-0.92', '-1.92', ['FeRD-P2-6', 'FeRD-P4-1', 'FeRD-P37-1']],
        ['-7.90', '-7.91', ['FeRD-P36-6', 'FeRD-P36-9']],
    ]) await t.test('EXTENDED amount ' + after, async () => {
        const input = original.replace('>' + before + '<', '>' + after + '<');
        assert.notEqual(input, original);
        const report = await validate(input);
        assert.equal(report.xsd.status, 'valid');
        assert.equal(report.status, 'invalid');
        assert.deepEqual(report.issues.map(i => i.rule), findings);
    });
    await t.test('incomplete XPath 2.0 evaluation cannot pass', async () => {
        const validator = await createValidator({ SaxonJS: { ...SaxonJS, XPath: { evaluate: () => [] } }, loadAsset: readAsset });
        try {
            const report = await validator.validateXml(original, { release: '2.2' });
            assert.equal(report.status, 'not-checked');
            assert.equal(report.issues.at(-1).rule, 'ENGINE-ERROR');
        } finally { validator.dispose(); }
    });
}

test('Historical XSD gates subsequent checks, including independent EN arithmetic', async t => {
    const h = await createHarness(t);
    for (const release of Object.keys(historicalArchives)) {
        const malformed = await h.validateXml(fixture.replace('119.00', 'abc'), { release });
        assert.equal(malformed.xsd.status, 'invalid');
        assert.equal(malformed.schematron.status, 'not-checked');
        assert.equal(malformed.schematron.fired, 0);
        const wrong = await h.validateXml(fixture.replace('119.00', '99999.12'), { release });
        assert.equal(wrong.xsd.status, 'valid');
        if (historicalArchives[release].facturX) {
            assert.deepEqual(wrong.schematron.stages.map(s => [s.key, s.status]), [['ferd', 'invalid']]);
            const expectedRules = historicalArchives[release].schematron ? ['BR-CO-15', 'BR-CO-16']
                : release === '2.3' ? ['BR-CO-16'] : ['FX-SCH-A-000122'];
            assert.deepEqual(wrong.issues.map(i => i.rule), expectedRules);
            continue;
        }
        if (release === '2.0.1') {
            assert.deepEqual(wrong.schematron.stages.map(s => [s.key, s.status]), [['ferd', 'invalid']]);
            assert.deepEqual(wrong.issues.map(i => i.rule), ['FeRD-P36-8', 'FeRD-P36-9']);
            continue;
        }
        assert.deepEqual(wrong.schematron.stages.map(s => s.status), [release === '2.2' ? 'valid' : 'invalid', 'invalid']);
        assert.deepEqual(wrong.issues.filter(i => i.layer === 'cen').map(i => i.rule), ['BR-CO-15', 'BR-CO-16']);
    }
});

test('Corrupt lists and missing or modified CEN assets cannot pass or poison a retry', async t => {
    const release = '2.2';
    let fault = 'lists';
    const validator = await createValidator({ SaxonJS, loadAsset: async name => {
        if (name === cenAsset(release) && fault === 'missing') throw new Error('missing CEN');
        const text = await readAsset(name);
        if (name === planAsset(release, 'EN16931') && fault === 'lists') {
            const plan = JSON.parse(text);
            Object.values(plan.lists)[0].push('INVALID');
            return JSON.stringify(plan);
        }
        if (name === cenAsset(release) && fault === 'cross-release') return readAsset(cenAsset('2.1.1'));
        return name === cenAsset(release) && fault === 'cen' ? JSON.stringify({ ...JSON.parse(text), changed: true }) : text;
    } });
    t.after(() => validator.dispose());
    for (fault of ['lists', 'missing', 'cen', 'cross-release', null]) {
        const report = await validator.validateXml(fixture, { release });
        assert.equal(report.status, fault ? 'not-checked' : 'valid');
        if (fault) assert.equal(report.issues[0].rule, 'ENGINE-ERROR');
    }
});
