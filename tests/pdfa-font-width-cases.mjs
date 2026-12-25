import { makePdfaFontFixture, trueType } from './pdfa-font-cases.mjs';
import { revised } from './pdfa-font-dictionary-cases.mjs';
import { withTrueTypeWidths } from './pdfa-native-font-fixtures.mjs';

export function makePdfaFontWidthCases(xml) {
    const cases = [];
    function add(label, status, options, changes = [], extra = []) {
        const base = makePdfaFontFixture(xml, { conformance: 'U', ...options });
        const bytes = changes.length || extra.length ? revised(base, changes, extra) : base;
        cases.push({ name: 'font-width-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u',
            expect: { '6.2.11.5-1': status } });
    }
    const simple = { font: 'simple' };
    const width = value => [[9, '[600]', '[' + value + ']']];
    for (const [label, value, status] of [
        ['equal', 600, 'pass'], ['negative-limit', 599, 'pass'], ['positive-limit', 601, 'pass'],
        ['narrow', 598, 'fail'], ['wide', 602, 'fail'], ['fraction', 601.25, 'fail'],
    ]) add(label, status, simple, width(value));
    add('indirect', 'fail', simple, width('17 0 R'), [[17, '602']]);
    add('broken-reference', 'unknown', simple, width('99 0 R'));
    add('only-invisible', 'not-applicable', { ...simple, mode: 3 }, width(605));
    add('invisible-then-shown', 'fail', { ...simple, content: 'BT /F1 9 Tf 3 Tr (A) Tj 0 Tr (A) Tj ET' }, width(605));
    add('form', 'fail', { ...simple, placement: 'form', compressed: true }, width(602));
    add('unused', 'not-applicable', { ...simple, placement: 'unusedForm' }, width(602));
    const otherCode = [[9, '/FirstChar 65 /LastChar 65', '/FirstChar 32 /LastChar 32']];
    add('missingwidth', 'pass', simple, [...otherCode, [11, '/Flags 32', '/Flags 32 /MissingWidth 600']]);
    add('missingwidth-default', 'fail', simple, otherCode);
    const cid = { font: 'cid' };
    const widths = value => [[10, '/DW 600', value]];
    add('cid-default', 'fail', cid, widths(''));
    add('cid-default-explicit', 'pass', cid);
    add('cid-range', 'fail', cid, widths('/W [0 2 610]'));
    add('cid-list', 'pass', cid, widths('/W [0 [500 600 700]]'));
    add('cid-unused-width', 'pass', cid, widths('/W [0 [500] 1 1 600 2 [700]]'));
    add('cid-second-glyph', 'fail', { ...cid, content: 'BT /F1 12 Tf [<0001> -10 <0002>] TJ ET' },
        widths('/W [1 [600 605]]'));
    add('cid-indirect', 'fail', cid, widths('/W 17 0 R'), [[17, '[1 18 0 R]'], [18, '[19 0 R]'], [19, '598']]);
    add('cid-overlap', 'unknown', cid, widths('/W [1 2 602 1 [600]]'));
    add('cid-incomplete', 'unknown', cid, widths('/W [1 2]'));
    add('cid-unreadable', 'unknown', cid, widths('/DW 600 /W 99 0 R'));
    const remapped = { ...cid, mappedGlyph: 2, compressed: true,
        cidProgram: withTrueTypeWidths(trueType, { advances: [300, 450, 600] }) };
    add('cid-remapped', 'pass', remapped, widths('/W [1 [600 450]]'));
    add('cid-remapped-wrong', 'fail', remapped, widths('/W [1 [450 600]]'));
    add('cid-last-metric', 'pass', { ...remapped, cidProgram: withTrueTypeWidths(trueType, { advances: [300, 600] }) });
    add('cid-broken-metrics', 'unknown', { ...remapped,
        cidProgram: withTrueTypeWidths(trueType, { advances: [300, 600], truncated: true }) });
    const fractional = { ...cid, cidProgram: withTrueTypeWidths(trueType, { advances: [300, 1025], units: 2048 }) };
    add('cid-scaled', 'pass', fractional, widths('/DW 501'));
    add('cid-scaled-unrounded', 'fail', fractional, widths('/DW 499.25'));
    const type3 = { font: 'type3' };
    add('type3-d1', 'pass', type3);
    add('type3-d1-wrong', 'fail', type3, width(698));
    const proc = prefix => [[12, '600 0 0 0 520 700 d1', prefix.padEnd(20)]];
    add('type3-d0', 'pass', type3, proc('600 0 d0'));
    add('type3-d0-wrong', 'fail', type3, proc('700 0 d0'));
    add('type3-undetermined', 'unknown', type3, proc('0 0 m'));
    return cases;
}
