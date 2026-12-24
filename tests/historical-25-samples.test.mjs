// Optional local archives. Reference counts from the ISO Schematron skeleton
// and Saxon-HE 12.9 on each .sch, including its own profile code list.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { historicalArchives, profileFiles } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { createHarness } from './ferd-test-harness.mjs';

const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));
const shared = { MINIMUM: [2, 54], 'BASIC-WL': [2, 92], BASIC: [3, 275], EXTENDED: [25, 5318], XRECHNUNG: [4, 0] };
const expected = {
    xml: { ...shared, EN16931: [25, 3684] },
    pdf: { ...shared, EN16931: [23, 2828] },
};

function findings(release, number) {
    if (['X10', 'X15'].includes(number)) return [['BR-FXEXT-E-08rev', 'warning']];
    if (release !== '2.5' || !['X02', 'X17', 'X20'].includes(number)) return [];
    // The .sch spells the first name "S08b". The stale bundled XSLT says "S-08b".
    return [['BR-FXEXT-S08b', 'error'], ['BR-FXEXT-S-08ini', 'warning'], ['BR-FXEXT-S-08rev', 'warning']];
}

test('2.5 and 2.5.1 · original XML and PDF attachments against each edition of the Schematron', async t => {
    const harness = await createHarness(t);
    const originals = new Map();
    for (const release of ['2.5', '2.5.1']) await t.test(release, async t => {
        const { base, file, hash, profiles } = historicalArchives[release];
        const examples = base + 'Beispiele/';
        const files = await readPinnedZip(await readFile(join(directory, file)), hash, path =>
            (path.startsWith(examples) && /(?:_fx\.pdf|\.xml)$/i.test(path) && !path.endsWith('_validation_report.xml')) ||
            (path.startsWith(base + 'Schema/') && /(?:\.sch|_codedb\.xml)$/.test(path)));
        const counts = { pdf: {}, xml: {} };
        const pairs = new Map();
        for (const [path, data] of files) {
            if (!path.startsWith(examples)) continue;
            await t.test(path, async () => {
                const type = path.split('.').at(-1).toLowerCase();
                const bytes = type === 'pdf' ? (await harness.extract(data)).bytes : data;
                const digest = sha256(bytes);
                if (release === '2.5') originals.set(path, digest);
                else assert.equal(digest, originals.get(path));
                const report = await harness.validateXml(bytes, { release });
                assert.equal(report.sourceSha256, digest);
                assert.equal(report.release, release);
                const [folder, name] = path.slice(examples.length).split('/');
                const label = folder.slice(3).replace(' ', '-');
                const number = name.split('_')[0];
                const stem = path.replace(/(?:_fx\.pdf|\.xml)$/i, '');
                if (!pairs.has(stem)) pairs.set(stem, { label, number });
                const pair = pairs.get(stem);
                assert.equal(pair[type], undefined);
                pair[type] = digest;
                const total = counts[type][label] ??= [0, 0];
                total[0]++;
                total[1] += report.schematron.fired;
                if (label === 'XRECHNUNG') {
                    assert.match(report.profileId, name.endsWith('Betriebskostenabrechnung') ? /:xrechnung_2\.1$/ : /:xrechnung_3\.0$/);
                    assert.equal(report.status, 'unsupported');
                    assert.deepEqual(report.issues.map(i => i.rule), ['PROFILE-UNSUPPORTED']);
                    assert.equal(report.xsd.status, 'not-checked');
                    assert.equal(report.schematron.fired, 0);
                    return;
                }
                assert.equal(report.profile, label);
                assert.equal(report.profileId, profiles[label][0]);
                assert.equal(report.sourceArchiveSha256, hash);
                const { folder: rules, ruleFile, codeFile } = profileFiles(release, label);
                assert.equal(report.rulesetSha256, sha256(files.get(rules + ruleFile)));
                assert.equal(report.codeListSha256, sha256(files.get(rules + codeFile)));
                const issues = findings(release, number);
                const status = issues.some(([, severity]) => severity === 'error') ? 'invalid' : 'valid';
                assert.equal(report.xsd.status, 'valid');
                assert.deepEqual(report.issues.map(i => [i.rule, i.severity]), issues);
                for (const issue of report.issues) {
                    assert.equal(issue.layer, 'ferd');
                    assert.ok(issue.message.includes('[' + issue.rule + ']'));
                }
                assert.equal(report.status, status);
                assert.equal(report.schematron.status, status);
                assert.deepEqual(report.schematron.stages.map(s => [s.key, s.status]), [['ferd', status]]);
                assert.ok(report.schematron.fired > 0);

                // The two archives share the same samples. For these profiles
                // the embedded bytes also match the standalone XML exactly.
                if (release === '2.5.1' && type === 'xml' && ['BASIC', 'EN16931', 'EXTENDED'].includes(label)) {
                    const current = await harness.validateXml(bytes, { release: 'both' });
                    assert.equal(current.sourceSha256, digest);
                    for (const version of ['2.5.2', '2.6.0']) {
                        assert.equal(current.versions[version].status, 'valid');
                        assert.deepEqual(current.versions[version].issues.map(i => [i.rule, i.severity]), issues);
                    }
                }
            });
        }
        assert.deepEqual(counts, expected);
        assert.equal(pairs.size, 61);
        for (const [stem, { label, number, pdf, xml }] of pairs) {
            assert.ok(xml, stem);
            // E04 and E14 ship only as standalone files with uppercase .XML.
            if (['E04', 'E14'].includes(number)) {
                assert.ok(files.has(stem + '.XML'), stem);
                assert.equal(pdf, undefined);
            } else {
                assert.ok(pdf, stem);
                assert.equal(pdf !== xml, ['MINIMUM', 'BASIC-WL', 'XRECHNUNG'].includes(label), stem);
            }
        }
    });
});
