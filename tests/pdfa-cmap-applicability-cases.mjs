import { cidEncodingMap, makePdfaFontFixture } from './pdfa-font-cases.mjs';

export function makePdfaCmapApplicabilityCases(xml) {
    const id = '6.1.13-10';
    const cases = [];
    const encoding = cidEncodingMap(undefined, '1 begincidchar\n<0001> 1\nendcidchar');
    const embedded = { cidEncoding: '16 0 R', cidEncodingCMap: encoding };
    function add(label, options, applicability, count, status, reference = count === 0 ? 'not-applicable' : 'pass') {
        const bytes = makePdfaFontFixture(xml, { font: 'cid', conformance: 'U', ...options });
        cases.push({
            name: 'cmap-applicability-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u',
            applicability: { [id]: applicability }, referenceCounts: count === null ? null : { [id]: count },
            expect: { [id]: status ?? (applicability === 'not-applicable' ? applicability : 'unknown') },
            reference: count === null ? null : { [id]: reference },
        });
    }
    // /ToUnicode and /CIDToGIDMap can both be streams without an embedded /Encoding.
    add('identity', { mappedGlyph: 1 }, 'not-applicable', 0);
    add('named', { cidEncoding: '/UniJIS-UCS2-H' }, 'not-applicable', 0);
    add('unused', { ...embedded, content: 'BT /F1 12 Tf ET' }, 'not-applicable', 0);
    add('unused-form', { ...embedded, placement: 'unusedForm' }, 'not-applicable', 0);
    add('inherited', { ...embedded, placement: 'inherited', compressed: true }, 'applicable', 1, 'pass');
    add('form', { ...embedded, placement: 'form' }, 'applicable', 1, 'pass');
    add('invisible', { ...embedded, mode: 3 }, 'applicable', 1, 'pass');
    add('empty', { ...embedded, content: 'BT /F1 12 Tf () Tj ET' }, 'applicable', 1, 'pass');
    add('excessive-cid', { ...embedded, cidEncodingCMap: encoding.replace('<0001> 1', '<0001> 65536') }, 'applicable', 1, 'fail', 'fail');
    add('missing-resource', { ...embedded, missingResource: true }, 'unknown', 0);
    // Both malformed Encoding entries trigger a veraPDF exception before counting.
    add('unresolved', { cidEncoding: '99 0 R' }, 'unknown', null);
    add('invalid-encoding', { cidEncoding: '42' }, 'unknown', null);
    for (const [label, order] of [['first', ['F1', 'Bad']], ['last', ['Bad', 'F1']]]) {
        const content = order.map(key => 'BT /' + key + ' 12 Tf <0001> Tj ET').join(' ');
        add('known-' + label, { ...embedded, content }, 'applicable', 1);
    }
    return cases;
}
