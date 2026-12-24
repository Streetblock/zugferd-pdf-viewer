// Offline integration test. The European model is a baseline, not a
// replacement for a particular FeRD edition, profile, or syntax schema.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { historicalArchives } from '../src/xml-validator/historical-profiles.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';
import { PROFILE_ID, RELEASES } from '../src/xml-validator/profiles.mjs';
import { sha256 } from '../tools/pinned-zip.mjs';
import { cenAmountCases } from './cen-amount-cases.mjs';
import { cenCodeCases } from './cen-code-cases.mjs';
import { euPackage, originalStage, referenceRunner } from './cen-reference.mjs';

const editions = [...Object.keys(historicalArchives), ...RELEASES];
const before22 = ['2.0.1', '2.1', '2.1.1'];
const through22 = [...before22, '2.2'];
const xslt23to24 = ['2.3', '2.3.2', '2.3.3', '2.4'];
const through24 = [...through22, ...xslt23to24];

// Exceptions to the EU 1.3.17 outcome, specific to ONE input and edition.
// Keep XSD rejection distinct from a business rule failure.
const viewerPasses = {
    'decimal-line-sum-off-cent': ['2.0.1'],
    'vat-total-off-cent': ['2.0.1'],
    'line-extra-decimal': [...through22, '2.3'],
    'gross-off-cent': xslt23to24,
    'currency-hrk': [...through22, '2.3'],
    'currency-bgn': through24,
};
const viewerRejects = {
    'allowance-decimal-exact': ['2.0.1'],
    'vat-inside-tolerance': through22,
    'currency-xcg': xslt23to24,
    'unit-dbm': before22,
    'classification-tst': ['2.0.1', '2.1', '2.2'],
};
const schemaRejects = {
    'currency-sle': through22, 'currency-xcg': through22, 'currency-xyz': through22,
    'country-xi': before22, 'country-zz': through22,
};

// All 15 EU examples pass the model. Keep the three original 1p0:comfort
// identifiers intact: substituting today's BT-24 would test different bytes.
const comfort = { unsupported: editions };
const classified = { invalid: ['2.0.1', '2.1'], xsd: ['2.2'] };
const oldSchema = { xsd: ['2.2'] };
const exampleExpectations = {
    'CII-BR-CO-10-RoundingIssue': comfort, CII_business_example_02: comfort, CII_business_example_Z: comfort,
    CII_business_example_01: classified, CII_example2: classified,
    CII_example1: oldSchema, CII_example4: oldSchema, CII_example8: oldSchema, CII_example9: oldSchema,
    CII_example3: {}, CII_example6: {},
    CII_example5: { xsd: ['2.0.1', '2.2'], invalid: ['2.1', '2.1.1', ...xslt23to24, '2.5', '2.5.1', '2.5.2'] },
    CII_example7: { xsd: ['2.0.1', '2.2'], invalid: ['2.1', '2.1.1'] },
    'XRechnung-O': { xsd: ['2.0.1'], invalid: editions.slice(1) },
    huf_example_cii: { xsd: before22, invalid: ['2.2', ...xslt23to24, '2.5', '2.5.1', '2.5.2'] },
};

function expectedResult(id, release, eu) {
    const example = exampleExpectations[id];
    if (example) return ['unsupported', 'xsd', 'invalid'].find(k => example[k]?.includes(release)) ?? 'valid';
    if (schemaRejects[id]?.includes(release)) return 'xsd';
    if (viewerPasses[id]?.includes(release)) return 'valid';
    if (viewerRejects[id]?.includes(release)) return 'invalid';
    return eu;
}

function checkStage(report, stage, reference) {
    assert.equal(stage.fired, reference.fired);
    const issues = report.issues.filter(issue => issue.layer === stage.key);
    assert.equal(issues.length, reference.issues.length);
    for (const [i, { id, flag, location, message }] of reference.issues.entries()) {
        const actual = issues[i];
        if (id) assert.equal(actual.rule, id);
        else {
            // 2.3 sometimes gives only a leading [BR-…] in the diagnostic.
            // A predicate in the middle of the message is never a rule ID.
            assert.equal(actual.message, message);
            assert.equal(actual.rule, message.startsWith('[BR-') ? message.slice(1, message.indexOf(']')) : 'SCHEMATRON');
        }
        assert.equal(actual.location, location);
        assert.equal(actual.originalFlag, flag);
        assert.equal(actual.severity, flag === 'warning' ? 'warning' : 'error');
    }
    assert.equal(stage.status, reference.issues.some(i => i.flag !== 'warning') ? 'invalid' : 'valid');
}

