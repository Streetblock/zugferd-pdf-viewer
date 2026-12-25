// Developer-only regression of the original object dictionaries, using the
// same bytes in the browser, Node and the pinned veraPDF 1.30.2 profiles.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';
import { makePdfaPermissionsGraphicsCases } from '../tests/pdfa-permissions-graphics-cases.mjs';
import { makePdfaXObjectCases } from '../tests/pdfa-xobject-cases.mjs';
import { makePdfaFontDictionaryCases } from '../tests/pdfa-font-dictionary-cases.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-pdfa-dictionaries.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
// This malformed descendant triggers a veraPDF exception while testing the
// subset prefix of a missing BaseFont. Keep it in the browser/Node suite.
const localOnly = 'font-dictionary-cid-no-base.pdf';
const fonts = makePdfaFontDictionaryCases(xml);
assert.equal(fonts.filter(test => test.name === localOnly).length, 1);
const series = {
    '3b': [...makePdfaPermissionsGraphicsCases(xml), ...makePdfaXObjectCases(xml)],
    '3u': fonts.filter(test => test.name !== localOnly),
};

// Pin differences in both directions. No exception applies across files or
// suppresses a changed verdict, a new failure, or a reference engine error.
const differences = new Map();
function difference(name, referenceOnly, viewerOnly = []) {
    assert.ok(!differences.has(name));
    differences.set(name, { referenceOnly, viewerOnly });
}
// Empty signature placeholders deliberately carry no CMS certificate.
for (const key of ['DigestMethod', 'DigestValue', 'DigestLocation', 'additional-field', 'field-without-mdp']) {
    difference('perms-' + key, ['6.4.3-2', '6.4.3-3']);
}
difference('perms-bad-after-unreadable', [], ['6.1.12-2']);
difference('state-tr2-unreadable', ['6.2.5-2']);
for (const key of ['mask-depth-8', 'inline-mask-bits']) difference(key, [], ['6.2.8-5']);

const font = (key, referenceOnly, viewerOnly) => difference('font-dictionary-' + key + '.pdf', referenceOnly, viewerOnly);
font('cid-absent-descendant', ['6.2.11.2-1', '6.2.11.2-3']);
font('cid-map-unresolved', ['6.2.11.3.2-1']);
font('cid-wrong-role', ['6.2.11.4.1-1'], ['6.2.11.2-2', '6.2.11.2-4', '6.2.11.2-5', '6.2.11.2-6', 'PDF-FONT-REPERTOIRE']);
for (const key of ['missing-subtype', 'unknown-subtype']) font(key, [], ['6.2.11.2-2']);
font('fractional-code', [], ['6.2.11.2-4', '6.2.11.2-6']);
font('code-256', [], ['6.2.11.2-5']);
// Comparing widths to the original program is a separate, still open rule.
for (const key of ['nested-form', 'unreadable-width', 'missing-widths', 'missing-first', 'missing-last', 'type3-without-first']) {
    font(key, ['6.2.11.5-1']);
}
for (const key of ['nonnumeric-width', 'reversed-interval']) font(key, ['6.2.11.5-1'], ['6.2.11.2-6']);

const reports = [];
for (const [profile, inputs] of Object.entries(series)) {
    const report = await comparePdfASubset({ inputs, snapshot, veraPdf, profile,
        includeRule: id => /^(?:6\.1\.12-|6\.1\.13-7$|6\.2\.(?:5|6|8|9|11\.2|11\.3\.2)-)/.test(id) });
    for (const [index, item] of report.cases.entries()) {
        const failed = item.viewer.findings.filter(rule => rule.status === 'fail').map(rule => rule.id).sort();
        const expected = Object.entries(inputs[index].expect).filter(([, value]) => value === 'fail').map(([id]) => id).sort();
        assert.deepEqual(failed, expected, item.name);
        assert.equal(item.viewer.status, failed.length ? 'invalid' : 'partial', item.name);
        const delta = {
            referenceOnly: item.veraPdf.failed.filter(id => !failed.includes(id)),
            viewerOnly: failed.filter(id => !item.veraPdf.failed.includes(id)),
        };
        assert.deepEqual(delta, differences.get(item.name) ?? { referenceOnly: [], viewerOnly: [] }, item.name);
        if (differences.delete(item.name)) item.difference = delta;
    }
    reports.push(report);
}
assert.equal(differences.size, 0, 'Unused reference differences');
const cases = reports.flatMap(report => report.cases);
console.log(JSON.stringify({ compared: cases.length, differentFailureLists: cases.filter(c => c.difference).length,
    localOnly, reports }, null, 2));
