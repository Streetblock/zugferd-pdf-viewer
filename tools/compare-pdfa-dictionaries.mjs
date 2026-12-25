// Developer-only regression of the original object dictionaries, using the
// same bytes in the browser, Node and the pinned veraPDF 1.30.2 profiles.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';
import { makePdfaPermissionsGraphicsCases } from '../tests/pdfa-permissions-graphics-cases.mjs';
import { makePdfaXObjectCases } from '../tests/pdfa-xobject-cases.mjs';
import { makePdfaFontDictionaryCases } from '../tests/pdfa-font-dictionary-cases.mjs';
import { makePdfaFontWidthCases } from '../tests/pdfa-font-width-cases.mjs';
import { makePdfaType1WidthCases } from '../tests/pdfa-type1-width-cases.mjs';
import { makePdfaFontCmapCases } from '../tests/pdfa-font-cmap-cases.mjs';
import { makePdfaFontSubsetCases } from '../tests/pdfa-font-subset-cases.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-pdfa-dictionaries.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
// This malformed descendant triggers a veraPDF exception while testing the
// subset prefix of a missing BaseFont. Keep it in the browser/Node suite.
const localOnly = 'font-dictionary-cid-no-base.pdf';
const fonts = [
    ...makePdfaFontDictionaryCases(xml), ...makePdfaFontWidthCases(xml), ...makePdfaType1WidthCases(xml),
    ...makePdfaFontCmapCases(xml), ...makePdfaFontSubsetCases(xml),
];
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
// Malformed width arrays do not establish an advance of zero. The viewer
// keeps the dictionary finding separate from the comparison with the glyph.
for (const key of ['nested-form', 'unreadable-width', 'missing-widths', 'missing-first', 'missing-last', 'type3-without-first']) {
    font(key, ['6.2.11.5-1']);
}
for (const key of ['nonnumeric-width', 'reversed-interval']) font(key, ['6.2.11.5-1'], ['6.2.11.2-6']);

// Neither unresolved operands nor a non-horizontal or degenerate Type 1
// displacement prove a particular width. These five comparisons stay open.
for (const name of ['font-width-broken-reference', 'font-width-cid-incomplete', 'font-width-type3-undetermined',
    'width-type1-matrix-shear', 'width-type1-singular-matrix']) {
    difference(name + '.pdf', ['6.2.11.5-1']);
}
// The original /Identity subset proves even unused CIDs. An out-of-range
// GID or a duplicate CFF CID does not give a reliable inventory.
for (const key of ['used', 'unused', 'zero']) difference('font-subset-cid-missing-' + key + '.pdf', [], ['6.2.11.4.2-2']);
for (const key of ['stream-out-of-range', 'cff-duplicate']) difference('font-subset-cid-' + key + '.pdf', ['6.2.11.4.2-2']);
// Only 0 and 1 are valid writing modes. Two Symbol records do not make a
// non-symbolic cmap. Rendering mode 3 does not use a font for rendering.
difference('font-cmap-unresolved.pdf', ['6.2.11.3.3-2']);
difference('font-cmap-out-of-range.pdf', [], ['6.2.11.3.3-2']);
difference('font-cmap-symbol-only-invisible.pdf', ['6.2.11.6-1']);
difference('font-cmap-symbol-duplicate.pdf', [], ['6.2.11.6-1']);

const reports = [];
for (const [profile, inputs] of Object.entries(series)) {
    const report = await comparePdfASubset({ inputs, snapshot, veraPdf, profile,
        includeRule: id => /^(?:6\.1\.12-|6\.1\.13-7$|6\.2\.(?:5|6|8|9|11\.(?:2|3\.[23]|4\.2|5|6))-)/.test(id) });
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