test('European CII 1.3.17 vs twelve ZUGFeRD editions', { timeout: 420000 }, async t => {
    const eu = await euPackage();
    assert.deepEqual([...eu.examples.keys()].sort(), Object.keys(exampleExpectations).sort());
    const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const probes = [...cenAmountCases(xml), ...cenCodeCases(xml)];
    assert.equal(new Set(probes.map(c => c.xml)).size, 36);
    const cases = [
        ...probes.map(({ id, xml, fatal }) => ({ id, bytes: Buffer.from(xml), fatal })),
        ...Array.from(eu.examples, ([id, bytes]) => ({ id, bytes, fatal: [] })),
    ];
    assert.equal(new Set(cases.map(c => c.id)).size, 51);
    const run = await referenceRunner(t, cases);
    const baseline = await run(eu);
    for (const { id, fatal } of cases) {
        const { issues } = baseline.get(id);
        assert.ok(issues.every(i => i.flag === 'fatal' && i.id), id);
        assert.deepEqual(issues.map(i => i.id).sort(), [...fatal].sort(), 'EU 1.3.17 / ' + id);
    }
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const stages = new Map();
    const counts = { same: 0, viewerOnly: 0, euOnly: 0, originalPass: 0, originalXsd: 0,
        originalFail: 0, unsupported: 0, cen: 0, profile: 0 };
    for (const release of editions) {
        const archive = historicalArchives[release];
        const cen = archive?.cen;
        // Two editions share the same CEN source. Verify both archives but
        // transform a given original stylesheet only once.
        let reference;
        if (cen || xslt23to24.includes(release) || RELEASES.includes(release)) {
            const stage = await originalStage(release);
            const key = cen?.hash ?? release;
            if (!stages.has(key)) stages.set(key, await run(stage));
            reference = stages.get(key);
        }
        for (const { id, bytes } of cases) await t.test(release + ' / ' + id, async () => {
            const expectedEu = baseline.get(id).issues.length ? 'invalid' : 'valid';
            const expected = expectedResult(id, release, expectedEu);
            const report = await validator.validateXml(bytes, { release });
            assert.equal(report.sourceSha256, sha256(bytes));
            assert.equal(report.status, expected === 'xsd' ? 'invalid' : expected);
            if (expected === 'unsupported') {
                assert.equal(report.profileId, 'urn:ferd:CrossIndustryDocument:invoice:1p0:comfort');
                assert.equal(report.issues[0].rule, 'PROFILE-UNSUPPORTED');
                assert.equal(report.xsd.status, 'not-checked');
                assert.equal(report.schematron.fired, 0);
                counts.unsupported++;
                return;
            }
            assert.equal(report.profileId, PROFILE_ID);
            assert.equal(report.release, release);
            assert.equal(report.xsd.status, expected === 'xsd' ? 'invalid' : 'valid');
            if (expected === 'xsd') {
                assert.equal(report.schematron.status, 'not-checked');
                assert.equal(report.schematron.fired, 0);
                assert.ok(report.issues.some(i => i.rule === 'XSD' && i.severity === 'error'));
            } else {
                assert.equal(report.schematron.status, expected);
                assert.ok(report.schematron.fired > 0);
                assert.equal(report.issues.some(i => i.severity === 'error'), expected === 'invalid');
                if (reference) {
                    const stage = report.schematron.stages.at(-1);
                    if (cen) {
                        assert.equal(stage.key, 'cen');
                        assert.equal(stage.sha256, cen.hash);
                    } else assert.equal(report.schematron.stages.length, 1);
                    checkStage(report, stage, reference.get(id));
                    counts[cen ? 'cen' : 'profile']++;
                }
            }
            if (eu.examples.has(id)) counts[expected === 'xsd' ? 'originalXsd'
                : expected === 'valid' ? 'originalPass' : 'originalFail']++;
            else counts[report.status === expectedEu ? 'same' : report.status === 'valid' ? 'viewerOnly' : 'euOnly']++;
        });
    }
    t.diagnostic('36 controls × 12 editions: ' + counts.same + ' matching, ' + counts.viewerOnly
        + ' accepted only by the profile, ' + counts.euOnly + ' accepted only by EU CII 1.3.17.');
    t.diagnostic('15 EU examples × 12 editions: ' + counts.originalPass + ' accepted, ' + counts.originalXsd
        + ' schema rejections, ' + counts.originalFail + ' rule rejections, ' + counts.unsupported + ' unsupported.');
    t.diagnostic('Independent SaxonJ stage comparisons: ' + counts.cen + ' CEN and ' + counts.profile + ' FeRD.');
    assert.deepEqual(counts, { same: 382, viewerOnly: 24, euOnly: 26, originalPass: 96, originalXsd: 14,
        originalFail: 34, unsupported: 36, cen: 120, profile: 288 });
});
