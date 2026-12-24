import test from 'node:test';
import assert from 'node:assert/strict';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator } from '../src/xml-validator/node.mjs';
import { sha256 } from '../tools/pinned-zip.mjs';
import { profileBatches } from './ferd-profile-cases.mjs';
import { profileOracle } from './ferd-profile-oracle.mjs';

const editions = ['2.0.1', '2.1', '2.1.1', '2.2', '2.3', '2.3.2', '2.3.3', '2.4', '2.5', '2.5.1', '2.5.2', '2.6.0'];
const current = new Set(['2.5.2', '2.6.0']);
const whitespace = value => value.replace(/\s+/g, ' ').trim();

function checkIssue(actual, expected, release, input) {
    const { message, flag, location, context, id, kind } = expected;
    assert.equal(actual.originalFlag, flag);
    assert.equal(actual.severity, flag === 'warning' ? 'warning' : 'error');
    assert.equal(actual.message, message);
    assert.equal(whitespace(actual.test), whitespace(expected.test));
    if (input) {
        // The pre-2.3 sources have no rule identifiers. Their report uses
        // the context and XML line. Resolve the skeleton's XPath independently.
        assert.equal(actual.kind, kind);
        assert.match(actual.rule, /^FeRD-P\d+-\d+$/);
        const nodes = input.find(location);
        assert.equal(nodes.length, 1, location);
        assert.equal(actual.location, context + ' · Zeile ' + nodes[0].line);
        return;
    }
    const match = message.match(/^\[([A-Za-z][\w.-]*)\]/);
    if (id || match) assert.equal(actual.rule, id || match[1]);
    else if (['2.5', '2.5.1'].includes(release)) assert.match(actual.rule, /^FeRD-P\d+-R\d+-\d+$/);
    else assert.equal(actual.rule, 'SCHEMATRON');
    // ISO skeleton and path(.) spell the same expanded name differently.
    const normalized = ['2.5', '2.5.1'].includes(release)
        ? location.replace(/\*:([\w-]+)\[namespace-uri\(\)='([^']+)'\]/g, 'Q{$2}$1') : location;
    assert.equal(actual.location, normalized);
}

function checkReport(report, reference, { profile, release }, { id, bytes, original }) {
    assert.equal(report.sourceSha256, sha256(bytes));
    assert.equal(report.release, release);
    assert.equal(report.profile, profile);
    assert.equal(report.sourceArchiveSha256, reference.sourceArchiveSha256);
    assert.equal(report.schemaEntry, reference.schema);
    assert.equal(report.schemaSha256, reference.schemaSha256);
    assert.equal(report.codeListSha256, reference.codeListSha256);
    if (!current.has(release)) assert.equal(report.rulesetSha256, reference.sourceSha256);
    if (original) assert.equal(reference.status, 'valid');
    if (id === 'invalid-decimal') assert.equal(reference.status, 'xsd');
    if (id === 'plain') assert.equal(reference.status, release === '2.3' && profile === 'EXTENDED' ? 'invalid' : 'valid');
    if (id === 'group-detail' && ['2.5', '2.5.1'].includes(release)) {
        assert.equal(reference.status, release === '2.5' ? 'invalid' : 'valid');
    }
    if (reference.status === 'xsd') {
        assert.equal(report.status, 'invalid');
        assert.equal(report.xsd.status, 'invalid');
        assert.equal(report.schematron.status, 'not-checked');
        assert.equal(report.schematron.fired, 0);
        assert.ok(report.issues.some(i => i.rule === 'XSD' && i.severity === 'error'));
        return;
    }
    assert.equal(report.xsd.status, 'valid');
    assert.equal(report.status, reference.status);
    assert.equal(report.schematron.status, reference.status);
    assert.equal(report.schematron.fired, reference.fired);
    assert.equal(report.schematron.stages.length, 1);
    assert.equal(report.issues.length, reference.issues.length);
    const legacy = reference.kind === 'schematron' && !['2.5', '2.5.1'].includes(release);
    const input = legacy && reference.issues.length ? XmlDocument.fromBuffer(bytes) : null;
    try {
        for (const [i, expected] of reference.issues.entries()) checkIssue(report.issues[i], expected, release, input);
    } finally { input?.dispose(); }
}

test('BASIC and EXTENDED vs original XSD and independently executed rules in all twelve editions',
    { timeout: 900000 }, async t => {
        const batches = await profileBatches();
        assert.deepEqual(batches.map(b => b.release), [...editions, ...editions]);
        const reference = await profileOracle(t, batches);
        const validator = await createValidator();
        t.after(() => validator.dispose());
        const counts = { BASIC: { valid: 0, invalid: 0, xsd: 0 }, EXTENDED: { valid: 0, invalid: 0, xsd: 0 } };
        let originals = 0, issues = 0;
        for (const [i, batch] of batches.entries()) {
            const { profile, release, cases } = batch;
            for (const [j, sample] of cases.entries()) await t.test(profile + ' ' + release + ' / ' + sample.id, async () => {
                const expected = await reference(i, j);
                const report = await validator.validateXml(sample.bytes, { release });
                checkReport(report, expected, batch, sample);
                counts[profile][expected.status]++;
                if (sample.original) originals++;
                issues += expected.issues?.length ?? 0;
            });
        }
        t.diagnostic('Originals: ' + originals + ', findings: ' + issues + ', decisions: ' + JSON.stringify(counts));
        assert.deepEqual(counts, { BASIC: { valid: 199, invalid: 202, xsd: 109 },
            EXTENDED: { valid: 320, invalid: 311, xsd: 46 } });
        assert.equal(issues, 722);
        assert.equal(originals, 59);
    });
