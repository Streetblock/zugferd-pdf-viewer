import { cidEncodingMap, makePdfaFontFixture } from './pdfa-font-cases.mjs';

const id = '6.1.13-10';
const single = (cid, code = '0001') => `1 begincidchar\n<${code}> ${cid}\nendcidchar`;
const range = (cid, low = '0001', high = '0003') => `1 begincidrange\n<${low}> <${high}> ${cid}\nendcidrange`;
const local = sections => cidEncodingMap(undefined, sections);
const child = (sections, parentName = 'Base') => cidEncodingMap('', sections, { parentName });
const show = (code, font = 'F1') => `BT /${font} 12 Tf <${code}> Tj ET`;
const wide = '1 begincodespacerange\n<80000000> <FFFFFFFF>\nendcodespacerange';

function encodingStream(body, name, extra = '') {
    return `<< /Type /CMap /CMapName /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>
        /Length ${body.length} ${extra} >>\nstream\n${body}\nendstream`;
}

function fixture(xml, label, body, expected, options = {}) {
    const bytes = makePdfaFontFixture(xml, {
        font: 'cid', conformance: 'U', cidEncoding: '16 0 R', cidEncodingCMap: body, ...options,
    });
    return { name: 'cid-limit-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u',
        expect: { [id]: expected } };
}

