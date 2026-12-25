import { makePdfaFontFixture } from './pdfa-font-cases.mjs';
import { makeNativeType1 } from './pdfa-native-font-fixtures.mjs';

export function makePdfaType1WidthCases(xml) {
    const cases = [];
    function add(label, status, metrics, program = {}, pdf = {}) {
        const { charstrings, ...rest } = program;
        const type1 = makeNativeType1({ charstrings: { A: [...metrics, 'endchar'], ...charstrings }, ...rest });
        const bytes = makePdfaFontFixture(xml, {
            font: 'simple', conformance: 'U', simpleSubtype: 'Type1', simpleEncoding: null,
            simpleProgram: { key: 'FontFile', ...type1 }, ...pdf,
        });
        cases.push({ name: 'width-type1-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u',
            expect: { '6.2.11.5-1': status } });
    }
    const hsbw = width => [17, width, 'hsbw'];
    const sbw = (wx, wy = 0) => [17, 13, wx, wy, 'sbw'];
    add('exact', 'pass', hsbw(600));
    add('lower-bound', 'pass', hsbw(599));
    add('upper-bound', 'pass', hsbw(601));
    add('too-narrow', 'fail', hsbw(598));
    add('too-wide', 'fail', hsbw(602), {}, { compressed: true });
    add('sbw-exact', 'pass', sbw(600));
    add('sbw-too-wide', 'fail', sbw(602));
    add('unused', 'pass', hsbw(600), { charstrings: { space: [...hsbw(650), 'endchar'] } });
    add('invisible', 'not-applicable', hsbw(602), {}, { mode: 3 });
    add('first-invisible', 'fail', hsbw(602), {}, { content: 'BT /F1 12 Tf 3 Tr (A) Tj 0 Tr (A) Tj ET' });
    add('via-subroutine', 'fail', [0, 'callsubr'], { subrs: [[...hsbw(602), 'return']] });
    add('no-bounds', 'fail', hsbw(602), { fontBBox: [0, 0, 0, 0] });
    // The width is the transformed displacement, independently of the
    // sidebearings and independently of the translation in the matrix.
    const scaled = { fontMatrix: [0.002, 0, 0, 0.002, 10, 12] };
    add('matrix-scale', 'pass', hsbw(300), scaled);
    add('matrix-mismatch', 'fail', hsbw(600), scaled);
    // Keep an unrepresentable two-dimensional advance and a singular
    // matrix open. veraPDF 1.30.2 compares 590 and 0 respectively.
    add('matrix-shear', 'unknown', sbw(590, 20), { fontMatrix: [0.001, 0, 0.0005, 0.001, 0, 0] });
    add('singular-matrix', 'unknown', hsbw(600), { fontMatrix: [0, 0, 0, 0.001, 0, 0] });
    // 601/3 is inexact in binary64. After scaling, its enclosure straddles
    // the inclusive one-unit boundary. No rounding to a passing result.
    add('inexact-quotient', 'unknown', [17, 601, 3, 'div', 'hsbw'],
        { fontMatrix: [0.003, 0, 0, 0.003, 0, 0] });
    return cases;
}
