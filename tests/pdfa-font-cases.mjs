import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makePdf, xmpFor } from './pdf-fixtures.mjs';
import {
    makeNamelessCidTrueType, makeNativeOpenTypeCff, makeNativeType1, makeNativeType1C, withTrueTypeCmaps,
} from './pdfa-native-font-fixtures.mjs';

// Original test font drawn for this suite with FontTools FontBuilder.
// 1000 UPEM, glyph order [.notdef, A, space]. Glyph 0 is a box, glyph 1
// is a triangle, and glyph 2 has an intentionally empty outline. Advances
// are 600, with cmap 32 -> space and 65 -> A. No third-party font data.
const trueType = Buffer.from([
    'AAEAAAAKAIAAAwAgT1MvMkUARDUAAAEoAAAAYGNtYXAAdQBbAAABkAAAADxnbHlmPy5VuQAAAdQAAAAwaGVhZBWB',
    'ZpwAAACsAAAANmhoZWEFKgHiAAAA5AAAACRobXR4AoAAAAAAAYgAAAAIbG9jYQAYACQAAAHMAAAACG1heHAABQAG',
    'AAABCAAAACBuYW1l93LolgAAAgQAAACxcG9zdAApAAMAAAK4AAAAKAABAAAAAQAAcojEtF8PPPUAAwPoAAAAANox',
    'kYAAAAAA2jGRgAAAAAACCAK8AAAAAwACAAAAAAAAAAEAAAMg/zgAAAJYAAAAUAIIAAEAAAAAAAAAAAAAAAAAAAAB',
    'AAEAAAADAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwJYAZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAPz8/PwAAACAAQQMg/zgAAAMgAMgAAAAAAAAAAAAAAAAAAAAgAAACWAAA',
    'ACgAAAAAAAIAAAADAAAAFAADAAEAAAAUAAQAKAAAAAYABAABAAIAIABB//8AAAAgAEH////i/8AAAQAAAAAAAAAA',
    'AAwAGAAYAAEAAAAAAfQCvAADAAAxESERAfQCvP1EAAEAKAAAAggCvAACAAAzExMo8PACvP1EAAAACABmAAEAAAAA',
    'AAEACgAAAAEAAAAAAAIABwAKAAEAAAAAAAQACgAAAAEAAAAAAAYACAARAAMAAQQJAAEAFAAZAAMAAQQJAAIADgAt',
    'AAMAAQQJAAQAFAAZAAMAAQQJAAYAEAA7UERGL0EgVGVzdFJlZ3VsYXJQZGZhVGVzdABQAEQARgAvAEEAIABUAGUA',
    'cwB0AFIAZQBnAHUAbABhAHIAUABkAGYAYQBUAGUAcwB0AAAAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'AAAAAwAAACQAAw==',
].join(''), 'base64');
assert.equal(trueType.length, 736, 'Synthetic TrueType fixture must retain its original bytes.');

const standardFont = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';

function stream(data, entries = '', compressed = false) {
    const bytes = Buffer.from(data);
    const payload = compressed ? deflateSync(bytes) : bytes;
    const filter = compressed ? ' /Filter /FlateDecode' : '';
    return `<< /Length ${payload.length} ${entries}${filter} >>\nstream\n${payload.toString('latin1')}\nendstream`;
}

const identityCodespace = '1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange';

