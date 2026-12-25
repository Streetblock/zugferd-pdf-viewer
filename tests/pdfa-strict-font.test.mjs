import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import main from './fixtures/pdfa-3u-reference.json' with { type: 'json' };
import repertoire from './fixtures/pdfa-repertoire.json' with { type: 'json' };
import flags from './fixtures/pdfa-reserved-flags.json' with { type: 'json' };
import {
    makePdfaNativeFontReferenceCases, makePdfaOriginalGlyphReferenceCases,
    makePdfaRepertoireCases, makePdfaReservedFlagCases, makePdfaTrueTypeBoundaryCases,
} from './pdfa-font-cases.mjs';
import { makePdfaFontCmapCases } from './pdfa-font-cmap-cases.mjs';
import { revised } from './pdfa-font-dictionary-cases.mjs';
import { makePdfaFontSubsetCases } from './pdfa-font-subset-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

async function check(bytes, id, expected, name) {
    const report = await validatePdfA(bytes, { profile: '3u' });
    assert.equal(report.rules.find(rule => rule.id === id)?.status, expected, name);
    if (expected === 'fail') assert.equal(report.status, 'invalid', name);
}

test('A corrected descriptor removes the targeted finding in all 54 stricter descriptor cases', async () => {
    const fixtures = new Map([
        ...makePdfaReservedFlagCases(xml), ...makePdfaRepertoireCases(xml), ...makePdfaTrueTypeBoundaryCases(xml),
        ...makePdfaOriginalGlyphReferenceCases(xml), ...makePdfaNativeFontReferenceCases(xml),
    ].map(({ file, bytes }) => [file, bytes]));
    for (const [id, manifests, count] of [
        ['PDF-FONT-FLAGS-RESERVED', [flags], 24],
        ['PDF-FONT-FLAGS', [main], 8],
        ['PDF-FONT-REPERTOIRE', [main, repertoire], 22],
    ]) {
        const rows = manifests.flatMap(m => m.cases).filter(c => c.compliant && c.rules[id] === 'fail');
        assert.equal(rows.length, count);
        for (const row of rows) {
            const bytes = fixtures.get(row.file);
            assert.equal(await sha256(bytes), row.sha256, row.file);
            const [before] = bytes.toString('latin1').match(/\/Flags \d+/g);
            // Replace only the original FontDescriptor. Leave text, glyphs,
            // encoding, CIDToGIDMap and ToUnicode exactly as they were.
            const after = id === 'PDF-FONT-REPERTOIRE' && before === '/Flags 32' ? '/Flags 4' : '/Flags 32';
            await check(bytes, id, 'fail', row.file);
            await check(revised(bytes, [[11, before, after]]), id, 'pass', row.file);
        }
    }
});

test('Identical WMode values also have to be 0 or 1 under ISO 32000-1 Table 120', async () => {
    const name = 'font-cmap-out-of-range.pdf';
    const { bytes } = makePdfaFontCmapCases(xml).find(c => c.name === name);
    const source = bytes.toString('latin1');
    assert.equal(source.match(/\/WMode 2\b/g).length, 2);
    for (const [dictionary, stream, equality, range] of [
        [2, 2, 'pass', 'fail'], [1, 0, 'fail', 'pass'], [2, 0, 'fail', 'fail'],
        [0, 2, 'fail', 'fail'], [0, 0, 'pass', 'pass'], [1, 1, 'pass', 'pass'],
    ]) {
        const copy = source.replace(/\/WMode 2( def)?/g, (entry, def) => def
            ? '/WMode ' + stream + ' def' : '/WMode ' + dictionary);
        const report = await validatePdfA(Buffer.from(copy, 'latin1'), { profile: '3u' });
        const status = id => report.rules.find(rule => rule.id === id)?.status;
        assert.deepEqual([status('6.2.11.3.3-2'), status('PDF-CMAP-WMODE')], [equality, range],
            'dictionary ' + dictionary + ', stream ' + stream);
        assert.equal(report.status, equality === 'fail' || range === 'fail' ? 'invalid' : 'partial');
    }
});

test('Identity CIDSet covers every original GID, including CID 0 and unused CIDs', async () => {
    const cases = makePdfaFontSubsetCases(xml);
    for (const [suffix, missing] of [['used', 1], ['unused', 1], ['zero', 0]]) {
        const name = 'font-subset-cid-missing-' + suffix + '.pdf';
        const { bytes } = cases.find(c => c.name === name);
        // These three uncompressed fixtures have a single TrueType subset.
        // Inspect maxp independently of the worker and repair only one bit.
        assert.ok(bytes.includes('/CIDToGIDMap /Identity'));
        assert.ok(bytes.includes('/CIDSet 17 0 R'));
        const offset = id => {
            const object = bytes.lastIndexOf('\n' + id + ' 0 obj\n');
            assert.ok(object > 0);
            const stream = bytes.indexOf('\nstream\n', object);
            assert.ok(stream > object && stream < bytes.indexOf('\nendobj', object));
            return stream + 8;
        };
        const font = offset(13);
        const maxp = bytes.indexOf('maxp', font);
        assert.ok(maxp >= font + 12 && maxp < font + 12 + 16 * bytes.readUInt16BE(font + 4));
        assert.equal(bytes.readUInt16BE(font + bytes.readUInt32BE(maxp + 8) + 4), 3);
        const mask = offset(17);
        const repaired = Buffer.from(bytes);
        assert.equal(bytes[mask], 0xe0 ^ (0x80 >> missing));
        repaired[mask] |= 0x80 >> missing;
        await check(bytes, '6.2.11.4.2-2', 'fail', name);
        await check(repaired, '6.2.11.4.2-2', 'pass', name);
    }
});