export function makePdfaCidLimitCases(xml) {
    const cases = [];
    function add(label, body, expected, reference = expected, options = {}, count = 1) {
        cases.push({ ...fixture(xml, label, body, expected, options),
            reference: { [id]: reference }, referenceCounts: { [id]: count } });
    }

    // Test every declared destination, even when the code is never shown or is later remapped.
    add('char-zero', local(single(0)), 'pass');
    add('char-max', local(single(65535)), 'pass');
    add('char-over', local(single(65536)), 'fail');
    add('char-unused-over', local('2 begincidchar\n<0001> 1\n<0002> 65536\nendcidchar'), 'fail');
    add('char-earlier-over', local('2 begincidchar\n<0002> 65536\n<0001> 1\nendcidchar'), 'fail');
    add('char-overridden-over', local(single(65536) + '\n' + single(1)), 'fail');
    add('char-comment', local(single(1) + '\n% 1 begincidchar <0002> 65536 endcidchar'), 'pass');
    add('char-literal', local('/Other (1 begincidchar <0001> 65536 endcidchar) def\n' + single(1)), 'pass');
    add('char-leading-zeros', local(single('00065535')), 'pass');
    add('char-plus-max', local(single('+65535')), 'pass');
    add('char-plus-over', local(single('+65536')), 'fail');
    add('char-radix-max', local(single('16#FFFF')), 'pass');
    add('char-radix-over', local(single('16#10000')), 'fail');
    add('char-large', local(single(2147483647)), 'fail');
    // Neither the literal CID nor the last CID in a range may wrap at 32 bits.
    add('char-overflow', local(single('4294967297')), 'fail', 'pass');
    add('range-overflow', local(range(2147483647)), 'fail', 'pass');

    add('range-max', local(range(65533)), 'pass');
    add('range-over', local(range(65534)), 'fail');
    add('range-single-max', local(range(65535, '0001', '0001')), 'pass');
    add('range-start-over', local(range(65536, '0001', '0001')), 'fail');
    add('range-unused-over', local(single(1) + '\n' + range(65535, '0020', '0021')), 'fail');
    add('range-then-override', local(range(65534) + '\n' + single(1, '0003')), 'fail');
    // PDF Association issue 838: numeric and bytewise enumeration can disagree.
    // The local verdict stays open only if that distinction changes the result.
    add('range-rectangle-safe', local(range(1, '0101', '0202')), 'pass', 'pass', { content: show('0101') });
    add('range-rectangle-max', local(range(65532, '0101', '0202')), 'unknown', 'fail', { content: show('0101') });
    add('range-rectangle-over', local(range(65533, '0101', '0202')), 'fail', 'fail', { content: show('0101') });
    add('range-rectangle-wide', local(range(65500, '0110', '0220')), 'unknown', 'fail', { content: show('0110') });
    add('range-byte-reversal', local(range(65534, '01FE', '0201')), 'unknown', 'fail', { content: show('01FE') });

    // notdefrange supplies one fallback CID across its entire source interval.
    add('notdefchar-max', local(single(1) + '\n1 beginnotdefchar\n<0002> 65535\nendnotdefchar'), 'pass');
    add('notdefchar-over', local(single(1) + '\n1 beginnotdefchar\n<0002> 65536\nendnotdefchar'), 'fail', 'pass');
    add('notdefrange-max', local(single(1) + '\n1 beginnotdefrange\n<0002> <0004> 65535\nendnotdefrange'), 'pass');
    add('notdefrange-over', local(single(1) + '\n1 beginnotdefrange\n<0002> <0004> 65536\nendnotdefrange'), 'fail', 'pass');

    // The four-byte input code is not itself a CID.
    add('high-code', cidEncodingMap(wide, single(1, 'FFFFFFFE')), 'pass', 'pass', { content: show('FFFFFFFE') });
    add('high-range-max', cidEncodingMap(wide, range(65534, 'FFFFFFFE', 'FFFFFFFF')), 'pass', 'pass', { content: show('FFFFFFFE') });
    add('high-range-over', cidEncodingMap(wide, range(65535, 'FFFFFFFE', 'FFFFFFFF')), 'fail', 'fail', { content: show('FFFFFFFE') });
    add('compressed', local(range(65533)), 'pass', 'pass', { compressed: true });
    add('compressed-over', local(range(65534)), 'fail', 'fail', { compressed: true });
    add('form-invisible-over', local(single(65536)), 'fail', 'fail', { mode: 3, placement: 'form' });
    add('unused-form-over', local(single(65536)), 'not-applicable', 'not-applicable', { placement: 'unusedForm' }, 0);
    add('unshown-over', local(single(65536)), 'not-applicable', 'not-applicable', { content: 'BT /F1 12 Tf ET' }, 0);

    // Independent Type 0 fonts share a descendant but have different Encoding streams.
    for (const [label, order] of [['first', ['F2', 'F1']], ['last', ['F1', 'F2']]]) {
        const content = order.map(font => show('0001', font)).join(' ');
        const missing = order.map(font => show('0001', font === 'F2' ? 'F1' : 'Bad')).join(' ');
        add('two-fonts-over-' + label, local(single(1)), 'fail', 'fail', {
            content,
            unicodeExtraObjects: [
                [3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 8 0 R /Resources << /Font << /F1 9 0 R /F2 17 0 R >> >> >>'],
                [17, '<< /Type /Font /Subtype /Type0 /BaseFont /PdfaTest /Encoding 18 0 R /DescendantFonts [10 0 R] /ToUnicode 15 0 R >>'],
                [18, encodingStream(cidEncodingMap(undefined, single(65536), { name: 'Second' }), 'Second')],
            ],
        }, 2);
        add('missing-resource-over-' + label, local(single(65536)), 'fail', 'fail', { content: missing });
    }

    // veraPDF checks both the derived CMap and the embedded parent separately.
    function inherit(label, sections, parent, expected) {
        add(label, child(sections), expected, expected, {
            cidEncodingDictionary: '/UseCMap 17 0 R',
            unicodeExtraObjects: [[17, encodingStream(cidEncodingMap(undefined, parent, { name: 'Base' }), 'Base')]],
        }, 2);
    }
    inherit('parent-max', single(1), single(65535, '0002'), 'pass');
    inherit('parent-over', single(1), single(65536, '0002'), 'fail');
    inherit('parent-overridden-over', single(1), single(65536), 'fail');
    inherit('parent-range-over', single(1), range(65535, '0002', '0003'), 'fail');
    inherit('child-over', single(65536), single(1), 'fail');
    add('grandparent-over', child(single(1)), 'fail', 'fail', {
        cidEncodingDictionary: '/UseCMap 17 0 R',
        unicodeExtraObjects: [
            [17, encodingStream(cidEncodingMap('', single(2, '0002'), { name: 'Base', parentName: 'Root' }), 'Base', '/UseCMap 18 0 R')],
            [18, encodingStream(cidEncodingMap(undefined, single(65536, '0003'), { name: 'Root' }), 'Root')],
        ],
    }, 3);
    add('named-parent-max', child(single(65535), 'Identity-H'), 'pass', 'pass', { cidEncodingDictionary: '/UseCMap /Identity-H' });
    add('named-parent-over', child(single(65536), 'Identity-H'), 'fail', 'fail', { cidEncodingDictionary: '/UseCMap /Identity-H' });
    add('mismatched-parent', child(single(1), 'Identity-V'), 'unknown', 'pass', { cidEncodingDictionary: '/UseCMap /Identity-H' });
    add('missing-parent', child(single(1)), 'unknown', 'pass');
    const damaged = { cidEncodingDictionary: '/UseCMap 17 0 R', unicodeExtraObjects: [[17, encodingStream('broken', 'Base')]] };
    add('damaged-parent', child(single(1)), 'unknown', 'pass', damaged, 2);
    add('damaged-parent-over', child(single(65536)), 'fail', 'fail', damaged, 2);

    add('bad-filter', local(single(65536)), 'unknown', 'pass', { cidEncodingDictionary: '/Filter /Unknown' });
    add('bad-decode-parms', local(single(1)), 'unknown', 'pass', { cidEncodingDictionary: '/DecodeParms 42', compressed: true });
    add('invalid-body', 'broken', 'unknown', 'pass');
    add('no-endcmap', local(single(1)).replace('endcmap', ''), 'unknown', 'pass');
    add('bad-count', local(single(1).replace('1 begin', '2 begin')), 'unknown', 'pass');
    add('bad-count-over', local(single(65536).replace('1 begin', '2 begin')), 'unknown', 'pass');
    add('over-before-damage', local(single(65536) + '\n1 begincidchar\n<0002> 1'), 'fail');
    add('negative', local(single(-1)), 'unknown', 'pass');
    add('fraction', local(single('65535.5')), 'unknown', 'pass');
    add('reversed', local(range(1, '0002', '0001')), 'unknown', 'pass');
    add('mismatched-width', local(range(1, '01', '0002')), 'unknown', 'pass');
    add('outside-codespace', local(single(1, '01')), 'unknown', 'pass');
    add('outside-codespace-over', local(single(65536, '01')), 'fail');
    return cases;
}

// Both cases trigger an exception before veraPDF 1.30.2 can issue a verdict.
// Keep them in the viewer suite and out of the rule-pair comparison.
export function makePdfaCidLimitExceptionCases(xml) {
    return [
        fixture(xml, 'high-code-all-ones', cidEncodingMap(wide, single(1, 'FFFFFFFF')), 'pass', { content: show('FFFFFFFF') }),
        fixture(xml, 'unresolved-parent', child(single(1)), 'unknown', { cidEncodingDictionary: '/UseCMap 99 0 R' }),
    ];
}
