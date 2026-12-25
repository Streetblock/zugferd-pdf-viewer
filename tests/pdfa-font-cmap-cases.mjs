import { cidEncodingMap, makePdfaFontFixture, trueType } from './pdfa-font-cases.mjs';
import { withTrueTypeCmaps } from './pdfa-native-font-fixtures.mjs';

const wmode = '6.2.11.3.3-2';
const nonsymbolic = '6.2.11.6-1';
const na = 'not-applicable';

export function makePdfaFontCmapCases(xml) {
    const cases = [];
    function add(label, options, expect) {
        const bytes = makePdfaFontFixture(xml, { conformance: 'U', ...options });
        cases.push({ name: 'font-cmap-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u', expect });
    }
    const encoding = cidEncodingMap(undefined, '1 begincidchar\n<0001> 1\nendcidchar');
    function mode(label, stream, dictionary, status, options = {}, domain = 'pass') {
        add(label, {
            font: 'cid', cidEncoding: '16 0 R', cidEncodingDictionary: dictionary,
            cidEncodingCMap: encoding.replace('/CMapType 1 def', '/CMapType 1 def\n' + stream),
            ...options,
        }, { [wmode]: status, 'PDF-CMAP-WMODE': domain, [nonsymbolic]: na });
    }
    add('identity', { font: 'cid', cidEncoding: '/Identity-V' }, { [wmode]: na, [nonsymbolic]: na });
    mode('horizontal-default', '', '', 'pass');
    mode('horizontal-dictionary', '', '/WMode 0', 'pass');
    mode('horizontal-stream', '/WMode 0 def', '', 'pass');
    mode('vertical', '/WMode 1 def', '/WMode 1', 'pass', { compressed: true });
    mode('vertical-indirect', '/WMode 1 def', '/WMode 17 0 R', 'pass', { unicodeExtraObjects: [[17, '1']] });
    mode('vertical-dictionary', '', '/WMode 1', 'fail');
    mode('vertical-stream', '/WMode 1 def', '', 'fail');
    mode('opposite', '/WMode 0 def', '/WMode 1', 'fail', { compressed: true });
    mode('opposite-invisible', '/WMode 1 def', '/WMode 0', 'fail', { mode: 3 });
    mode('unused', '/WMode 1 def', '/WMode 0', na, { content: 'BT /F1 12 Tf ET' }, na);
    mode('comments', '% /WMode 1 def\n/Notice (/WMode 1 def) def', '', 'pass');
    // An unreadable reference is distinct from an omitted default. A
    // double or computed assignment is outside the static comparison.
    mode('unresolved', '/WMode 1 def', '/WMode 99 0 R', 'unknown', {}, 'unknown');
    mode('duplicate', '/WMode 1 def\n/WMode 0 def', '', 'unknown', {}, 'unknown');
    mode('dynamic', '/WMode 1 1 sub def', '', 'unknown', {}, 'unknown');
    mode('invalid-dictionary', '/WMode 0 def', '/WMode (0)', 'fail', {}, 'fail');
    // veraPDF compares equality only. ISO 32000-1, Table 120 requires 0 or 1.
    mode('out-of-range', '/WMode 2 def', '/WMode 2', 'pass', {}, 'fail');

    const symbol = { platform: 3, encoding: 0 };
    const mac = { platform: 1, encoding: 0, format: 0, mappings: [[32, 2], [65, 1]] };
    function ttf(label, variants, status, options = {}) {
        const bytes = withTrueTypeCmaps(trueType, variants);
        add(label, {
            font: 'simple', simpleProgram: { key: 'FontFile2', bytes, lengths: '/Length1 ' + bytes.length },
            ...options,
        }, { [nonsymbolic]: status, [wmode]: na });
    }
    ttf('windows', [{}], 'pass');
    ttf('mac', [mac], 'pass', { simpleEncoding: '/MacRomanEncoding' });
    ttf('symbol-and-unicode', [symbol, {}], 'pass', { compressed: true });
    ttf('symbol-only', [symbol], 'fail');
    // 6.2.11.6-1 concerns fonts used for rendering. The first invisible
    // occurrence must not suppress a later visible use of the same font.
    ttf('symbol-only-invisible', [symbol], na, { mode: 3 });
    ttf('symbol-only-later-visible', [symbol], 'fail', { content: 'BT /F1 12 Tf 3 Tr (A) Tj 0 Tr (A) Tj ET' });
    ttf('symbol-only-unused', [symbol], na, { content: 'q Q' });
    // Counting records alone would incorrectly pass this duplicate.
    ttf('symbol-duplicate', [symbol, symbol], 'fail');
    ttf('empty', [], 'fail');
    add('unembedded', { font: 'simple', simpleProgram: null },
        { [nonsymbolic]: na, [wmode]: na, '6.2.11.4.1-1': 'fail' });
    return cases;
}
