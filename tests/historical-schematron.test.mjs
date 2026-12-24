// Optional: npm run test:ferd:historical builds the pinned plans outside Git.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import SaxonJS from 'saxon-js';
import { createValidator } from '../src/xml-validator/core.mjs';
import { cenAsset, cenSourceHash, historicalArchives, historicalProfiles, planAsset } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { createHarness } from './ferd-test-harness.mjs';
import { historicalVectors } from './historical-vectors.mjs';

const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));
const fixture = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const readAsset = name => readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
// Independent ISO Schematron / Saxon-HE runs on the original documents.
// Counts include repeated rule executions on different invoice lines.
const expected = {
    '2.1': { valid: 32, invalid: 3, unsupported: 5, ferd: 2904, cen: 2377, lookups: 621 },
    '2.1.1': { valid: 31, invalid: 3, unsupported: 4, ferd: 2871, cen: 2281, lookups: 610 },
};

for (const [release, { file, base, hash, ext }] of Object.entries(historicalArchives)) {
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
                    assert.match(report.profileId, /:xrechnung_1\.2$/);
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
                if (cen) {
                    assert.equal(cen.status, 'valid');
                    assert.equal(cen.sha256, cenSourceHash);
                    totals.cen += cen.fired;
                }
                const conflict = /EN16931_(1_Teilrechnung|Rabatte|Rechnungskorrektur)\.pdf$/.test(name);
                assert.equal(ferd.successfulReports, Number(conflict));
                assert.equal(report.status, conflict ? 'invalid' : 'valid');
                if (conflict) {
                    const [issue] = report.issues;
                    assert.equal(issue.rule, 'FeRD-P1181-1');
                    assert.equal(issue.kind, 'report');
                    assert.equal(issue.originalFlag, '');
                    assert.match(issue.note, /Preisabschlag.*S\. 35/);
                }
            });
        }
        assert.deepEqual(totals, expected[release]);
        // Use the correctly labelled 2.1 BASIC-WL sample for both releases.
        if (release === '2.1') assert.equal(aliases.size, 4);
        for (const [label, original] of aliases) {
            const [current, previous] = historicalProfiles[label];
            for (const version of Object.keys(historicalArchives)) await t.test(version + ' · ' + previous, async () => {
                const report = await h.validateXml(original.replace(current, previous), { release: version });
                assert.equal(report.profileId, previous);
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
            for (const version of Object.keys(historicalArchives)) await t.test(version + ' · ' + label + ' DE/DE 380', async () => {
                const report = await h.validateXml(input, { release: version });
                assert.equal(report.xsd.status, 'valid');
                assert.equal(report.status, label === 'MINIMUM' ? 'invalid' : 'valid');
                if (label === 'MINIMUM') assert.equal(report.issues[0].rule, 'FeRD-P39-1');
            });
        }
        for (const { profile, example, name, edit, expected } of historicalVectors) {
            await t.test(profile + ' · ' + name, async () => {
                const source = originals.get(example);
                const input = edit(source);
                assert.notEqual(input, source);
                const report = await h.validateXml(input, { release });
                assert.equal(report.xsd.status, 'valid');
                const issues = report.issues.filter(i => i.layer === 'ferd');
                assert.equal(issues.length, expected[release].length, JSON.stringify(issues));
                assert.equal(report.schematron.stages[0].status, issues.length ? 'invalid' : 'valid');
                for (const [index, { kind, message }] of expected[release].entries()) {
                    assert.equal(issues[index].kind, kind);
                    assert.match(issues[index].message, message);
                }
            });
        }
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
        assert.deepEqual(wrong.schematron.stages.map(s => s.status), ['invalid', 'invalid']);
        assert.deepEqual(wrong.issues.filter(i => i.layer === 'cen').map(i => i.rule), ['BR-CO-15', 'BR-CO-16']);
    }
});

test('Corrupt lists and missing or modified CEN assets cannot pass or poison a retry', async t => {
    let fault = 'lists';
    const validator = await createValidator({ SaxonJS, loadAsset: async name => {
        if (name === cenAsset && fault === 'missing') throw new Error('missing CEN');
        const text = await readAsset(name);
        if (name === planAsset('2.1', 'EN16931') && fault === 'lists') {
            const plan = JSON.parse(text);
            Object.values(plan.lists)[0].push('INVALID');
            return JSON.stringify(plan);
        }
        return name === cenAsset && fault === 'cen' ? JSON.stringify({ ...JSON.parse(text), changed: true }) : text;
    } });
    t.after(() => validator.dispose());
    for (fault of ['lists', 'missing', 'cen', null]) {
        const report = await validator.validateXml(fixture, { release: '2.1' });
        assert.equal(report.status, fault ? 'not-checked' : 'valid');
        if (fault) assert.equal(report.issues[0].rule, 'ENGINE-ERROR');
    }
});