function cidToUnicode(sections, { name = 'PdfaTest-UCS', parentName, codespace = identityCodespace } = {}) {
    return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /${name} def
/CMapType 2 def
${parentName ? `/${parentName} usecmap\n` : ''}${codespace}
${sections}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

function addCidFont(entries, {
    mappedGlyph, mappedCidGlyphs, compressed, unicodeMappings, unicodeCMap, unicodeDictionary, unicodeExtraObjects,
    cidEncoding, cidSystemInfo, cidFlags, cidProgram, cidSet,
}) {
    const mappings = unicodeMappings === undefined
        ? [['0001', mappedGlyph === 2 ? '0020' : '0041'], ['0002', '0020'], ['0003', '0042']]
        : unicodeMappings;
    const characters = mappings?.map(([code, value]) => `<${code}> <${value}>`).join('\n');
    const map = unicodeCMap ?? (mappings === null ? null : cidToUnicode(`${mappings.length} beginbfchar\n${characters}\nendbfchar`));
    const toUnicode = map === null ? '' : ' /ToUnicode 15 0 R';
    const glyphMap = mappedGlyph === undefined ? mappedCidGlyphs : [[1, mappedGlyph]];
    entries.set(9, `<< /Type /Font /Subtype /Type0 /BaseFont /PdfaTest /Encoding ${cidEncoding} /DescendantFonts [10 0 R]${toUnicode} >>`);
    entries.set(10, '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /PdfaTest '
        + `${cidSystemInfo} /FontDescriptor 11 0 R /DW 600 /CIDToGIDMap ${glyphMap ? '12 0 R' : '/Identity'} >>`);
    entries.set(11, `<< /Type /FontDescriptor /FontName /PdfaTest /Flags ${cidFlags} /FontBBox [0 0 520 700] `
        + '/ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 13 0 R'
        + (cidSet ? ' /CIDSet 17 0 R' : '') + ' >>');
    if (cidSet) {
        const bits = Buffer.alloc((Math.max(...cidSet) >> 3) + 1);
        for (const cid of cidSet) bits[cid >> 3] |= 0x80 >> (cid & 7);
        entries.set(17, stream(bits, '', compressed));
    }
    if (glyphMap) {
        const mapping = Buffer.alloc((Math.max(...glyphMap.map(([cid]) => cid)) + 1) * 2);
        for (const [cid, glyph] of glyphMap) mapping.writeUInt16BE(glyph, cid * 2);
        entries.set(12, stream(mapping, '', compressed));
    }
    entries.set(13, stream(cidProgram, '/Length1 ' + cidProgram.length, compressed));
    if (map !== null) entries.set(15, stream(map, unicodeDictionary, compressed));
    for (const [number, object] of unicodeExtraObjects) entries.set(number, object);
}

function adobeCidSystemInfo(ordering = 'Identity', supplement = 0) {
    return `/CIDSystemInfo << /Registry (Adobe) /Ordering (${ordering}) /Supplement ${supplement} >>`;
}

// Reuse the established invoice fixture and declare the requested XMP conformance level.
// The page, fonts and streams are introduced by a real incremental revision.
export function makePdfaFontFixture(xml, {
    invoiceMime,
    font = 'standard',
    mode = 0,
    cid = 1,
    mappedGlyph,
    mappedCidGlyphs,
    missingCharProc = false,
    placement = 'page',
    compressed = false,
    missingResource = false,
    content,
    conformance = 'B',
    unicodeMappings,
    unicodeCMap,
    unicodeDictionary = '',
    unicodeExtraObjects = [],
    cidEncoding = '/Identity-H',
    cidEncodingCMap,
    cidEncodingDictionary = '',
    cidSystemInfo = adobeCidSystemInfo(),
    cidEncodingSystemInfo = adobeCidSystemInfo(),
    cidFlags = 4,
    cidProgram = trueType,
    cidSet,
    simpleEncoding = '/WinAnsiEncoding',
    simpleCode = 65,
    simpleFlags = 32,
    simpleSubtype = 'TrueType',
    simpleProgram = { bytes: trueType, lengths: '/Length1 ' + trueType.length, key: 'FontFile2' },
    type3Glyph = 'A',
    type3Code = 65,
    type3Encoding = `<< /Type /Encoding /Differences [${type3Code} /${type3Glyph}] >>`,
} = {}) {
    const simpleTextCode = font === 'type3' ? type3Code : simpleCode;
    const glyph = font === 'cid' ? `<${cid.toString(16).padStart(4, '0')}>`
        : simpleTextCode !== 65 ? `<${simpleTextCode.toString(16).padStart(2, '0')}>` : '(A)';
    const text = content ?? `BT /F1 12 Tf ${mode ? mode + ' Tr ' : ''}20 100 Td ${glyph} Tj ET`;
    const gray = '/ColorSpace << /DefaultGray [/CalGray << /WhitePoint [0.95047 1 1.08883] >>] >>';
    const resources = `<< /Font << /F1 ${missingResource ? 99 : 9} 0 R >> ${gray} >>`;
    let pageResources = '/Resources ' + resources;
    const entries = new Map();
    if (placement === 'inherited') {
        entries.set(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources ' + resources + ' >>');
        pageResources = '';
    }
    if (placement === 'form' || placement === 'unusedForm') {
        // Different fonts share the resource key F1 in two separate scopes.
        entries.set(14, stream(text, '/Type /XObject /Subtype /Form /BBox [0 0 200 200] /Resources ' + resources, compressed));
        entries.set(16, standardFont);
        pageResources = '/Resources << /Font << /F1 16 0 R >> /XObject << /Fm 14 0 R >> ' + gray + ' >>';
    }
    entries.set(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 8 0 R ' + pageResources + ' >>');
    const pageContents = placement === 'form' ? 'q /Fm Do Q' : placement === 'unusedForm' ? 'q Q' : text;
    entries.set(8, stream(pageContents, '', compressed));
    if (font === 'cid') {
        addCidFont(entries, {
            mappedGlyph, mappedCidGlyphs, compressed, unicodeMappings, unicodeCMap, unicodeDictionary,
            unicodeExtraObjects, cidEncoding, cidSystemInfo, cidFlags, cidProgram, cidSet,
        });
        if (cidEncodingCMap) {
            entries.set(16, stream(cidEncodingCMap, '/Type /CMap /CMapName /PdfaEncoding '
                + cidEncodingSystemInfo
                + (cidEncodingDictionary ? ' ' + cidEncodingDictionary : ''), compressed));
        }
    } else if (font === 'type3') {
        const toUnicode = unicodeCMap ? ' /ToUnicode 15 0 R' : '';
        entries.set(9, '<< /Type /Font /Subtype /Type3 /Name /PdfaTest3 /FontBBox [0 0 520 700] '
            + `/FontMatrix [0.001 0 0 0.001 0 0] /Encoding ${type3Encoding} `
            + `/FirstChar ${type3Code} /LastChar ${type3Code} /Widths [600] /Resources << >> /CharProcs << `
            + (missingCharProc ? '' : `/${type3Glyph} 12 0 R`) + ' >>' + toUnicode + ' >>');
        if (!missingCharProc) entries.set(12, stream('600 0 0 0 520 700 d1 0 0 520 700 re f'));
        if (unicodeCMap) entries.set(15, stream(unicodeCMap, unicodeDictionary, compressed));
    } else if (font === 'simple') {
        const toUnicode = unicodeCMap ? ' /ToUnicode 15 0 R' : '';
        const encoding = simpleEncoding ? ` /Encoding ${simpleEncoding}` : '';
        const fontFile = simpleProgram ? ` /${simpleProgram.key} 13 0 R` : '';
        entries.set(9, `<< /Type /Font /Subtype /${simpleSubtype} /BaseFont /PdfaTest${encoding} `
            + `/FirstChar ${simpleCode} /LastChar ${simpleCode} /Widths [600] /FontDescriptor 11 0 R` + toUnicode + ' >>');
        const flags = simpleFlags === null ? '' : ' /Flags ' + simpleFlags;
        entries.set(11, `<< /Type /FontDescriptor /FontName /PdfaTest${flags} /FontBBox [0 0 520 700] `
            + '/ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80' + fontFile + ' >>');
        if (simpleProgram) entries.set(13, stream(simpleProgram.bytes, simpleProgram.lengths, compressed));
        if (unicodeCMap) entries.set(15, stream(unicodeCMap, unicodeDictionary, compressed));
    } else {
        entries.set(9, standardFont);
    }
    const xmp = xmpFor().replace('pdfaid:conformance="B"', `pdfaid:conformance="${conformance}"`);
    return appendPdfRevision(makePdf(xml, { xmp, mime: invoiceMime }), entries);
}

export function makePdfaUnicodeCases(xml) {
    const cases = [
        ['complete ToUnicode map', 'cid-3u.pdf', undefined, 'pass'],
        ['ToUnicode excludes a used code', 'cid-missing-used-code.pdf', [['0002', '0020'], ['0003', '0042']], 'fail'],
        ['no ToUnicode map', 'cid-no-mapping.pdf', null, 'fail'],
        ['ToUnicode excludes an unused code', 'cid-missing-unused-code.pdf', [['0001', '0041'], ['0003', '0042']], 'pass'],
    ];
    return cases.map(([name, file, unicodeMappings, status]) => ({
        name,
        file,
        bytes: makePdfaFontFixture(xml, { font: 'cid', conformance: 'U', unicodeMappings }),
        expect: { '6.2.11.4.1-1': 'pass', '6.2.11.4.1-2': 'pass', '6.2.11.7.2-1': status },
    }));
}

export function makePdfaUnicodeRangeCases(xml) {
    const cases = [
        ['sequential ToUnicode range maps the used code', 'cid-bfrange-sequential.pdf', '<0000> <0001> <0040>', '0001', 'pass'],
        ['ToUnicode range array maps both used codes', 'cid-bfrange-array.pdf', '<0000> <0002> [<0040> <0041> <0020>]', '00010002', 'pass'],
        ['ToUnicode range excludes a used code', 'cid-bfrange-missing-used-code.pdf', '<0002> <0003> <0041>', '0001', 'fail'],
    ];
    return cases.map(([name, file, range, text, status]) => ({
        name,
        file,
        bytes: makePdfaFontFixture(xml, {
            font: 'cid', conformance: 'U', content: `BT /F1 12 Tf 20 100 Td <${text}> Tj ET`,
            unicodeCMap: cidToUnicode(`1 beginbfrange\n${range}\nendbfrange`),
        }),
        expect: { '6.2.11.4.1-1': 'pass', '6.2.11.4.1-2': 'pass', '6.2.11.7.2-1': status },
    }));
}

export function makePdfaUnicodeValueCases(xml) {
    const cases = [
        ['used code maps to U+0000', 'cid-unicode-null.pdf', { unicodeMappings: [['0001', '0000']] }, 'fail'],
        ['used code maps to U+FEFF', 'cid-unicode-bom.pdf', { unicodeMappings: [['0001', 'FEFF']] }, 'fail'],
        ['used code maps to U+FFFE', 'cid-unicode-fffe.pdf', { unicodeMappings: [['0001', 'FFFE']] }, 'fail'],
        ['used Unicode sequence contains U+FEFF', 'cid-unicode-mixed-value.pdf', { unicodeMappings: [['0001', '0041FEFF']] }, 'fail'],
        ['unused code maps to U+0000', 'cid-unicode-unused-forbidden.pdf', { unicodeMappings: [['0001', '0041'], ['0002', '0000']] }, 'pass'],
        ['used code maps to a valid supplementary code point', 'cid-unicode-supplementary.pdf', { unicodeMappings: [['0001', 'D83DDE00']] }, 'pass'],
        ['sequential ToUnicode range increments to U+FEFF', 'cid-bfrange-sequential-forbidden.pdf', {
            unicodeCMap: cidToUnicode('1 beginbfrange\n<0000> <0001> <FEFE>\nendbfrange'),
        }, 'fail'],
        ['ToUnicode range array maps a used code to U+FFFE', 'cid-bfrange-array-forbidden.pdf', {
            unicodeCMap: cidToUnicode('1 beginbfrange\n<0000> <0001> [<0040> <FFFE>]\nendbfrange'),
        }, 'fail'],
    ];
    return cases.map(([name, file, options, status]) => ({
        name,
        file,
        bytes: makePdfaFontFixture(xml, { font: 'cid', conformance: 'U', ...options }),
        expect: { '6.2.11.7.2-1': 'pass', '6.2.11.7.2-2': status },
    }));
}

const unicodeCoverageRule = '6.2.11.7.2-1';
const unicodeValueRule = '6.2.11.7.2-2';

function bfchar(...rows) {
    return `${rows.length} beginbfchar\n${rows.join('\n')}\nendbfchar`;
}

function bfrange(...rows) {
    return `${rows.length} beginbfrange\n${rows.join('\n')}\nendbfrange`;
}

const simpleCodespace = '1 begincodespacerange\n<00> <FF>\nendcodespacerange';

export function simpleUnicodeMap(...rows) {
    return cidToUnicode(bfchar(...rows), { codespace: simpleCodespace });
}
const variableCodespace = '2 begincodespacerange\n<01> <7F>\n<0000> <00FF>\nendcodespacerange';
const longCodespace = '1 begincodespacerange\n<80000000> <FFFFFFFF>\nendcodespacerange';

function cidEncodingMap(codespace, sections, names) {
    return cidToUnicode(sections, { name: 'PdfaEncoding', codespace, ...names })
        .replace('/Ordering (UCS)', '/Ordering (Identity)')
        .replace('/CMapType 2', '/CMapType 1');
}

export { cidEncodingMap, trueType };

function makeEncodingCases(xml) {
    const simpleMap = simpleUnicodeMap;
    const variableEncoding = cidEncodingMap(variableCodespace, '2 begincidchar\n<01> 1\n<0001> 2\nendcidchar');
    const distinctCodespace = '2 begincodespacerange\n<00> <7F>\n<8100> <81FF>\nendcodespacerange';
    const distinctEncoding = cidEncodingMap(distinctCodespace, '2 begincidchar\n<41> 1\n<8101> 2\nendcidchar');
    const variable = (text, ...rows) => ({
        font: 'cid', cidEncoding: '16 0 R', cidEncodingCMap: variableEncoding,
        content: `BT /F1 12 Tf <${text}> Tj ET`,
        unicodeCMap: cidToUnicode(bfchar(...rows), { codespace: variableCodespace }),
    });
    const distinct = (text, ...rows) => ({
        font: 'cid', cidEncoding: '16 0 R', cidEncodingCMap: distinctEncoding, compressed: true,
        content: `BT /F1 12 Tf <${text}> Tj ET`,
        unicodeCMap: cidToUnicode(bfchar(...rows), { codespace: distinctCodespace }),
    });
    const threeByteCodespace = '1 begincodespacerange\n<820000> <82FFFF>\nendcodespacerange';
    const threeByteParent = cidEncodingMap(threeByteCodespace, '1 begincidchar\n<820001> 1\nendcidchar',
        { name: 'PdfaEncodingParent' });
    const inheritedEncoding = parent => ({
        font: 'cid', cidEncoding: '16 0 R', cidEncodingDictionary: `/UseCMap ${parent}`,
        cidEncodingCMap: cidEncodingMap('', '1 begincidchar\n<820002> 2\nendcidchar',
            { parentName: 'PdfaEncodingParent' }),
        unicodeExtraObjects: [[17, stream(threeByteParent, '/Type /CMap /CMapName /PdfaEncodingParent '
            + '/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>')]],
        content: 'BT /F1 12 Tf <820001820002> Tj ET',
        unicodeCMap: cidToUnicode(bfchar('<820001> <0041>', '<820002> <0020>'), { codespace: threeByteCodespace }),
    });
    const cases = [
        ['encoding-winansi-fallback.pdf', { font: 'simple' }, 'pass', 'pass'],
        ['encoding-macroman-fallback.pdf', { font: 'simple', simpleEncoding: '/MacRomanEncoding' }, 'pass', 'pass'],
        ['encoding-simple-to-unicode.pdf', { font: 'simple', unicodeCMap: simpleMap('<41> <0042>') }, 'pass', 'pass'],
        ['encoding-simple-forbidden.pdf', { font: 'simple', unicodeCMap: simpleMap('<41> <FEFF>') }, 'pass', 'fail'],
        ['encoding-simple-unused-forbidden.pdf', {
            font: 'simple', unicodeCMap: simpleMap('<41> <0041>', '<42> <FFFE>'),
        }, 'pass', 'pass'],
        ['encoding-simple-fallback-for-missing-entry.pdf', {
            font: 'simple', unicodeCMap: simpleMap('<42> <0042>'),
        }, 'pass', 'pass'],
        ['encoding-type3-agl-differences.pdf', { font: 'type3' }, 'pass', 'pass'],
        ['encoding-type3-agl-multicodepoint.pdf', { font: 'type3', type3Glyph: 'lamedholam' }, 'pass', 'pass'],
        ['encoding-type3-renderer-only-glyph.pdf', { font: 'type3', type3Glyph: 'radicalbig' }, 'fail', 'pass'],
        ['encoding-type3-macexpert-fallback.pdf', {
            font: 'type3', type3Code: 0x56, type3Glyph: 'ff', type3Encoding: '/MacExpertEncoding',
        }, 'pass', 'pass'],
        ['encoding-type3-base-with-local-differences.pdf', {
            font: 'type3', type3Glyph: 'PrivateGlyph',
            type3Encoding: '<< /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [65 /PrivateGlyph] >>',
        }, 'fail', 'pass'],
        ['encoding-type3-unmapped-differences.pdf', { font: 'type3', type3Glyph: 'PrivateGlyph' }, 'fail', 'pass'],
        ['encoding-type3-to-unicode.pdf', {
            font: 'type3', type3Glyph: 'PrivateGlyph', unicodeCMap: simpleMap('<41> <0041>'),
        }, 'pass', 'pass'],
        ['encoding-type3-missing-used-code.pdf', {
            font: 'type3', type3Glyph: 'PrivateGlyph', unicodeCMap: simpleMap('<42> <0042>'),
        }, 'fail', 'pass'],
        ['encoding-type3-forbidden-invisible.pdf', {
            font: 'type3', type3Glyph: 'PrivateGlyph', mode: 3, unicodeCMap: simpleMap('<41> <0000>'),
        }, 'pass', 'fail'],
        ['encoding-cid-variable-width.pdf', variable('010001', '<01> <0041>', '<0001> <0020>'), 'pass', 'pass'],
        ['encoding-cid-variable-width-forbidden.pdf', variable('010001', '<01> <0041>', '<0001> <FFFE>'), 'pass', 'fail'],
        ['encoding-cid-variable-width-missing.pdf', variable('010001', '<01> <0041>'), 'fail', 'pass'],
        ['encoding-cid-variable-unused-forbidden.pdf', variable('01', '<01> <0041>', '<0001> <FFFE>'), 'pass', 'pass'],
        ['encoding-cid-truncated-code.pdf', variable('0100', '<01> <0041>', '<0001> <FFFE>'), 'unknown', 'unknown'],
        ['encoding-cid-variable-distinct.pdf', distinct('418101', '<41> <0041>', '<8101> <0020>'), 'pass', 'pass'],
        ['encoding-cid-variable-distinct-forbidden.pdf', distinct('418101', '<41> <0041>', '<8101> <FFFE>'), 'pass', 'fail'],
        ['encoding-cid-variable-distinct-missing.pdf', distinct('418101', '<41> <0041>'), 'fail', 'pass'],
        ['encoding-cid-three-byte-inherited.pdf', inheritedEncoding('17 0 R'), 'pass', 'pass'],
        ['encoding-cid-unresolved-parent.pdf', inheritedEncoding('99 0 R'), 'unknown', 'unknown'],
        ['encoding-cid-four-byte-code.pdf', {
            font: 'cid', cidEncoding: '16 0 R',
            cidEncodingCMap: cidEncodingMap(longCodespace, '1 begincidrange\n<80000001> <80000002> 1\nendcidrange'),
            content: 'BT /F1 12 Tf <8000000180000002> Tj ET',
            unicodeCMap: cidToUnicode(bfrange('<80000001> <80000002> [<0041> <0020>]'), { codespace: longCodespace }),
        }, 'pass', 'pass'],
        ['encoding-simple-unsupported-source-width.pdf', {
            font: 'simple', unicodeCMap: cidToUnicode(bfchar('<0041> <0041>')),
        }, 'unknown', 'unknown'],
    ];
    return cases.map(([file, options, coverage, value]) => ({
        name: file,
        file,
        profile: '3u',
        bytes: makePdfaFontFixture(xml, { conformance: 'U', ...options }),
        expect: { [unicodeCoverageRule]: coverage, [unicodeValueRule]: value },
    }));
}

// veraPDF 1.30.2 conflates source codes of different widths when their
// numeric values match, and rejects the four-byte example below.
const referenceEncodingDifferences = new Set([
    'encoding-cid-variable-width-missing.pdf',
    'encoding-cid-variable-unused-forbidden.pdf',
    'encoding-cid-truncated-code.pdf',
    'encoding-cid-four-byte-code.pdf',
    'encoding-cid-unresolved-parent.pdf',
    'encoding-simple-unsupported-source-width.pdf',
]);
export function makePdfaEncodingReferenceCases(xml) {
    return makeEncodingCases(xml).filter(({ file }) => !referenceEncodingDifferences.has(file));
}

export function makePdfaEncodingBoundaryCases(xml) {
    return makeEncodingCases(xml).filter(({ file }) => referenceEncodingDifferences.has(file));
}

function cmapObject(sections, { name = 'Parent', parentName, parentRef = '', codespace, compressed = false } = {}) {
    const data = cidToUnicode(sections, { name, parentName, codespace });
    const dictionary = `/Type /CMap /CMapName /${name}` + (parentRef ? ` /UseCMap ${parentRef}` : '');
    return stream(data, dictionary, compressed);
}

function inheritedMap(sections, parent, {
    parentName = 'Parent', parentRef = '17 0 R', codespace = '', extraObjects = [], compressed = false,
} = {}) {
    return {
        unicodeCMap: cidToUnicode(sections, { parentName, codespace }),
        unicodeDictionary: '/UseCMap ' + parentRef,
        unicodeExtraObjects: [...(parent ? [[17, parent]] : []), ...extraObjects],
        compressed,
    };
}

function unicodeMapCase(xml, file, options, status = 'pass', valueStatus = 'pass') {
    return {
        name: file,
        file,
        profile: '3u',
        bytes: makePdfaFontFixture(xml, { font: 'cid', conformance: 'U', ...options }),
        expect: { [unicodeCoverageRule]: status, [unicodeValueRule]: valueStatus },
    };
}

function makeCjkCases(xml) {
    function cjk(ordering, supplement, encoding, codes, glyphs) {
        return {
            cidSystemInfo: adobeCidSystemInfo(ordering, supplement),
            cidEncoding: encoding,
            content: `BT /F1 12 Tf <${codes}> Tj ET`,
            mappedCidGlyphs: glyphs,
            unicodeMappings: null,
            compressed: true,
        };
    }
    function japan(encoding, codes, glyphs) {
        return cjk('Japan1', 2, encoding, codes, glyphs);
    }
    const shiftJisCodespace = '4 begincodespacerange\n<00> <80>\n<8140> <9FFC>\n<A0> <DF>\n<E040> <FCFC>\nendcodespacerange';
    const japanMixed = japan('/90ms-RKSJ-H', '418140', [[264, 1], [633, 2]]);
    const japanFirst = japan('/90ms-RKSJ-H', '41', [[264, 1]]);
    const japanVertical = japan('/90ms-RKSJ-V', '418141', [[264, 1], [7887, 1]]);
    function inheritedEncoding(dictionaryBase = '90ms-RKSJ-V', contentBase = dictionaryBase) {
        return {
            ...japan('16 0 R', '418141', [[264, 1], [300, 1]]),
            cidEncodingCMap: cidEncodingMap('', '1 begincidchar\n<8141> 300\nendcidchar',
                { parentName: contentBase })
                .replace('/Ordering (Identity) /Supplement 0', '/Ordering (Japan1) /Supplement 2')
                .replace('/CMapType 1 def', '/CMapType 1 def\n/WMode 1 def'),
            cidEncodingDictionary: `/UseCMap /${dictionaryBase} /WMode 1`,
            cidEncodingSystemInfo: adobeCidSystemInfo('Japan1', 2),
        };
    }
    const inheritedVertical = inheritedEncoding();
    const conflictingParent = {
        ...inheritedVertical,
        cidSystemInfo: adobeCidSystemInfo('GB1', 2),
        cidEncodingSystemInfo: adobeCidSystemInfo('GB1', 2),
        cidEncodingCMap: inheritedVertical.cidEncodingCMap.replace('/Ordering (Japan1)', '/Ordering (GB1)'),
    };
    const cases = [
        ['cjk-japan1-named-mixed-width.pdf', japanMixed],
        ['cjk-japan1-named-vertical.pdf', japanVertical],
        ['cjk-japan1-named-four-byte.pdf', cjk('Japan1', 4, '/UniJIS-UTF32-H',
            '000000410002000B', [[34, 1], [13839, 1]])],
        ['cjk-gb1-named.pdf', cjk('GB1', 0, '/GB-EUC-H', 'A1A1', [[96, 2]])],
        ['cjk-cns1-named.pdf', cjk('CNS1', 0, '/ETen-B5-H', 'A140', [[99, 2]])],
        ['cjk-korea1-named.pdf', cjk('Korea1', 0, '/KSC-EUC-H', 'A1A1', [[101, 2]])],
        ['cjk-japan1-identity-h.pdf', japan('/Identity-H', '0001', [[1, 2]])],
        ['cjk-japan1-identity-v.pdf', japan('/Identity-V', '0001', [[1, 2]])],
        ['cjk-local-encoding-without-named-parent.pdf', {
            ...japan('16 0 R', '418141', [[264, 1], [300, 1]]),
            cidEncodingCMap: cidEncodingMap(shiftJisCodespace, '2 begincidchar\n<41> 264\n<8141> 300\nendcidchar')
                .replace('/Ordering (Identity) /Supplement 0', '/Ordering (Japan1) /Supplement 2'),
            cidEncodingSystemInfo: adobeCidSystemInfo('Japan1', 2),
        }],
        ['cjk-inherited-named-encoding-vertical-override.pdf', inheritedVertical],
        ['cjk-inherited-named-encoding-explicit-targets.pdf', {
            ...inheritedVertical,
            unicodeCMap: cidToUnicode(bfchar('<41> <0041>', '<8141> <0042>'), { codespace: shiftJisCodespace }),
        }],
        ['cjk-explicit-forbidden-overrides-table.pdf', {
            ...japanFirst,
            unicodeCMap: cidToUnicode(bfchar('<41> <FEFF>'), { codespace: shiftJisCodespace }),
        }, 'pass', 'fail'],
        ['cjk-explicit-and-collection-targets.pdf', {
            ...japanMixed,
            unicodeCMap: cidToUnicode(bfchar('<41> <0042>'), { codespace: shiftJisCodespace }),
        }],
        ['cjk-unicode-table-missing-cid.pdf', japan('/Identity-H', 'FFFF', [[65535, 1]]), 'fail', 'pass'],
        ['cjk-unicode-table-unknown-newer-supplement.pdf', {
            ...japan('/Identity-H', 'FFFF', [[65535, 1]]), cidSystemInfo: adobeCidSystemInfo('Japan1', 99),
        }, 'unknown', 'pass'],
        ['cjk-inherited-named-encoding-conflict.pdf', inheritedEncoding('90ms-RKSJ-V', '90ms-RKSJ-H'), 'unknown', 'unknown'],
        ['cjk-inherited-named-encoding-dictionary-body-mismatch.pdf', {
            ...inheritedVertical,
            cidEncodingCMap: conflictingParent.cidEncodingCMap,
        }, 'unknown', 'unknown'],
        ['cjk-inherited-named-encoding-collection-mismatch.pdf', conflictingParent, 'unknown', 'unknown'],
        ['cjk-explicit-with-inherited-encoding-collection-mismatch.pdf', {
            ...conflictingParent,
            unicodeCMap: cidToUnicode(bfchar('<41> <FEFF>', '<8141> <0042>'), { codespace: shiftJisCodespace }),
        }, 'pass', 'fail'],
        ['cjk-unknown-named-cmap.pdf', { ...japanFirst, cidEncoding: '/UnknownAdobeEncoding' }, 'unknown', 'unknown'],
        ['cjk-unicode-map-as-encoding.pdf', { ...japanFirst, cidEncoding: '/Adobe-Japan1-UCS2' }, 'unknown', 'unknown'],
        ['cjk-unassigned-named-cmap-code.pdf', japan('/90ms-RKSJ-H', '7F', [[264, 1]]), 'fail', 'pass'],
        ['cjk-named-cmap-notdef-does-not-prove-unicode.pdf', japan('/90ms-RKSJ-H', '01', [[231, 2]]), 'fail', 'pass'],
        ['cjk-truncated-named-cmap-code.pdf', japan('/90ms-RKSJ-H', '81', [[264, 1]]), 'unknown', 'unknown'],
        ['cjk-encoding-collection-mismatch.pdf', {
            ...japanFirst, cidSystemInfo: adobeCidSystemInfo('GB1', 2),
        }, 'unknown', 'unknown'],
        ['cjk-explicit-with-encoding-collection-mismatch.pdf', {
            ...japanFirst,
            cidSystemInfo: adobeCidSystemInfo('GB1', 2),
            unicodeCMap: cidToUnicode(bfchar('<41> <FEFF>'), { codespace: shiftJisCodespace }),
        }, 'pass', 'fail'],
    ];
    // Both vertical mappings point to Unicode text, so glyph presence also verifies
    // that the selected CID comes from the vertical or local override.
    const verticalCases = new Set([
        'cjk-japan1-named-vertical.pdf',
        'cjk-inherited-named-encoding-vertical-override.pdf',
        'cjk-inherited-named-encoding-explicit-targets.pdf',
    ]);
    return cases.map(([file, options, status, value]) => {
        const fixture = unicodeMapCase(xml, file, options, status, value);
        if (verticalCases.has(file)) fixture.expect['6.2.11.4.1-2'] = 'pass';
        return fixture;
    });
}

// Keep malformed and unresolved encodings as browser tests. In particular,
// veraPDF gives Unicode coverage to unassigned, .notdef and truncated codes.
const referenceCjkDifferences = new Set([
    'cjk-inherited-named-encoding-conflict.pdf',
    'cjk-inherited-named-encoding-dictionary-body-mismatch.pdf',
    'cjk-inherited-named-encoding-collection-mismatch.pdf',
    'cjk-unicode-table-unknown-newer-supplement.pdf',
    'cjk-unknown-named-cmap.pdf',
    'cjk-unicode-map-as-encoding.pdf',
    'cjk-unassigned-named-cmap-code.pdf',
    'cjk-named-cmap-notdef-does-not-prove-unicode.pdf',
    'cjk-truncated-named-cmap-code.pdf',
    'cjk-encoding-collection-mismatch.pdf',
]);

export function makePdfaCjkReferenceCases(xml) {
    return makeCjkCases(xml).filter(({ file }) => !referenceCjkDifferences.has(file));
}

export function makePdfaCjkBoundaryCases(xml) {
    return makeCjkCases(xml).filter(({ file }) => referenceCjkDifferences.has(file));
}

export function makePdfaNativeFontCases(xml) {
    const unicode = (...rows) => cidToUnicode(bfchar(...rows), { codespace: simpleCodespace });
    const invalidEncoding = { '6.2.11.6-2': 'fail' };
    const ttf = (variants, options, tables) => {
        const bytes = variants ? withTrueTypeCmaps(trueType, variants, tables) : trueType;
        return { simpleEncoding: '<< /Differences [] >>', simpleProgram: {
            key: 'FontFile2', bytes, lengths: '/Length1 ' + bytes.length,
        }, ...options };
    };
    const noPdfEncoding = { simpleEncoding: null };
    const macCmap = { platform: 1, encoding: 0, format: 0, mappings: [[32, 2], [65, 1], [128, 1]] };
    const type1 = (options, pdf) => ({ simpleSubtype: 'Type1', ...noPdfEncoding,
        simpleProgram: { key: 'FontFile', ...makeNativeType1(options) }, ...pdf });
    const cff = (options, pdf) => ({ simpleSubtype: 'Type1', ...noPdfEncoding,
        simpleProgram: { key: 'FontFile3', bytes: makeNativeType1C(options), lengths: '/Subtype /Type1C' }, ...pdf });
    const customEncoding = (...rules) => ({
        encoding: '256 array 0 1 255 { 1 index exch /.notdef put } for\n'
            + rules.map(([code, name]) => `dup ${code} /${name} put`).join('\n') + '\nreadonly def',
    });
    const cases = [
        ['native-ttf-unicode-cmap.pdf', ttf(), 'pass', 'pass', invalidEncoding],
        ['native-ttf-original-space-glyph.pdf', ttf(null, { simpleCode: 32 }), 'pass', 'pass', invalidEncoding],
        ['native-ttf-original-post-fallback.pdf', ttf([{ missingA: true }]), 'pass', 'pass', invalidEncoding],
        ['native-ttf-direct-mac-cmap.pdf', ttf([macCmap], noPdfEncoding), 'fail', 'pass',
            { ...invalidEncoding, '6.2.11.4.1-2': 'pass' }],
        ['native-ttf-direct-mac-extended-code.pdf', ttf([{ ...macCmap, mappings: [[32, 2], [128, 1]] }],
            { ...noPdfEncoding, simpleCode: 128 }, { macAdieresis: true }), 'fail', 'pass',
            { ...invalidEncoding, '6.2.11.4.1-2': 'pass' }],
        ['native-ttf-no-encoding-unicode-cmap.pdf', ttf(null, noPdfEncoding), 'fail', 'pass',
            { ...invalidEncoding, '6.2.11.4.1-2': 'fail', '6.2.11.8-1': 'unknown' }],
        ['native-ttf-symbol-cmap.pdf', ttf([{ ...macCmap, platform: 3 }], {
            ...noPdfEncoding, simpleFlags: 4,
        }), 'fail', 'pass'],
        ['native-ttf-missing-code.pdf', ttf(null, { simpleCode: 66 }), 'pass', 'pass',
            { ...invalidEncoding, '6.2.11.4.1-2': 'fail', '6.2.11.8-1': 'unknown' }],
        ['native-ttf-no-embedded-program.pdf', ttf(null, { simpleProgram: null }), 'pass', 'pass',
            { ...invalidEncoding, '6.2.11.4.1-1': 'fail' }],
        ['native-ttf-unsupported-cmap-format.pdf', ttf([{ ...macCmap, platform: 3, encoding: 1 }]), 'pass', 'pass',
            { ...invalidEncoding, '6.2.11.4.1-2': 'pass' }],
        ['native-ttf-explicit-forbidden.pdf', ttf(null, { unicodeCMap: unicode('<41> <FEFF>') }), 'pass', 'fail', invalidEncoding],
        ['native-ttf-declared-differences-coverage.pdf', ttf(null, {
            simpleEncoding: '<< /BaseEncoding /WinAnsiEncoding /Differences [65 /B] >>',
        }), 'pass', 'pass', { '6.2.11.6-2': 'pass', '6.2.11.4.1-2': 'fail' }],
        ['native-type1-standard.pdf', type1()],
        ['native-type1-custom.pdf', type1(customEncoding([66, 'A']), { simpleCode: 66 })],
        ['native-type1-custom-last-wins.pdf', type1({
            ...customEncoding([65, 'PrivateGlyph'], [65, 'A']), names: ['PrivateGlyph', 'A'],
        })],
        ['native-type1-private-name.pdf', type1({
            ...customEncoding([65, 'PrivateGlyph']), names: ['PrivateGlyph'],
        }), 'fail', 'pass'],
        ['native-type1-notdef.pdf', type1(customEncoding([66, 'A'])), 'fail', 'pass'],
        ['native-type1-differences-override.pdf', type1(customEncoding([65, 'PrivateGlyph']), {
            simpleEncoding: '<< /Differences [65 /A] >>',
        })],
        ['native-type1-explicit-forbidden.pdf', type1(undefined, { unicodeCMap: unicode('<41> <FFFE>') }), 'pass', 'fail'],
        ['native-type1c-standard.pdf', cff()],
        ['native-type1c-expert.pdf', cff({ format: 'expert' }, { simpleCode: 32 })],
        ['native-type1c-custom-format0.pdf', cff({ format: 0, codes: [66, 65] }, { simpleCode: 66 })],
        ['native-type1c-custom-format1.pdf', cff({ format: 1 }, { simpleCode: 66 })],
        ['native-type1c-custom-supplement.pdf', cff({ format: 0, codes: [65], supplement: true }, { simpleCode: 66 })],
        ['native-type1c-private-name.pdf', cff({ format: 0, privateGlyph: true }), 'fail', 'pass'],
        ['native-type1c-missing-code.pdf', cff({ format: 0 }, { simpleCode: 67 }), 'fail', 'pass'],
        ['native-type1c-explicit-forbidden.pdf', cff(undefined, { unicodeCMap: unicode('<41> <0000>') }), 'pass', 'fail'],
        ['native-opentype-cff.pdf', cff(undefined, { simpleProgram: {
            key: 'FontFile3', bytes: makeNativeOpenTypeCff(trueType), lengths: '/Subtype /OpenType',
        } })],
    ];
    return cases.map(([file, options, status = 'pass', value = 'pass', fontRules]) => ({
        file, name: file, profile: '3u',
        bytes: makePdfaFontFixture(xml, { font: 'simple', conformance: 'U', compressed: true, ...options }),
        expect: { [unicodeCoverageRule]: status, [unicodeValueRule]: value, ...fontRules },
    }));
}

// Keep the main corpus stable. The extended TrueType comparison already
// covers native-ttf-missing-code with its original bytes.
const outsideMainFontCorpus = new Set([
    'native-ttf-symbol-cmap.pdf',
    'native-ttf-missing-code.pdf',
    'native-ttf-unsupported-cmap-format.pdf',
    'native-type1-notdef.pdf',
    'native-type1c-custom-supplement.pdf',
    'native-type1c-missing-code.pdf',
]);

export function makePdfaNativeFontReferenceCases(xml) {
    return makePdfaNativeFontCases(xml).filter(({ file }) => !outsideMainFontCorpus.has(file));
}

// Keep the original three-glyph font. Only code 65 and space have glyphs.
export function makePdfaImplicitTrueTypeCases(xml) {
    const differences = names => `<< /Differences [${names}] >>`;
    const cases = [
        ['missing-code', {}],
        ['invisible', { mode: 3 }],
        ['no-program', { simpleProgram: null }],
        ['no-program-A', { simpleCode: 65, simpleProgram: null }],
        ['no-encoding', { simpleEncoding: null }],
        ['no-name', { simpleCode: 128 }],
        ['quoteright', { simpleCode: 39 }],
        ['other-code', { simpleEncoding: differences('65 /A') }],
        ['explicit-A', { simpleEncoding: differences('66 /A') }],
        ['winansi', { simpleEncoding: '/WinAnsiEncoding' }],
        ['to-unicode', { unicodeCMap: simpleUnicodeMap('<42> <0042>') }],
        ['forbidden', { unicodeCMap: simpleUnicodeMap('<42> <FEFF>') }],
    ];
    return cases.map(([key, options]) => ({
        file: key + '.pdf',
        bytes: makePdfaFontFixture(xml, {
            font: 'simple', conformance: 'U', compressed: true,
            simpleCode: 66, simpleEncoding: differences(''), ...options,
        }),
    }));
}

// Keep these focused probes separate from the pinned veraPDF files and the
// browser/Node snapshot. Every probe has an explicit, valid ToUnicode map.
export function makePdfaTrueTypeCases(xml) {
    const program = (variant, options) => {
        const bytes = withTrueTypeCmaps(trueType, [variant], options);
        return { bytes, key: 'FontFile2', lengths: '/Length1 ' + bytes.length };
    };
    const mac = program({ platform: 1, encoding: 0, format: 0, mappings: [[65, 1]] });
    const symbol = program({ platform: 3, encoding: 0, mappings: [[0xf041, 1]] }, { symbolRange: [0xf041, 0xf041] });
    const dictionary = (names, base = 'WinAnsiEncoding') =>
        `<< /BaseEncoding /${base} /Differences [${names}] >>`;
    const unicodeCMap = cidToUnicode(bfchar('<41> <0041>'), { codespace: simpleCodespace });
    const cases = [
        ['WinAnsi directly selects A', {}, 'pass', 'pass'],
        ['MacRoman directly uses a Macintosh cmap', { simpleEncoding: '/MacRomanEncoding', simpleProgram: mac }, 'pass', 'pass'],
        ['WinAnsi dictionary maps A to an empty space glyph', { simpleEncoding: dictionary('65 /space') }, 'pass', 'pass'],
        ['MacRoman dictionary without Differences allows a Macintosh cmap', {
            simpleEncoding: '<< /BaseEncoding /MacRomanEncoding >>', simpleProgram: mac,
        }, 'pass', 'pass'],
        ['MacRoman Differences with Windows Unicode', { simpleEncoding: dictionary('65 /A', 'MacRomanEncoding') }, 'pass', 'pass'],
        ['MacExpert is not a non-symbolic TrueType base', { simpleEncoding: '/MacExpertEncoding' }, 'fail'],
        ['a native Mac cmap does not replace a missing Encoding', { simpleEncoding: null, simpleProgram: mac }, 'fail'],
        ['ToUnicode does not legitimize an unknown name', { simpleEncoding: dictionary('65 /PrivateGlyph') }, 'fail', 'fail'],
        ['post supplies the exact private name independently of encoding validity', {
            simpleEncoding: dictionary('65 /PrivateGlyph'), simpleProgram: program({}, { postName: 'PrivateGlyph' }),
        }, 'fail', 'pass', 'fail'],
        ['post does not normalize suffixes', {
            simpleEncoding: dictionary('65 /A.alt'), simpleProgram: program({}, { postName: 'A.other' }),
        }, 'fail', 'fail', 'fail'],
        ['an Adobe sequence can select a glyph by its exact post name', {
            simpleEncoding: dictionary('65 /dalethatafpatah'), simpleProgram: program({}, { postName: 'dalethatafpatah' }),
        }, 'pass', 'pass', 'fail'],
        ['a missing Encoding selects the native Symbol cmap', {
            simpleEncoding: null, simpleProgram: symbol,
        }, 'fail', 'pass', undefined, 'fail'],
        ['a native Symbol format outside the reader stays unresolved', {
            simpleEncoding: null, simpleProgram: program({ platform: 3, encoding: 0, format: 0 }),
        }, 'fail', 'unknown', undefined, 'fail'],
        ['mode 3 does not require the absent native mapping', {
            simpleEncoding: null, mode: 3,
        }, 'fail', 'not-applicable'],
        ['unused Differences names must be in the glyph list', { simpleEncoding: dictionary('66 /PrivateGlyph') }, 'fail'],
        ['overwritten Differences names must be in the glyph list', {
            simpleEncoding: dictionary('65 /PrivateGlyph 65 /A'),
        }, 'fail'],
        ['a damaged Differences entry cannot hide an illegal base', {
            simpleEncoding: dictionary('/A', 'MacExpertEncoding'),
        }, 'fail', 'unknown'],
        ['a damaged entry cannot hide an earlier illegal name', {
            simpleEncoding: dictionary('66 /PrivateGlyph 300 /A'),
        }, 'fail', 'unknown'],
        ['an unresolved Differences reference leaves lookup open', {
            simpleEncoding: '<< /BaseEncoding /WinAnsiEncoding /Differences 99 0 R >>',
        }, 'unknown', 'unknown'],
        ['an unresolved base is distinct from an absent base', {
            simpleEncoding: '<< /BaseEncoding 99 0 R /Differences [] >>',
        }, 'unknown', 'unknown'],
        ['unused .notdef violates the name requirement without changing the displayed glyph', {
            simpleEncoding: dictionary('66 /.notdef'),
        }, 'fail', 'pass'],
        ['unused .notdef does not hide a later private name', {
            simpleEncoding: dictionary('66 /.notdef /PrivateGlyph'),
        }, 'fail', 'pass'],
        ['Mac-only cmap with empty Differences', { simpleProgram: mac, simpleEncoding: dictionary('') }, 'fail'],
        ['Mac-only cmap with Differences', { simpleProgram: mac, simpleEncoding: dictionary('65 /A') }, 'fail'],
        ['mode 3 still checks Encoding', { mode: 3, simpleEncoding: '<< /Differences [65 /B] >>' }, 'fail', 'not-applicable'],
        ['mode 3 does not require the absent glyph', { mode: 3, simpleEncoding: dictionary('65 /B') }, 'pass', 'not-applicable'],
        ['symbolic TrueType uses its own mapping', {
            simpleFlags: 4, simpleEncoding: null, simpleProgram: symbol,
        }, 'not-applicable', 'pass', 'fail'],
        ['ToUnicode A cannot supply a missing B glyph', { simpleEncoding: dictionary('65 /B') }, 'pass', 'fail'],
        ['post supplies A when the Windows cmap lacks A', { simpleProgram: program({ missingA: true }) }, 'pass', 'pass'],
        ['Windows format 0 can establish glyph presence', {
            simpleProgram: program({ format: 0, mappings: [[65, 1]] }),
        }, 'pass', 'pass'],
    ];
    return cases.map(([name, options, encoding, glyph, repertoire, cmap]) => ({
        name, bytes: makePdfaFontFixture(xml, { font: 'simple', conformance: 'U', compressed: true, unicodeCMap, ...options }),
        expect: { '6.2.11.6-2': encoding, ...(glyph && { '6.2.11.4.1-2': glyph }),
            ...(cmap && { '6.2.11.6-1': cmap }),
            ...(repertoire && { 'PDF-FONT-REPERTOIRE': repertoire }),
            [unicodeCoverageRule]: 'pass', [unicodeValueRule]: 'pass' },
    }));
}

function trueTypeComparisonEncodings() {
    const differences = names => `<< /BaseEncoding /WinAnsiEncoding /Differences [${names}] >>`;
    const common = {
        win: '/WinAnsiEncoding', mac: '/MacRomanEncoding', native: null,
        diffA: differences('65 /A'), diffB: differences('65 /B'),
    };
    const more = {
        ...common,
        diffIllegal: differences('65 /PrivateGlyph'), diffApost: differences('65 /A.alt'),
        diffUniA: differences('65 /uni0041'), diffPrivate: differences('65 /a1'),
        diffAbsent: '<< /BaseEncoding /WinAnsiEncoding >>', diffEmpty: differences(''),
        std: '/StandardEncoding', notdef: differences('65 /.notdef'), notdefUnused: differences('66 /.notdef'),
        diffMissingBase: '<< /Differences [] >>', diffNoBaseOrDiff: '<< >>',
        diffNoNum: differences('/A'), diffIllegalNum: differences('257 /A'),
        // Keep the original misspelling as a negative control. The listed
        // multi-scalar name is dalethatafpatah, without a repeated suffix.
        diffSequence: differences('65 /dalethatafpatahatafpatah'),
    };
    const { notdef, ...boundary } = more;
    const inputs = {
        ...common, diffC: differences('65 /C'), diffIllegal: more.diffIllegal,
        unusedIllegal: differences('66 /PrivateGlyph'), diffEmpty: more.diffEmpty,
        std: more.std, notdef,
        diffIgnored: differences('65 /PrivateGlyph 65 /A'),
        invisible: common.diffB, invisibleNoEncoding: null, mode3invalid: more.diffMissingBase,
    };
    return { boundary, inputs, more };
}

// Only change the descriptor flags. Keep the same embedded font, text
// and explicit Unicode mapping, even for the unsigned high bit.
export function makePdfaReservedFlagCases(xml) {
    const cases = [];
    function add(file, flags, positions) {
        const bytes = makePdfaFontFixture(xml, {
            font: 'simple', conformance: 'U', compressed: true, simpleFlags: flags,
            unicodeCMap: simpleUnicodeMap('<41> <0041>'),
        });
        cases.push({ file: file + '.pdf', flags, positions, bytes });
    }
    add('nonsymbolic', 32, []);
    add('serif-forcebold', 262178, []); // ISO 32000-1, 9.8.2 example
    for (let bit = 1; bit <= 32; bit++) {
        if (bit === 5 || (bit >= 8 && bit <= 16) || bit >= 20) {
            add('reserved-' + bit, 32 + 2 ** (bit - 1), [bit]);
        }
    }
    add('multiple', 1073742000, [5, 8, 31]);
    add('missing-symbol-pair', 16, [5]);
    return cases;
}

// Rendering mode 3 removes the embedding requirement. It does not change
// the names allowed in Differences. Keep the text and ToUnicode identical.
export function makePdfaMissingProgramCases(xml) {
    const { more } = trueTypeComparisonEncodings();
    const cases = [];
    for (const key of ['diffA', 'diffApost', 'diffIllegal', 'diffPrivate', 'diffSequence', 'diffUniA', 'diffListed']) {
        const simpleEncoding = key === 'diffListed'
            ? '<< /BaseEncoding /WinAnsiEncoding /Differences [65 /dalethatafpatah] >>'
            : more[key];
        for (const mode of [0, 3]) {
            const bytes = makePdfaFontFixture(xml, {
                font: 'simple', conformance: 'U', compressed: true, simpleProgram: null, simpleEncoding, mode,
                unicodeCMap: simpleUnicodeMap('<41> <0041>'),
            });
            cases.push({ file: `mode${mode}-${key}.pdf`, key, mode, bytes });
        }
    }
    return cases;
}

// Reproduce the flag and glyph-index discrepancies from the extended veraPDF
// comparison. These inputs also include the corresponding accepted controls.
export function makePdfaTrueTypeBoundaryCases(xml) {
    const unicodeCMap = cidToUnicode(bfchar('<41> <0041>'), { codespace: simpleCodespace });
    const { boundary: encodings, inputs } = trueTypeComparisonEncodings();
    const cases = [];
    function add(file, options, expect) {
        cases.push({ file: 'ttf-' + file + '.pdf', expect,
            bytes: makePdfaFontFixture(xml, { font: 'simple', conformance: 'U', compressed: true, ...options }) });
    }
    const implicit = new Set(['diffMissingBase', 'diffNoBaseOrDiff']);
    const unresolved = new Set(['diffNoNum', 'diffIllegalNum']);
    const accepted = new Set(['win', 'mac', 'diffA', 'diffB', 'diffAbsent', 'diffEmpty']);
    const missing = new Set(['native', 'diffB', 'diffIllegal', 'diffApost', 'diffUniA', 'diffPrivate', 'diffSequence']);
    for (const [key, simpleEncoding] of Object.entries(encodings)) {
        const options = { simpleEncoding, unicodeCMap };
        add('both-flags-' + key, { ...options, simpleFlags: 36 }, {
            'PDF-FONT-FLAGS': 'fail',
            '6.2.11.4.1-2': 'fail', '6.2.11.8-1': 'unknown',
            '6.2.11.6-2': 'not-applicable',
            '6.2.11.6-3': !simpleEncoding ? 'pass' : implicit.has(key) ? 'unknown' : 'fail',
            '6.2.11.6-4': 'fail', [unicodeCoverageRule]: 'pass',
        });
        add('zero-flags-' + key, { ...options, simpleFlags: 0 }, {
            'PDF-FONT-FLAGS': 'fail',
            '6.2.11.6-2': unresolved.has(key) ? 'unknown' : accepted.has(key) ? 'pass' : 'fail',
            '6.2.11.6-3': 'not-applicable', '6.2.11.6-4': 'not-applicable',
            ...(missing.has(key) && { '6.2.11.4.1-2': 'fail', '6.2.11.8-1': 'unknown' }),
            ...(key === 'std' && { '6.2.11.4.1-1': 'pass', '6.2.11.8-1': 'unknown' }),
            ...(key === 'notdefUnused' && { '6.2.11.8-1': 'pass' }),
            [unicodeCoverageRule]: 'pass',
        });
    }
    const programs = [
        ['outside', [{ mappings: [[65, 3]] }], ['win', 'mac', 'diffEmpty', 'diffA']],
        ['format0', [{ platform: 3, encoding: 1, format: 0, mappings: [[32, 2], [65, 1], [128, 1]] }],
            ['diffA', 'diffB', 'diffC']],
        ['duplicate', [{ missingA: true }, {}], ['diffA', 'diffB', 'diffC']],
    ];
    for (const [kind, tables, keys] of programs) {
        const bytes = withTrueTypeCmaps(trueType, tables);
        const simpleProgram = { key: 'FontFile2', bytes, lengths: '/Length1 ' + bytes.length };
        for (const key of keys) {
            const simpleEncoding = inputs[key];
            const conflict = kind === 'duplicate' && key !== 'diffB';
            const present = kind === 'format0' && key === 'diffA';
            add(kind + '-' + key, { simpleEncoding, simpleProgram }, {
                '6.2.11.4.1-2': conflict ? 'unknown' : present ? 'pass' : 'fail',
                '6.2.11.6-2': kind === 'outside' ? 'pass' : 'unknown',
            });
        }
    }
    return cases;
}

export function makePdfaOriginalGlyphCases(xml) {
    const unicode = (code, value = '0041') => cidToUnicode(
        bfchar(`<${code.toString(16).padStart(2, '0')}> <${value}>`), { codespace: simpleCodespace });
    const symbol = (page, entries = [[65, 1]]) => ({ platform: 3, encoding: 0,
        mappings: entries.map(([code, gid]) => [(page << 8) | code, gid]) });
    const mac = { platform: 1, encoding: 0, format: 0, mappings: [[32, 2], [65, 1]] };
    const ttf = (variants, options = {}) => {
        const code = options.simpleCode ?? 65;
        const symbolCodes = variants.filter(({ platform, encoding }) => platform === 3 && encoding === 0)
            .flatMap(({ mappings }) => mappings.map(([point]) => point));
        const symbolRange = symbolCodes.length ? [Math.min(...symbolCodes), Math.max(...symbolCodes)] : undefined;
        const bytes = withTrueTypeCmaps(trueType, variants, { symbolRange });
        return { simpleFlags: 4, simpleEncoding: null, unicodeCMap: unicode(code),
            simpleProgram: { key: 'FontFile2', bytes, lengths: '/Length1 ' + bytes.length }, ...options };
    };
    const type1 = (program = {}, options = {}) => ({
        simpleSubtype: 'Type1', simpleEncoding: null,
        simpleProgram: { key: 'FontFile', ...makeNativeType1(program) }, ...options,
    });
    const inconsistentLengths = type1();
    inconsistentLengths.simpleProgram.lengths = inconsistentLengths.simpleProgram.lengths
        .replace(/\/Length2 (\d+)/, (_, length) => '/Length2 ' + (Number(length) - 1));

    const cases = [
        ['glyph-symbolic-ttf-f0.pdf', ttf([symbol(0xf0)])],
        ['glyph-symbolic-ttf-f1.pdf', ttf([symbol(0xf1)])],
        ['glyph-symbolic-ttf-f2.pdf', ttf([symbol(0xf2)])],
        ['glyph-symbolic-ttf-page-zero.pdf', ttf([symbol(0)])],
        ['glyph-symbolic-ttf-code-zero-maps-to-space.pdf', ttf([symbol(0xf0, [[0, 2]])], {
            simpleCode: 0, unicodeCMap: unicode(0, '0020'),
        })],
        ['glyph-symbolic-ttf-mac-roman.pdf', ttf([mac])],
        ['glyph-symbolic-ttf-empty-outline.pdf', ttf([symbol(0xf0, [[32, 2]])], {
            simpleCode: 32, unicodeCMap: unicode(32, '0020'),
        })],
        ['glyph-symbolic-ttf-windows-priority.pdf', ttf([mac, symbol(0xf0, [[32, 2]])]), 'fail', 'fail'],
        ['glyph-symbolic-ttf-explicit-notdef.pdf', ttf([symbol(0xf0, [[32, 2], [65, 0]])]), 'fail', 'fail'],
        ['glyph-symbolic-ttf-missing-unicode.pdf', ttf([symbol(0xf0)], { unicodeCMap: null }), 'pass', 'pass', 'fail'],
        ['glyph-symbolic-ttf-unused-unicode.pdf', ttf([symbol(0xf0)], { unicodeCMap: unicode(66) }), 'pass', 'pass', 'fail'],
        ['glyph-symbolic-ttf-forbidden-unicode.pdf', ttf([symbol(0xf0)], { unicodeCMap: unicode(65, 'FEFF') }),
            'pass', 'pass', 'pass', 'fail'],
        ['glyph-symbolic-ttf-invisible.pdf', ttf([symbol(0xf0)], { mode: 3 }), 'not-applicable', 'pass'],
        ['glyph-symbolic-ttf-ignores-pdf-encoding.pdf', ttf([symbol(0xf0)], {
            simpleEncoding: '<< /Differences [65 /.notdef] >>',
        })],
        ['glyph-symbolic-ttf-no-native-unicode-from-pdf-encoding.pdf', ttf([symbol(0xf0)], {
            simpleEncoding: '/WinAnsiEncoding', unicodeCMap: null,
        }), 'pass', 'pass', 'fail'],
        ['glyph-symbolic-ttf-gid-outside-maxp.pdf', ttf([symbol(0xf0, [[65, 3]])]), 'unknown', 'unknown'],
        ['glyph-symbolic-ttf-unknown-symbol-page.pdf', ttf([symbol(0xf3)]), 'unknown', 'unknown'],
        ['glyph-symbolic-ttf-mixed-symbol-pages.pdf', ttf([{ platform: 3, encoding: 0,
            mappings: [[0xf041, 1], [0xf141, 2]] }]), 'unknown', 'unknown'],
        ['glyph-symbolic-ttf-duplicate-symbol-record.pdf', ttf([symbol(0xf0), symbol(0xf0)]), 'unknown', 'unknown'],
        ['glyph-encrypted-type1-native-glyph.pdf', type1()],
        ['glyph-encrypted-type1-conditional-stem-snap.pdf', type1({ conditionalStemSnap: true })],
        ['glyph-encrypted-type1-empty-outline.pdf', type1({}, { simpleCode: 32 })],
        ['glyph-encrypted-type1-custom-encoding.pdf', type1({
            encoding: '256 array 0 1 255 { 1 index exch /.notdef put } for\ndup 66 /A put\nreadonly def',
        }, { simpleCode: 66 })],
        ['glyph-encrypted-type1-pdf-differences.pdf', type1({}, {
            simpleEncoding: '<< /Differences [66 /A] >>', simpleCode: 66,
        })],
        ['glyph-encrypted-type1-glyph-missing.pdf', type1({ names: ['space'] }), 'fail', 'unknown'],
        ['glyph-encrypted-type1-differences-missing.pdf', type1({}, {
            simpleEncoding: '<< /Differences [65 /B] >>',
        }), 'fail', 'unknown'],
        ['glyph-encrypted-type1-invisible.pdf', type1({}, { mode: 3 }), 'not-applicable', 'pass'],
        ['glyph-encrypted-type1-explicit-notdef.pdf', type1({}, {
            simpleEncoding: '<< /Differences [65 /.notdef] >>', unicodeCMap: unicode(65),
        }), 'fail', 'fail'],
        ['glyph-encrypted-type1-lengths-inconsistent.pdf', inconsistentLengths, 'unknown', 'unknown'],
    ];
    return cases.map(([file, options, glyph = 'pass', notdef = 'pass', coverage = 'pass', value = 'pass']) => ({
        file, name: file, profile: '3u',
        bytes: makePdfaFontFixture(xml, { font: 'simple', conformance: 'U', compressed: true, ...options }),
        expect: { '6.2.11.4.1-2': glyph, '6.2.11.8-1': notdef, [unicodeCoverageRule]: coverage, [unicodeValueRule]: value },
    }));
}

// Test unsupported or inconclusive inputs independently. veraPDF also treats
// symbolic GID 0 and the named Type 1 glyphs absent from CharStrings differently.
const originalGlyphReferenceDifferences = new Set([
    'glyph-symbolic-ttf-windows-priority.pdf',
    'glyph-symbolic-ttf-explicit-notdef.pdf',
    'glyph-symbolic-ttf-invisible.pdf',
    'glyph-symbolic-ttf-no-native-unicode-from-pdf-encoding.pdf',
    'glyph-symbolic-ttf-gid-outside-maxp.pdf',
    'glyph-symbolic-ttf-unknown-symbol-page.pdf',
    'glyph-symbolic-ttf-mixed-symbol-pages.pdf',
    'glyph-symbolic-ttf-duplicate-symbol-record.pdf',
    'glyph-encrypted-type1-glyph-missing.pdf',
    'glyph-encrypted-type1-differences-missing.pdf',
    'glyph-encrypted-type1-invisible.pdf',
    'glyph-encrypted-type1-lengths-inconsistent.pdf',
]);

export function makePdfaOriginalGlyphReferenceCases(xml) {
    return makePdfaOriginalGlyphCases(xml).filter(({ file }) => !originalGlyphReferenceDifferences.has(file));
}

export function makePdfaType1OutlineCases(xml) {
    const width = [0, 600, 'hsbw'];
    const start = [...width, 20, 0, 'rmoveto'];
    const lines = [480, 0, 'rlineto', -240, 700, 'rlineto', -240, -700, 'rlineto'];
    const end = ['closepath', 'endchar'];
    const lineOutline = [...start, ...lines, ...end];
    const missingSubr = [...start, 1, 'callsubr', ...end];
    const urwHintCall = [4, 1, 3, 'callothersubr', 'pop', 'callsubr'];
    const urwOutline = [...width, ...urwHintCall, ...lineOutline.slice(width.length)];
    const urwHints = { urwHintReplacement: true, subrs: [null, null, null, ['return'], [0, 20, 'hstem', 'return']] };
    const cases = [
        ['outline-type1-contour.pdf', [...width, 40, 2, 'div', 0, 'rmoveto',
            160, 170, 160, 170, 160, -340, 'rrcurveto', -480, 0, 'rlineto', ...end]],
        ['outline-type1-nested-subrs.pdf', [...start, 480, 0, 0, 'callsubr', ...end], {
            subrs: [['rlineto', -240, 700, 1, 'callsubr', 'return'],
                ['rlineto', -240, -700, 'rlineto', 'return']],
        }],
        ['outline-type1-subr-ends-glyph.pdf', [...start, 0, 'callsubr'], { subrs: [[...lines, ...end]] }],
        ['outline-type1-unreferenced-invalid-subr.pdf', lineOutline, { subrs: [['rlineto']] }],
        ['outline-type1-unreferenced-invalid-glyph.pdf', lineOutline, {
            names: ['A', 'B'], charstrings: { B: [...start, 'rlineto', ...end] },
        }],
        ['outline-type1-missing-subr.pdf', missingSubr, { subrs: [['return']] }, 'fail'],
        ['outline-type1-missing-return.pdf', [...start, 0, 'callsubr', ...end],
            { subrs: [lines] }, 'fail'],
        ['outline-type1-missing-endchar.pdf', [...start, ...lines, 'closepath'], {}, 'fail'],
        ['outline-type1-trailing-after-endchar.pdf', [...lineOutline, 0], {}, 'fail'],
        ['outline-type1-trailing-after-return.pdf', [...start, 0, 'callsubr', ...end],
            { subrs: [[...lines, 'return', 0]] }, 'fail'],
        ['outline-type1-wrong-line-arity.pdf', [...start, 480, 'rlineto', ...end], {}, 'fail'],
        ['outline-type1-return-in-glyph.pdf', [...start, ...lines, 'return'], {}, 'fail'],
        ['outline-type1-dynamic-othersubrs.pdf', [...start, ...lines,
            0, 1, 3, 'callothersubr', 'pop', 'callsubr', ...end], { subrs: [['return']] }, 'unknown'],
        ['outline-type1-urw-hint-replacement.pdf', urwOutline, urwHints],
        ['outline-type1-urw-hint-with-path.pdf', urwOutline, {
            ...urwHints, subrs: [...urwHints.subrs.slice(0, 4), [0, 20, 'rmoveto', 'return']],
        }, 'fail'],
        ['outline-type1-urw-hint-leftover-operands.pdf', [...width, ...urwHintCall, 'rmoveto', ...lines, ...end], {
            ...urwHints, subrs: [...urwHints.subrs.slice(0, 4), [20, 0, 'return']],
        }, 'fail'],
        ['outline-type1-seac.pdf', [...width, 0, 60, 130, 65, 194, 'seac'], {}, 'fail'],
        ['outline-type1-invisible-invalid-glyph.pdf', missingSubr, { subrs: [['return']] }, 'not-applicable', 3],
    ];
    return cases.map(([file, program, { charstrings, ...font } = {}, glyph = 'pass', mode = 0]) => ({
        file, name: file, profile: '3u',
        bytes: makePdfaFontFixture(xml, {
            font: 'simple', conformance: 'U', compressed: true, mode, simpleSubtype: 'Type1', simpleEncoding: null,
            simpleProgram: { key: 'FontFile', ...makeNativeType1({
                ...font, charstrings: { ...charstrings, A: program },
            }) },
        }),
        expect: { '6.2.11.4.1-2': glyph, '6.2.11.8-1': 'pass', [unicodeCoverageRule]: 'pass', [unicodeValueRule]: 'pass' },
    }));
}

export function makePdfaType1OutlineReferenceCases(xml) {
    // veraPDF 1.30.2 accepts every CharStrings entry in these samples. The
    // separate Node and browser tests assert contour failures, open dynamic
    // programs and the invisible-text exemption for the other cases.
    return makePdfaType1OutlineCases(xml).filter(({ expect }) => expect['6.2.11.4.1-2'] === 'pass');
}

function makePdfaType1GlyphRuleCase(xml, file, program, status, simpleCode = 65) {
    return { file, name: file, profile: '3u', bytes: makePdfaFontFixture(xml, {
        font: 'simple', conformance: 'U', compressed: true, simpleSubtype: 'Type1', simpleEncoding: null, simpleCode,
        simpleProgram: { key: 'FontFile', ...makeNativeType1(program) },
    }), expect: { '6.2.11.4.1-2': status, '6.2.11.8-1': 'pass', [unicodeCoverageRule]: 'pass', [unicodeValueRule]: 'pass' } };
}

const type1CurveOnlyFlexOtherSubrs = '/OtherSubrs [\n'
    + '{grestore 16 dict begin pop /fx exch def /fy exch def /y6 exch def /x6 exch def /y5 exch def /x5 exch def\n'
    + '/y4 exch def /x4 exch def /y3 exch def /x3 exch def /y2 exch def /x2 exch def /y1 exch def /x1 exch def\n'
    + 'pop pop x1 y1 x2 y2 x3 y3 curveto x4 y4 x5 y5 x6 y6 curveto fy fx end} executeonly\n'
    + '{currentpoint gsave newpath moveto} executeonly\n'
    + '{currentpoint grestore currentpoint gsave newpath moveto} executeonly\n'
    + '] noaccess def\n';
const type1FlexWrappers = [
    [3, 0, 'callothersubr', 'pop', 'pop', 'setcurrentpoint', 'return'],
    [0, 1, 'callothersubr', 'return'],
    [0, 2, 'callothersubr', 'return'],
    ['return'],
];

export function makePdfaType1CompositionCases(xml) {
    const glyphCase = (file, program, status, simpleCode) => makePdfaType1GlyphRuleCase(xml, file, program, status, simpleCode);
    const encoding = '256 array 0 1 255 { 1 index exch /.notdef put } for\n'
        + 'dup 65 /A put\ndup 66 /Aacute put\ndup 194 /acute put\nreadonly def';
    const baseWidth = [24, 600, 'hsbw'];
    const base = [...baseWidth, 0, 0, 'rmoveto', 470, 0, 'rlineto', -235, 620, 'rlineto',
        -235, -620, 'rlineto', 'closepath', 'endchar'];
    const accent = [10, 0, 'hsbw', 0, 0, 'rmoveto', 35, 40, 'rlineto', 20, 0, 'rlineto',
        -35, -40, 'rlineto', 'closepath', 'endchar'];
    const compose = ({ bearing = 10, x = 270, y = 650 } = {}) => [bearing, x, y, 65, 194, 'seac'];
    const composite = [...baseWidth, ...compose()];
    const standardComposite = { encoding, names: ['A', 'acute', 'Aacute'], charstrings: { A: base, acute: accent, Aacute: composite } };
    const changeComposite = program => ({ ...standardComposite, charstrings: { ...standardComposite.charstrings, Aacute: program } });
    // Two shallow horizontal curves. The first captured point is the reference
    // point below the join. The next six give the two control triples.
    const flexDeltas = [[40, 0], [-30, 0], [16, 8], [14, 0], [18, 0], [12, -8], [20, 0]];
    function flex({ deltas = flexDeltas, x = 170, y = 50, threshold = 0, wrapped = true, declared = true,
        results = ['pop', 'pop', 'setcurrentpoint'] } = {}) {
        const begin = wrapped ? [1, 'callsubr'] : [0, 1, 'callothersubr'];
        const capture = wrapped ? [2, 'callsubr'] : [0, 2, 'callothersubr'];
        const finish = wrapped ? [0, 'callsubr'] : [3, 0, 'callothersubr', ...results];
        return { blueShift: 11, otherSubrsDefinition: declared ? type1CurveOnlyFlexOtherSubrs : '',
            subrs: type1FlexWrappers, charstrings: { A: [0, 600, 'hsbw', 80, 50, 'rmoveto', ...begin,
                ...deltas.flatMap(([dx, dy]) => [dx, dy, 'rmoveto', ...capture]), threshold, x, y, ...finish,
                0, 100, 'rlineto', -90, 0, 'rlineto', 'closepath', 'endchar',
            ] } };
    }
    const counterDefinition = `/OtherSubrs [${'{} '.repeat(13)}{2 {cvi {pop 0 lt {exit} if} loop} repeat}] noaccess def\n`;
    const bars = [40, 20, 'rmoveto', 300, 0, 'rlineto', 0, 10, 'rlineto', -300, 0, 'rlineto',
        0, -10, 'rlineto', 'closepath', 0, 90, 'rmoveto', 300, 0, 'rlineto', 0, 20, 'rlineto',
        -300, 0, 'rlineto', 0, -20, 'rlineto', 'closepath', 'endchar'];
    const counterHints = [20, 10, 'hstem', 110, 20, 'hstem'];
    const counterArgs = [1, 20, 10, 100, -20, 0];
    function counterCall(index, args) {
        return [...args, args.length, index, 'callothersubr'];
    }
    function counter(calls, { beforeHints = true, active = true } = {}) {
        const intro = beforeHints ? [...calls, ...counterHints] : [...counterHints, ...calls];
        return { counterControl: active, otherSubrsDefinition: counterDefinition,
            charstrings: { A: [0, 600, 'hsbw', ...intro, ...bars] } };
    }
    const emptyOtherSubrDefinition = `/OtherSubrs [${'{} '.repeat(33)}] noaccess def\n`;
    function emptyOtherSubr(pops) {
        // The second restored operand must select Subr 0. If the order
        // changes, callsubr instead selects nonexistent Subr 1.
        return { otherSubrsDefinition: emptyOtherSubrDefinition, subrs: [[20, 'return']], charstrings: {
            A: [0, 600, 'hsbw', 40, 20, 'rmoveto', 1, 0, 2, 32, 'callothersubr', ...pops,
                'callsubr', 'rlineto', 100, -20, 'rlineto', 'closepath', 'endchar'],
        } };
    }

    return [
        glyphCase('composition-type1-seac.pdf', standardComposite, 'pass', 66),
        glyphCase('composition-type1-seac-missing-accent.pdf', { ...standardComposite, names: ['A', 'Aacute'] }, 'fail', 66),
        glyphCase('composition-type1-seac-accent-reencoded.pdf', { ...standardComposite, encoding: encoding.replace('194', '195') }, 'fail', 66),
        glyphCase('composition-type1-seac-bad-accent-bearing.pdf', changeComposite([...baseWidth, ...compose({ bearing: 11 })]), 'fail', 66),
        glyphCase('composition-type1-seac-bad-width.pdf', changeComposite([24, 610, 'hsbw', ...compose()]), 'fail', 66),
        glyphCase('composition-type1-seac-bad-base-bearing.pdf', changeComposite([25, 600, 'hsbw', ...compose()]), 'fail', 66),
        glyphCase('composition-type1-seac-accent-outside-fontbbox.pdf', changeComposite([...baseWidth, ...compose({ y: 680 })]), 'fail', 66),
        glyphCase('composition-type1-seac-invalid-base-outline.pdf', { ...standardComposite,
            charstrings: { ...standardComposite.charstrings, A: [...baseWidth, 0, 'rlineto', 'endchar'] } }, 'fail', 66),
        glyphCase('composition-type1-seac-unsupported-accent-outline.pdf', { ...standardComposite,
            charstrings: { ...standardComposite.charstrings, acute: [10, 0, 'hsbw', 0, 4, 'callothersubr', 'endchar'] } }, 'unknown', 66),
        glyphCase('composition-type1-unsupported-othersubr.pdf', { charstrings: {
            A: [...base.slice(0, -1), 0, 4, 'callothersubr', 'endchar'],
        } }, 'unknown'),
        glyphCase('composition-type1-flex-wrapper.pdf', flex(), 'pass'),
        glyphCase('composition-type1-flex-direct.pdf', flex({ wrapped: false }), 'pass'),
        glyphCase('composition-type1-flex-nonzero-threshold.pdf', flex({ threshold: 50 }), 'unknown'),
        glyphCase('composition-type1-flex-missing-othersubr.pdf', flex({ declared: false }), 'unknown'),
        glyphCase('composition-type1-flex-missing-capture.pdf', flex({ deltas: flexDeltas.slice(0, -1), x: 150 }), 'fail'),
        glyphCase('composition-type1-flex-excess-capture.pdf', flex({ deltas: [...flexDeltas, [0, 0]] }), 'fail'),
        glyphCase('composition-type1-flex-bad-endpoint.pdf', flex({ x: 169 }), 'fail'),
        glyphCase('composition-type1-flex-bad-reference-point.pdf', flex({ deltas: [[40, 1], [-30, -1], ...flexDeltas.slice(2)] }), 'fail'),
        glyphCase('composition-type1-flex-missing-result-pop.pdf', flex({ wrapped: false, results: ['pop', 'setcurrentpoint'] }), 'fail'),
        glyphCase('composition-type1-counter-single-chunk.pdf', counter(counterCall(13, counterArgs)), 'pass'),
        glyphCase('composition-type1-counter-split-chunks.pdf', counter([
            ...counterCall(12, counterArgs.slice(3)), ...counterCall(13, counterArgs.slice(0, 3)),
        ]), 'pass'),
        glyphCase('composition-type1-counter-wrong-chunk-order.pdf', counter([
            ...counterCall(12, counterArgs.slice(0, 3)), ...counterCall(13, counterArgs.slice(3)),
        ]), 'fail'),
        glyphCase('composition-type1-counter-missing-final-chunk.pdf', counter(counterCall(12, counterArgs)), 'fail'),
        glyphCase('composition-type1-counter-no-final-negative-width.pdf', counter(counterCall(13, [1, 20, 10, 100, 20, 0])), 'fail'),
        glyphCase('composition-type1-counter-after-stem-hints.pdf', counter(counterCall(13, counterArgs), { beforeHints: false }), 'fail'),
        glyphCase('composition-type1-counter-missing-activation.pdf', counter(counterCall(13, counterArgs), { active: false }), 'unknown'),
        glyphCase('composition-type1-empty-othersubr-preserves-order.pdf', emptyOtherSubr(['pop', 'pop']), 'pass'),
        glyphCase('composition-type1-empty-othersubr-missing-pop.pdf', emptyOtherSubr(['pop']), 'unknown'),
        glyphCase('composition-type1-empty-othersubr-extra-pop.pdf', emptyOtherSubr(['pop', 'pop', 'pop']), 'fail'),
    ];
}

export function makePdfaType1CompositionReferenceCases(xml) {
    // veraPDF 1.30.2 accepts the verified constructions. Keep its weaker
    // results for invalid or unresolved contours out of the exact agreement run.
    return makePdfaType1CompositionCases(xml).filter(({ expect }) => expect['6.2.11.4.1-2'] === 'pass');
}

export function makePdfaType1BoundsCases(xml) {
    const encoding = '256 array 0 1 255 { 1 index exch /.notdef put } for\n'
        + 'dup 65 /A put\ndup 66 /Aacute put\ndup 194 /acute put\nreadonly def';
    const baseWidth = [24, 600, 'hsbw'];
    const base = [...baseWidth, 0, 0, 'rmoveto', 470, 0, 'rlineto', -235, 620, 'rlineto',
        -235, -620, 'rlineto', 'closepath', 'endchar'];
    const curve = (...operators) => [10, 0, 'hsbw', 0, 0, 'rmoveto', ...operators, 'closepath', 'endchar'];
    const yCubic = curve(12, 800, 24, 0, 12, -800, 'rrcurveto');
    const xCubic = curve(300, 10, 0, 20, -300, -10, 'rrcurveto');
    const nearYMaximum = curve(12, 600, 24, 200, 12, -760, 'rrcurveto');
    const hv = curve(12, 24, 800, -800, 'hvcurveto');
    const vh = curve(800, 24, -800, 24, 'vhcurveto');
    // The second Flex cubic overshoots along x. Its largest control x is
    // 265, its endpoints are <= 170, and at its midpoint x is 191.875.
    const flexDeltas = [[40, 0], [-30, 0], [16, 8], [14, 0], [145, 0], [-115, -8], [20, 0]];
    const flexBase = [...baseWidth, 56, 50, 'rmoveto', 1, 'callsubr',
        ...flexDeltas.flatMap(([dx, dy]) => [dx, dy, 'rmoveto', 2, 'callsubr']),
        0, 170, 50, 0, 'callsubr', 0, 100, 'rlineto', -90, 0, 'rlineto', 'closepath', 'endchar'];
    const smallAccent = [10, 0, 'hsbw', 0, 0, 'rmoveto', 35, 40, 'rlineto', 20, 0, 'rlineto',
        -35, -40, 'rlineto', 'closepath', 'endchar'];
    const flex = { base: flexBase, accent: smallAccent, x: 90, y: 200,
        fontBBox: [0, 0, 220, 700], blueShift: 11, otherSubrsDefinition: type1CurveOnlyFlexOtherSubrs, subrs: type1FlexWrappers };

    function seacBox(file, status, { accent = yCubic, x = 270, y = 90, base: baseProgram = base, ...font } = {}) {
        return makePdfaType1GlyphRuleCase(xml, file, { encoding, names: ['A', 'acute', 'Aacute'], ...font,
            charstrings: { '.notdef': [0, 600, 'hsbw', 'endchar'], A: baseProgram, acute: accent,
                Aacute: [...baseWidth, 10, x, y, 65, 194, 'seac'] },
        }, status, 66);
    }
    const plainOutline = makePdfaType1GlyphRuleCase(xml, 'bounds-type1-unset-fontbbox.pdf', {
        fontBBox: [0, 0, 0, 0], charstrings: { A: base },
    }, 'pass');
    function plainBox(file, bound, status) {
        return makePdfaType1GlyphRuleCase(xml, file, { fontBBox: [0, 0, 520, bound],
            charstrings: { '.notdef': [0, 600, 'hsbw', 'endchar'],
                A: [0, 600, 'hsbw', 20, 0, 'rmoveto', ...yCubic.slice(6)] },
        }, status);
    }

    return [
        seacBox('bounds-type1-seac-curve-inside.pdf', 'pass'),
        seacBox('bounds-type1-seac-curve-touching-edge.pdf', 'pass', { y: 100 }),
        seacBox('bounds-type1-seac-unset-fontbbox.pdf', 'fail', { fontBBox: [0, 0, 0, 0] }),
        seacBox('bounds-type1-seac-y-extremum-outside.pdf', 'fail', { y: 101 }),
        // This curve's non-dyadic extremum is 533.923766169099116… before the translation.
        seacBox('bounds-type1-seac-near-uncertain-edge.pdf', 'unknown', {
            accent: nearYMaximum, y: 100, fontBBox: [0, 0, 520, 633.9237661690992],
        }),
        seacBox('bounds-type1-seac-translated-x-inside.pdf', 'pass', { accent: xCubic }),
        seacBox('bounds-type1-seac-translated-x-outside.pdf', 'fail', { accent: xCubic, x: 300 }),
        seacBox('bounds-type1-seac-hvcurve-inside.pdf', 'pass', { accent: hv, y: 340 }),
        seacBox('bounds-type1-seac-vhcurve-outside.pdf', 'fail', { accent: vh, y: 345 }),
        seacBox('bounds-type1-seac-flex-inside.pdf', 'pass', flex),
        seacBox('bounds-type1-seac-flex-outside.pdf', 'fail', { ...flex, fontBBox: [0, 0, 180, 700] }),
        plainBox('bounds-type1-ordinary-curve-inside.pdf', 600, 'pass'),
        plainBox('bounds-type1-ordinary-curve-outside.pdf', 599, 'fail'),
        plainOutline,
    ];
}

export function makePdfaType1OtherSubrProofCases(xml) {
    function oneArgument(body, args = [0]) {
        return { subrs: [[140, 0, 'rlineto', 'return']],
            otherSubrsDefinition: `/OtherSubrs [${'{} '.repeat(32)}{${body}}] noaccess def\n`,
            charstrings: { A: [0, 600, 'hsbw', 40, 20, 'rmoveto', ...args, args.length, 32, 'callothersubr',
                ...args.map(() => 'pop'), 'callsubr', -70, 100, 'rlineto', -70, -100, 'rlineto', 'closepath', 'endchar'],
            },
        };
    }
    function twoArguments(body) {
        return { subrs: [[20, 'return']], otherSubrsDefinition: `/OtherSubrs [${'{} '.repeat(32)}{${body}}] noaccess def\n`,
            // The final restored zero selects the defined subroutine. Reversed
            // results would select the absent Subr 1 instead.
            charstrings: { A: [0, 600, 'hsbw', 40, 20, 'rmoveto', 1, 0, 2, 32, 'callothersubr', 'pop', 'pop',
                'callsubr', 'rlineto', 100, -20, 'rlineto', 'closepath', 'endchar'],
            },
        };
    }
    return [
        makePdfaType1GlyphRuleCase(xml, 'othersubr-type1-discarded-copy.pdf', oneArgument('dup pop'), 'pass'),
        makePdfaType1GlyphRuleCase(xml, 'othersubr-type1-undo-roll.pdf', twoArguments('2 1 roll 2 -1 roll'), 'pass'),
        makePdfaType1GlyphRuleCase(xml, 'othersubr-type1-neutral-arithmetic.pdf', oneArgument('0 add 1 mul 0 sub'), 'pass'),
        makePdfaType1GlyphRuleCase(xml, 'othersubr-type1-reorders-results.pdf', twoArguments('exch'), 'unknown'),
        makePdfaType1GlyphRuleCase(xml, 'othersubr-type1-reads-beyond-arguments.pdf', oneArgument('dup pop', []), 'unknown'),
        makePdfaType1GlyphRuleCase(xml, 'othersubr-type1-uses-unverified-arithmetic.pdf', oneArgument('1 add 1 sub'), 'unknown'),
    ];
}

export function makePdfaType1BoundsReferenceCases(xml) {
    // The pinned veraPDF checks accept these contours. Keep proven escapes
    // and numerically inconclusive bounds in the independent test suites.
    return makePdfaType1BoundsCases(xml).filter(({ expect }) => expect['6.2.11.4.1-2'] === 'pass');
}

export function makePdfaType1OtherSubrReferenceCases(xml) {
    return makePdfaType1OtherSubrProofCases(xml).filter(({ expect }) => expect['6.2.11.4.1-2'] === 'pass');
}

export function makePdfaType1ConditionalOtherSubrCases(xml) {
    function glyph(file, body, status, { args = [0], pops = args.length, afterReturn = false } = {}) {
        const definition = `/OtherSubrs [${'{} '.repeat(32)}{${body}}] noaccess def\n`;
        const call = [...args, args.length, 32, 'callothersubr'];
        const restore = new Array(pops).fill('pop');
        const lineSubr = [140, 0, 'rlineto', 'return'];
        const start = [0, 600, 'hsbw', 40, 20, 'rmoveto'];
        const end = [-70, 100, 'rlineto', -70, -100, 'rlineto', 'closepath', 'endchar'];
        let subrs;
        let program;
        if (afterReturn) {
            subrs = [[...call, 'return'], lineSubr];
            program = [...start, 0, 'callsubr', ...restore, 'callsubr', ...end];
        } else if (pops === 2) {
            subrs = [[20, 'return']];
            program = [...start, ...call, ...restore, 'callsubr', 'rlineto', 100, -20, 'rlineto', 'closepath', 'endchar'];
        } else {
            subrs = [lineSubr];
            program = [...start, ...call, ...restore, ...(pops === 0 ? [0] : []), 'callsubr', ...end];
        }
        return makePdfaType1GlyphRuleCase(xml, file, {
            otherSubrsDefinition: definition, subrs, charstrings: { A: program },
        }, status);
    }
    return [
        glyph('conditional-othersubr-type1-literal-true.pdf', 'true {dup pop} {pop} ifelse', 'pass'),
        glyph('conditional-othersubr-type1-literal-false.pdf', 'false {exch} if', 'pass', { args: [1, 0] }),
        glyph('conditional-othersubr-type1-literal-comparison.pdf', '2 1 gt {dup pop} {pop} ifelse', 'pass'),
        glyph('conditional-othersubr-type1-symbolic-arms-preserve-argument.pdf', 'dup 0 lt {0 add} {1 mul} ifelse', 'pass'),
        glyph('conditional-othersubr-type1-symbolic-if-preserves-argument.pdf', 'dup 0 ne {dup pop} if', 'pass'),
        glyph('conditional-othersubr-type1-nested-arms-preserve-argument.pdf',
            'dup 0 lt {dup 0 eq {dup pop} {0 sub} ifelse} {1 mul} ifelse', 'pass'),
        glyph('conditional-othersubr-type1-arm-discards-argument.pdf', 'dup 0 lt {pop} {dup pop} ifelse', 'unknown'),
        glyph('conditional-othersubr-type1-arm-reorders-two-arguments.pdf', 'dup 0 lt {exch} {dup pop} ifelse', 'unknown', { args: [1, 0] }),
        glyph('conditional-othersubr-type1-mixed-type-comparison.pdf', 'dup true eq {dup pop} {0 add} ifelse', 'unknown'),
        glyph('conditional-othersubr-type1-fixed-repeat.pdf', '2 {dup pop} repeat', 'pass'),
        glyph('conditional-othersubr-type1-zero-repeat.pdf', '0 {pop pop} repeat', 'pass'),
        glyph('conditional-othersubr-type1-folded-repeat-count.pdf', '1 1 add {dup pop} repeat', 'pass'),
        glyph('conditional-othersubr-type1-nested-conditional-repeat.pdf',
            '2 {dup 0 lt {1} {1} ifelse {dup pop} repeat} repeat', 'pass'),
        glyph('conditional-othersubr-type1-repeat-returns-prefix.pdf', '1 {exch pop} repeat', 'pass', { args: [0, 1], pops: 1 }),
        glyph('conditional-othersubr-type1-dynamic-repeat-count.pdf', 'dup {dup pop} repeat', 'unknown'),
        glyph('conditional-othersubr-type1-negative-repeat-count.pdf', '-1 {dup pop} repeat', 'unknown'),
        glyph('conditional-othersubr-type1-boolean-repeat-count.pdf', 'true {dup pop} repeat', 'unknown'),
        glyph('conditional-othersubr-type1-repeat-underflow.pdf', '2 {pop} repeat', 'unknown'),
        glyph('conditional-othersubr-type1-repeat-reorders-arguments.pdf', '1 {exch} repeat', 'unknown', { args: [1, 0] }),
        glyph('conditional-othersubr-type1-repeat-external-operator.pdf', '2 {userdict pop} repeat', 'unknown'),
        glyph('conditional-othersubr-type1-empty-repeat-budget.pdf', '99 {} repeat', 'unknown'),
        glyph('conditional-othersubr-type1-nested-repeat-shared-budget.pdf', '9 {9 {} repeat} repeat', 'unknown'),
        // The extra literal is removed only at the inclusive endpoint.
        glyph('conditional-othersubr-type1-ascending-for-endpoint.pdf',
            '7 0 2 4 {dup 4 eq {pop pop} {pop} ifelse} for', 'pass'),
        glyph('conditional-othersubr-type1-descending-for-negative-endpoint.pdf',
            '7 1 -2 -3 {dup -3 eq {pop pop} {pop} ifelse} for', 'pass'),
        glyph('conditional-othersubr-type1-empty-for-range.pdf', '2 1 1 {pop pop} for', 'pass'),
        // Folded bounds produce 1, 3 and 5. Forcing the unreachable limit
        // of 6 would enter the arm that removes the original argument.
        glyph('conditional-othersubr-type1-folded-for-with-repeat.pdf',
            '2 1 sub 1 1 add 3 2 mul {dup 6 eq {pop pop} {pop} ifelse 2 {dup pop} repeat} for', 'pass'),
        glyph('conditional-othersubr-type1-for-returns-prefix.pdf', '0 1 0 {pop exch pop} for', 'pass', { args: [0, 1], pops: 1 }),
        glyph('conditional-othersubr-type1-zero-for-step.pdf', '1 0 0 {pop pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-symbolic-for-start.pdf', 'dup 1 2 {pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-boolean-for-start.pdf', 'true 1 2 {pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-real-for-step.pdf', '0 0.5 2 {pop} for', 'pass'),
        glyph('conditional-othersubr-type1-real-ascending-endpoint.pdf',
            '7 0.0 .5 2.0 {dup 2.0 eq {pop pop} {pop} ifelse} for', 'pass'),
        glyph('conditional-othersubr-type1-real-descending-endpoint.pdf',
            '7 .5 -0.25 -0.5 {dup -0.5 eq {pop pop} {pop} ifelse} for', 'pass'),
        glyph('conditional-othersubr-type1-real-start-integer-step.pdf',
            '7 .5 1 2.5 {dup 2.5 eq {pop pop} {pop} ifelse} for', 'pass'),
        glyph('conditional-othersubr-type1-folded-real-for-returns-prefix.pdf',
            '1.0 1.0 sub .25 .25 add 0.0 {pop exch pop} for', 'pass', { args: [0, 1], pops: 1 }),
        glyph('conditional-othersubr-type1-inexact-real-for-step.pdf', '0.0 0.1 0.2 {pop} for', 'unknown'),
        // 3 * 2^-18 is exact, but adding it to 99 needs rounding at
        // single precision. The actual rounded step still advances.
        glyph('conditional-othersubr-type1-real-folded-add-rounds.pdf',
            '99.0 3.0 .015625 mul .015625 mul .015625 mul add .5 99.0 {pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-real-for-terminating-step-rounds.pdf',
            '99.0 3.0 .015625 mul .015625 mul .015625 mul 99.0 {pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-real-for-control-as-repeat-count.pdf',
            '1.0 1.0 1.0 {{dup pop} repeat} for', 'unknown'),
        glyph('conditional-othersubr-type1-real-for-control-as-index.pdf',
            '0.0 .5 0.0 {index pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-mixed-for-first-control-as-index.pdf',
            '0 .5 0 {index pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-real-for-limit-only.pdf', '0 1 1.0 {pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-for-retains-controls.pdf', '0 1 1 {} for', 'unknown'),
        glyph('conditional-othersubr-type1-for-underflow.pdf', '0 1 1 {pop pop} for', 'unknown'),
        glyph('conditional-othersubr-type1-for-endpoint-changes-argument.pdf',
            '0 1 1 {dup 1 eq {pop pop 5} {pop} ifelse} for', 'unknown'),
        glyph('conditional-othersubr-type1-for-and-repeat-shared-budget.pdf', '0 1 9 {pop 10 {} repeat} for', 'unknown'),
        glyph('conditional-othersubr-type1-unverified-dictionary.pdf', 'userdict pop', 'unknown'),
        glyph('conditional-othersubr-type1-token-limit.pdf', 'dup pop '.repeat(26).trimEnd(), 'unknown'),
        glyph('conditional-othersubr-type1-depth-limit.pdf', `${'true {'.repeat(5)}dup pop${'} if'.repeat(5)}`, 'unknown'),
        // Type 1 returns the original args in order. With only one pop the
        // retained prefix must select Subr 0. Returning the suffix would
        // select nonexistent Subr 1 instead.
        glyph('conditional-othersubr-type1-returns-prefix.pdf', 'exch pop', 'pass', { args: [0, 1], pops: 1 }),
        glyph('conditional-othersubr-type1-both-arms-return-prefix.pdf',
            'dup 0 lt {exch pop} {exch dup pop pop} ifelse', 'pass', { args: [0, 1], pops: 1 }),
        glyph('conditional-othersubr-type1-returns-suffix.pdf', 'pop', 'unknown', { args: [0, 1], pops: 1 }),
        glyph('conditional-othersubr-type1-proven-empty-result.pdf', 'pop', 'pass', { pops: 0 }),
        glyph('conditional-othersubr-type1-pop-after-return.pdf', 'dup pop', 'unknown', { args: [1], afterReturn: true }),
    ];
}

export function makePdfaType1ConditionalOtherSubrReferenceCases(xml) {
    // veraPDF 1.30.2 accepts the glyph definitions. Keep unresolved branches,
    // partial return shapes and proof limits in the independent suites.
    return makePdfaType1ConditionalOtherSubrCases(xml).filter(({ expect }) => expect['6.2.11.4.1-2'] === 'pass');
}

// veraPDF 1.30.2 gives the parent precedence in these overlapping CMaps
// and gives existing entries precedence over later sequential ranges.
const referenceCMapDifferences = new Set([
    'cmap-local-shadows-forbidden-parent.pdf',
    'cmap-local-forbidden-shadows-parent.pdf',
    'cmap-overlap-late-sequential.pdf',
    'cmap-overlap-late-sequential-forbidden.pdf',
    'cmap-overlap-late-range-in-block.pdf',
]);

function makeCMapOrderCases(xml, comparison) {
    const parent = cmapObject(bfchar('<0001> <0041>', '<0002> <0020>'));
    const forbiddenParent = cmapObject(bfchar('<0001> <0000>'));
    const otherParent = cmapObject(bfchar('<0002> <0020>'));
    const grandparent = cmapObject(bfchar('<0001> <0041>', '<0002> <0020>'), { name: 'Grandparent', compressed: true });
    const intermediate = cmapObject(bfchar('<0002> <0042>'), {
        parentName: 'Grandparent', parentRef: '18 0 R', codespace: '',
    });
    const definitions = [
        ['cmap-inherited-target.pdf', inheritedMap('', parent)],
        ['cmap-inherited-and-local-targets.pdf', {
            ...inheritedMap(bfchar('<0002> <0042>'), parent),
            content: 'BT /F1 12 Tf <00010002> Tj ET',
        }],
        ['cmap-local-shadows-forbidden-parent.pdf', inheritedMap(bfchar('<0001> <0041>'), forbiddenParent)],
        ['cmap-local-forbidden-shadows-parent.pdf', inheritedMap(bfchar('<0001> <FFFE>'), parent), 'pass', 'fail'],
        ['cmap-inherited-forbidden-target.pdf', inheritedMap('', forbiddenParent), 'pass', 'fail'],
        ['cmap-inheritance-missing-used-target.pdf', inheritedMap('', otherParent), 'fail', 'pass'],
        ['cmap-two-generation-inheritance.pdf', inheritedMap('', intermediate, {
            extraObjects: [[18, grandparent]], compressed: true,
        })],
        ['cmap-parent-via-dictionary.pdf', inheritedMap('', parent, { parentName: '' })],
        ['cmap-dictionary-with-identical-local-codespace.pdf', inheritedMap('', parent, {
            parentName: '', codespace: identityCodespace,
        })],
        ['cmap-overlap-late-bfchar.pdf', {
            unicodeCMap: cidToUnicode(bfrange('<0000> <0001> <FEFE>') + '\n' + bfchar('<0001> <0041>')),
        }],
        ['cmap-overlap-late-bfchar-forbidden.pdf', {
            unicodeCMap: cidToUnicode(bfrange('<0000> <0001> <0040>') + '\n' + bfchar('<0001> <FEFF>')),
        }, 'pass', 'fail'],
        ['cmap-overlap-late-sequential.pdf', {
            unicodeCMap: cidToUnicode(bfchar('<0001> <FFFE>') + '\n' + bfrange('<0000> <0001> <0040>')),
        }],
        ['cmap-overlap-late-sequential-forbidden.pdf', {
            unicodeCMap: cidToUnicode(bfchar('<0001> <0041>') + '\n' + bfrange('<0000> <0001> <FEFE>')),
        }, 'pass', 'fail'],
        ['cmap-overlap-late-array.pdf', {
            unicodeCMap: cidToUnicode(bfrange('<0000> <0001> <FEFE>') + '\n' + bfrange('<0000> <0001> [<0040> <0041>]')),
        }],
        ['cmap-overlap-late-array-forbidden.pdf', {
            unicodeCMap: cidToUnicode(bfrange('<0000> <0001> <0040>') + '\n' + bfrange('<0000> <0001> [<0040> <FFFE>]')),
        }, 'pass', 'fail'],
        ['cmap-overlap-late-bfchar-in-block.pdf', {
            unicodeCMap: cidToUnicode(bfchar('<0001> <0041>', '<0001> <FEFF>')),
        }, 'pass', 'fail'],
        ['cmap-overlap-late-range-in-block.pdf', {
            unicodeCMap: cidToUnicode(bfrange('<0000> <0001> <0040>', '<0001> <0002> <FFFE>')),
        }, 'pass', 'fail'],
        ['cmap-overlap-unused-target.pdf', {
            unicodeCMap: cidToUnicode(bfrange('<0001> <0002> <0041>') + '\n' + bfchar('<0002> <0000>')),
        }],
        ['cmap-overlap-unused-with-missing-used-target.pdf', {
            unicodeCMap: cidToUnicode(bfrange('<0002> <0003> <0041>') + '\n' + bfchar('<0002> <0000>')),
        }, 'fail', 'pass'],
    ];
    return definitions
        .filter(([file]) => comparison !== referenceCMapDifferences.has(file))
        .map(([file, options, status, valueStatus]) => unicodeMapCase(xml, file, options, status, valueStatus));
}

export function makePdfaCMapReferenceCases(xml) {
    return makeCMapOrderCases(xml, true);
}

export function makePdfaCMapBoundaryCases(xml) {
    const parent = cmapObject(bfchar('<0001> <0041>'));
    const bothCodes = 'BT /F1 12 Tf <00010002> Tj ET';
    const cases = [
        ['cmap-unresolved-parent.pdf', inheritedMap(bfchar('<0002> <0020>'), null, { parentRef: '99 0 R' })],
        ['cmap-unresolved-parent-with-local-target.pdf', inheritedMap(bfchar('<0001> <0041>'), null, { parentRef: '99 0 R' })],
        ['cmap-named-nonembedded-parent.pdf', inheritedMap('', null, { parentName: 'Identity-H', parentRef: '/Identity-H' })],
        ['cmap-usecmap-without-dictionary.pdf', { unicodeCMap: cidToUnicode(bfchar('<0001> <0041>'), { parentName: 'Parent', codespace: '' }) }],
        ['cmap-wrong-parent-object.pdf', inheritedMap('', '<< /Type /CMap >>')],
        ['cmap-self-cycle.pdf', inheritedMap('', null, { parentRef: '15 0 R', parentName: 'PdfaTest-UCS' })],
        ['cmap-two-stream-cycle.pdf', inheritedMap('', cmapObject('', { parentName: 'PdfaTest-UCS', parentRef: '15 0 R', codespace: '' }))],
        ['cmap-inconsistent-inherited-codespace.pdf', inheritedMap('', parent, { codespace: '1 begincodespacerange\n<0002> <FFFF>\nendcodespacerange' })],
        ['cmap-inconsistent-dictionary-only-codespace.pdf', inheritedMap('', parent, {
            parentName: '', codespace: '1 begincodespacerange\n<0001> <FFFF>\nendcodespacerange',
        })],
        ['cmap-usecmap-redeclares-codespace.pdf', inheritedMap('', parent, { codespace: identityCodespace })],
        ['cmap-inconsistent-parent-name.pdf', inheritedMap('', parent, { parentName: 'DifferentParent' })],
    ];
    return [
        ...makeCMapOrderCases(xml, false),
        unicodeMapCase(xml, 'cmap-overlap-preserves-sequential-tail.pdf', {
            content: bothCodes,
            unicodeCMap: cidToUnicode(bfrange('<0000> <0002> <FEFD>') + '\n' + bfrange('<0000> <0001> <0040>')),
        }, 'pass', 'fail'),
        unicodeMapCase(xml, 'cmap-overlap-preserves-array-tail.pdf', {
            content: bothCodes,
            unicodeCMap: cidToUnicode(bfrange('<0000> <0002> [<0040> <0041> <FFFE>]') + '\n' + bfchar('<0001> <0041>')),
        }, 'pass', 'fail'),
        ...cases.map(([file, options]) => unicodeMapCase(xml, file, options, 'unknown', 'unknown')),
    ];
}

export function makePdfaFontCases(xml) {
    const cases = [
        ['visible Standard 14 font still requires embedding', {}, { '6.2.11.4.1-1': 'fail' }],
        ['font resource without a text-show operator', { content: 'q 0 0 10 10 re S Q' },
            { '6.2.11.4.1-1': 'not-applicable', '6.2.11.4.1-2': 'not-applicable' }],
        ['setting a font and showing an empty string does not use a glyph', { content: 'BT /F1 12 Tf () Tj ET' },
            { '6.2.11.4.1-1': 'not-applicable', '6.2.11.4.1-2': 'not-applicable' }],
        ['rendering mode 3 is exempt from embedding and glyph presence', { mode: 3 },
            { '6.2.11.4.1-1': 'not-applicable', '6.2.11.4.1-2': 'not-applicable' }],
        ['text that contributes only to the clipping path still uses the font', { mode: 7 },
            { '6.2.11.4.1-1': 'fail' }],
        ['invisible use does not exempt a later visible use', {
            content: 'BT /F1 12 Tf 3 Tr (A) Tj 0 Tr [(B) -20 (C)] TJ ET',
        }, { '6.2.11.4.1-1': 'fail' }],
        ['restoring the graphics state restores visible text rendering', {
            content: 'q BT /F1 12 Tf 3 Tr (A) Tj ET Q BT /F1 12 Tf (B) Tj ET',
        }, { '6.2.11.4.1-1': 'fail' }],
        ['a broken font resource remains open', { missingResource: true },
            { '6.2.11.4.1-1': 'unknown', '6.2.11.4.1-2': 'unknown' }],
        ['inherited page resources resolve a font that is actually shown', { placement: 'inherited' },
            { '6.2.11.4.1-1': 'fail' }],
        ['uninvoked Form XObject does not use its declared font', { placement: 'unusedForm' },
            { '6.2.11.4.1-1': 'not-applicable', '6.2.11.4.1-2': 'not-applicable' }],
        ['embedded CID TrueType with an Identity glyph mapping', { font: 'cid' },
            { '6.2.11.4.1-1': 'pass', '6.2.11.4.1-2': 'pass', '6.2.11.8-1': 'pass' }],
        ['CID references a glyph beyond the original font glyph count', { font: 'cid', cid: 3 },
            { '6.2.11.4.1-1': 'pass', '6.2.11.4.1-2': 'fail' }],
        ['an explicit compressed mapping can address a legitimate empty glyph', { font: 'cid', mappedGlyph: 2, compressed: true },
            { '6.2.11.4.1-1': 'pass', '6.2.11.4.1-2': 'pass', '6.2.11.8-1': 'pass' }],
        ['an explicit mapping cannot address a nonexisting glyph', { font: 'cid', mappedGlyph: 3 },
            { '6.2.11.4.1-2': 'fail' }],
        ['an explicit mapping to glyph zero selects .notdef', { font: 'cid', mappedGlyph: 0 },
            { '6.2.11.8-1': 'fail' }],
        ['even invisible text must not select .notdef', { font: 'cid', mappedGlyph: 0, mode: 3 },
            { '6.2.11.4.1-1': 'not-applicable', '6.2.11.4.1-2': 'not-applicable', '6.2.11.8-1': 'fail' }],
        ['Form XObject uses its local font resources', { font: 'cid', placement: 'form', compressed: true },
            { '6.2.11.4.1-1': 'pass', '6.2.11.4.1-2': 'pass' }],
        ['Type 3 glyph is defined by its embedded character procedure', { font: 'type3' },
            { '6.2.11.4.1-1': 'pass', '6.2.11.4.1-2': 'pass' }],
        ['used Type 3 glyph has no character procedure', { font: 'type3', missingCharProc: true },
            { '6.2.11.4.1-2': 'fail' }],
    ];
    return cases.map(([name, options, expect]) => ({ name, bytes: makePdfaFontFixture(xml, options), expect }));
}

function trueTypeComparisonPrograms() {
    const mac = { platform: 1, encoding: 0, format: 0, mappings: [[32, 2], [65, 1], [128, 1]] };
    function program(...tables) {
        const bytes = tables.length ? withTrueTypeCmaps(trueType, tables) : trueType;
        return { key: 'FontFile2', bytes, lengths: '/Length1 ' + bytes.length };
    }
    return {
        default: program(), post: program({ missingA: true }), macOnly: program(mac),
        dup: program({ missingA: true }, {}), unsupported: program({ ...mac, platform: 3, encoding: 1 }),
        macAndWin: program(mac, {}), cOnly: program({ mappings: [[67, 1]] }), badGid: program({ mappings: [[65, 3]] }),
    };
}

// Keep the full comparison corpus separate from the selected regression cases.
// The first matrix varies the original font program, the second supplies an
// explicit ToUnicode map and varies flags, embedding and rendering mode.
export function makePdfaTrueTypeComparisonCases(xml) {
    const cases = makePdfaNativeFontCases(xml)
        .filter(({ file }) => file.startsWith('native-ttf-'))
        .map(({ file, bytes }) => ({ file: 'inputs/' + file, bytes }));
    function add(file, options) {
        const bytes = makePdfaFontFixture(xml, { font: 'simple', conformance: 'U', compressed: true, ...options });
        cases.push({ file: file + '.pdf', bytes });
    }
    const { inputs, more } = trueTypeComparisonEncodings();
    const programs = trueTypeComparisonPrograms();
    const invisible = new Set(['invisible', 'invisibleNoEncoding', 'mode3invalid']);
    for (const [kind, simpleProgram] of Object.entries(programs)) {
        for (const [key, simpleEncoding] of Object.entries(inputs)) {
            add('inputs/' + kind + '-' + key, { simpleEncoding, simpleProgram, mode: invisible.has(key) ? 3 : 0 });
        }
    }
    const unicodeCMap = cidToUnicode(bfchar('<41> <0041>'), { codespace: simpleCodespace });
    const variants = {
        default: {}, nonsymFlag0: { simpleFlags: 0 }, badFlags: { simpleFlags: 36 },
        noProgram: { simpleProgram: null }, macOnly: { simpleProgram: programs.macOnly }, mode3: { mode: 3 },
    };
    for (const [kind, options] of Object.entries(variants)) {
        for (const [key, simpleEncoding] of Object.entries(more)) {
            add('more/' + kind + '-' + key, { simpleEncoding, unicodeCMap, ...options });
        }
    }
    return cases;
}

// Reuse the eight original fonts. Only text extraction changes between
// the unmapped inputs and the two mapped controls for each program.
export function makePdfaNotdefReferenceCases(xml) {
    const cases = [];
    const programs = trueTypeComparisonPrograms();
    const { inputs } = trueTypeComparisonEncodings();
    function add(file, simpleProgram, simpleEncoding, row, simpleCode = 65) {
        const bytes = makePdfaFontFixture(xml, {
            font: 'simple', conformance: 'U', compressed: true, simpleProgram, simpleEncoding,
            simpleCode, unicodeCMap: simpleUnicodeMap(row),
        });
        cases.push({ file, bytes });
    }
    for (const [kind, program] of Object.entries(programs)) {
        for (const hex of ['0041', '0000']) {
            add(`${kind}-notdef-${hex}.pdf`, program, inputs.notdef, `<41> <${hex}>`);
        }
    }
    // Isolate a real NUL destination without .notdef, then change which
    // StandardEncoding slot veraPDF consults in the damaged A program.
    add('default-A-0000.pdf', programs.default, inputs.diffA, '<41> <0000>');
    add('badGid-space-notdef.pdf', programs.badGid,
        '<< /BaseEncoding /WinAnsiEncoding /Differences [32 /.notdef] >>', '<20> <0020>', 32);
    return cases;
}

// Keep the displayed character and its ToUnicode mapping fixed in each pair.
// The unused glyphs are present in the font program, outside FirstChar/LastChar.
export function makePdfaRepertoireCases(xml) {
    const cases = [];
    function add(file, status, simpleFlags, simpleProgram, {
        simpleCode = 65, unicode = '0041', simpleEncoding = null,
    } = {}) {
        const bytes = makePdfaFontFixture(xml, {
            font: 'simple', conformance: 'U', compressed: true,
            simpleSubtype: simpleProgram.key === 'FontFile2' ? 'TrueType' : 'Type1',
            simpleProgram, simpleFlags, simpleEncoding, simpleCode,
            unicodeCMap: simpleUnicodeMap(`<${simpleCode.toString(16)}> <${unicode}>`),
        });
        cases.push({ file: file + '.pdf', bytes, status });
    }

    const type1 = (...extra) => ({ key: 'FontFile', ...makeNativeType1({ names: ['A', 'space', ...extra] }) });
    const latin = type1('Euro', 'minus');
    const omega = type1('Omega');
    add('type1-latin', 'pass', 32, latin);
    add('type1-latin-symbolic', 'fail', 4, latin);
    add('type1-unused-omega', 'fail', 32, omega);
    add('type1-unused-omega-symbolic', 'pass', 4, omega);
    add('type1-unused-uni0041', 'fail', 32, type1('uni0041'));

    const space = { simpleCode: 32, unicode: '0020' };
    const cff = options => ({ key: 'FontFile3', lengths: '/Subtype /Type1C', bytes: makeNativeType1C(options) });
    const privateName = cff({ format: 0, codes: [65, 32], privateGlyph: true });
    add('type1c-latin', 'pass', 32, cff());
    add('type1c-unused-private', 'fail', 32, privateName, space);
    add('type1c-unused-private-symbolic', 'pass', 4, privateName, space);
    add('opentype-cff-latin', 'pass', 32, {
        key: 'FontFile3', lengths: '/Subtype /OpenType',
        bytes: makeNativeOpenTypeCff(withTrueTypeCmaps(trueType, [{}], { postName: null })),
    });

    const win = { simpleEncoding: '/WinAnsiEncoding' };
    const winSpace = { ...win, ...space };
    function ttf(postName, point, symbolic = false) {
        const mappings = symbolic ? [[0xf020, 2], [0xf041, 1]] : [[32, 2], [point, 1]];
        const bytes = withTrueTypeCmaps(trueType, [{ encoding: symbolic ? 0 : 1, mappings }], {
            postName, symbolRange: symbolic ? [0xf020, 0xf041] : undefined,
        });
        return { key: 'FontFile2', bytes, lengths: '/Length1 ' + bytes.length };
    }
    add('truetype-latin', 'pass', 32, ttf('A', 65), win);
    add('truetype-unused-alpha', 'fail', 32, ttf('Alpha', 0x0391), winSpace);
    add('truetype-alpha-symbolic', 'pass', 4, ttf('Alpha', null, true), { unicode: '0391' });
    add('truetype-latin-symbolic', 'fail', 4, ttf('A', null, true));
    add('truetype-no-post-names', 'unknown', 32, ttf(null, 65), win);
    add('truetype-conflicting-post-cmap', 'unknown', 32, ttf('A', 0x0391), winSpace);

    const cidProgram = makeNamelessCidTrueType(trueType);
    function addCid(file, status, {
        ordering = 'Japan1', supplement = 0, cid = 1125, unicode = '4E9C', cidFlags = 32,
        mappedCidGlyphs = [[cid, 1]], cidSet,
    } = {}) {
        const bytes = makePdfaFontFixture(xml, {
            font: 'cid', conformance: 'U', compressed: true,
            cidProgram, cidFlags, cid, mappedCidGlyphs, cidSet,
            cidSystemInfo: adobeCidSystemInfo(ordering, supplement),
            unicodeMappings: [[cid.toString(16).padStart(4, '0'), unicode]],
        });
        cases.push({ file: 'cid-' + file + '.pdf', bytes, status });
    }

    // Adobe cmap-resources, cid2code.txt for each collection. Each of these
    // ideographs is available in supplement 0. Only /Flags changes per pair.
    for (const [ordering, cid, unicode] of [
        ['Japan1', 1125, '4E9C'], ['GB1', 940, '554A'], ['CNS1', 595, '4E00'], ['Korea1', 3436, '4F3D'],
    ]) {
        const options = { ordering, cid, unicode };
        addCid(ordering.toLowerCase() + '-symbolic', 'pass', { ...options, cidFlags: 4 });
        addCid(ordering.toLowerCase() + '-nonsymbolic', 'fail', options);
    }
    // Only the space is used and has a ToUnicode entry. The unused ideograph
    // maps to the nonempty GID 1, independently of the page's text.
    const unused = { cid: 1, unicode: '0020', mappedCidGlyphs: [[1, 2], [1125, 1]] };
    addCid('japan1-unused', 'fail', unused);
    addCid('japan1-cidset', 'fail', { ...unused, cidSet: [0, 1, 1125] });
    addCid('japan1-cidset-conflict', 'unknown', { ...unused, cidSet: [0, 1] });
    const next = { ...unused, mappedCidGlyphs: [[1, 2], [8284, 1]] };
    addCid('japan1-supplement-0', 'unknown', next);
    addCid('japan1-supplement-1', 'fail', { ...next, supplement: 1 });

    addCid('identity-collection', 'unknown', { ordering: 'Identity' });
    addCid('japan1-identity-map', 'unknown', { cid: 1, unicode: '0020', mappedCidGlyphs: null });
    const latinCid = { cid: 34, unicode: '0041' };
    addCid('japan1-latin', 'unknown', latinCid);
    for (const [name, gid] of [['notdef', 0], ['empty', 2], ['out-of-range', 3]]) {
        addCid('japan1-' + name, 'unknown', { ...latinCid, mappedCidGlyphs: [[34, 1], [1125, gid]] });
    }
    return cases;
}
