// Deterministic font programs for the native PDF/A mapping tests. The
// outlines are synthetic triangles; no third-party font bytes are used.

function checksum(bytes) {
    let value = 0;
    for (let i = 0; i < bytes.length; i += 4) {
        value = (value + ((bytes[i] << 24) | (bytes[i + 1] << 16)
            | (bytes[i + 2] << 8) | bytes[i + 3])) >>> 0;
    }
    return value;
}

function readTables(font) {
    const tableCount = font.readUInt16BE(4);
    const tables = [];
    for (let i = 0; i < tableCount; i++) {
        const record = 12 + i * 16;
        const tag = font.toString('ascii', record, record + 4);
        const offset = font.readUInt32BE(record + 8);
        const length = font.readUInt32BE(record + 12);
        tables.push({ tag, bytes: Buffer.from(font.subarray(offset, offset + length)) });
    }
    return tables;
}

function omitGlyphNames(tables) {
    const header = Buffer.alloc(32);
    header.writeUInt32BE(0x00030000); // Format 3 omits all glyph names.
    tables.find(({ tag }) => tag === 'post').bytes = header;
}

export function makeNamelessCidTrueType(font) {
    // For embedded CIDFontType2 programs the PDF maps CIDs to GIDs.
    const tables = readTables(font).filter(({ tag }) => tag !== 'cmap');
    omitGlyphNames(tables);
    return sfnt(font.subarray(0, 4), tables);
}

function makeTrueTypeFormat4(mappings) {
    const segments = [...mappings].sort(([a], [b]) => a - b);
    segments.push([0xffff, 0]);
    const count = segments.length;
    const bytes = Buffer.alloc(16 + 8 * count);
    const selector = Math.floor(Math.log2(count));
    const searchRange = 2 * 2 ** selector;
    bytes.writeUInt16BE(4);
    bytes.writeUInt16BE(bytes.length, 2);
    bytes.writeUInt16BE(2 * count, 6);
    bytes.writeUInt16BE(searchRange, 8);
    bytes.writeUInt16BE(selector, 10);
    bytes.writeUInt16BE(2 * count - searchRange, 12);
    for (const [i, [code, gid]] of segments.entries()) {
        bytes.writeUInt16BE(code, 14 + 2 * i);
        bytes.writeUInt16BE(code, 16 + 2 * (count + i));
        bytes.writeUInt16BE((gid - code) & 0xffff, 16 + 2 * (2 * count + i));
    }
    return bytes;
}

export function withTrueTypeCmaps(font, variants, { macAdieresis = false, symbolRange, postName } = {}) {
    const tables = readTables(font);
    const baseCmap = tables.find(({ tag }) => tag === 'cmap');
    const format4 = baseCmap.bytes.subarray(baseCmap.bytes.readUInt32BE(8));
    const records = Buffer.alloc(4 + 8 * variants.length);
    records.writeUInt16BE(variants.length, 2);
    const subtables = [];
    let at = records.length;
    for (const [i, { platform = 3, encoding = 1, format = 4, missingA = false, mappings }] of variants.entries()) {
        let subtable;
        if (format === 4 && mappings) {
            subtable = makeTrueTypeFormat4(mappings);
        } else if (format === 4) {
            subtable = Buffer.from(format4);
            if (missingA) {
                // Move glyph 1 from U+0041 to U+0043, leaving `post` unchanged.
                subtable.writeUInt16BE(67, 16);
                subtable.writeUInt16BE(67, 24);
                subtable.writeInt16BE(1 - 67, 30);
            }
        } else {
            subtable = Buffer.alloc(262);
            subtable.writeUInt16BE(subtable.length, 2);
            for (const [code, gid] of mappings ?? []) subtable[6 + code] = gid;
        }
        const record = 4 + 8 * i;
        records.writeUInt16BE(platform, record);
        records.writeUInt16BE(encoding, record + 2);
        records.writeUInt32BE(at, record + 4);
        subtables.push(subtable);
        at += subtable.length;
    }
    baseCmap.bytes = Buffer.concat([records, ...subtables]);
    if (symbolRange) {
        const os2 = tables.find(({ tag }) => tag === 'OS/2').bytes;
        os2.writeUInt16BE(symbolRange[0], 64);
        os2.writeUInt16BE(symbolRange[1], 66);
        os2.writeUInt32BE(0x80000000, 78); // Microsoft Symbol codepage.
    }
    if (macAdieresis) {
        const post = tables.find(({ tag }) => tag === 'post').bytes;
        post.writeUInt16BE(98, 36); // Mac glyph ordering index of Adieresis, GID 1.
    }
    if (postName === null) {
        omitGlyphNames(tables);
    } else if (postName) {
        const name = Buffer.from(postName, 'ascii');
        const header = Buffer.alloc(40);
        header.writeUInt32BE(0x00020000);
        header.writeUInt16BE(3, 32); // .notdef, custom name, space
        header.writeUInt16BE(258, 36);
        header.writeUInt16BE(3, 38);
        tables.find(({ tag }) => tag === 'post').bytes = Buffer.concat([header, Buffer.from([name.length]), name]);
    }
    return sfnt(font.subarray(0, 4), tables);
}

export function withTrueTypeWidths(font, { advances, units = 1000, truncated = false }) {
    const tables = readTables(font);
    const table = tag => tables.find(t => t.tag === tag);
    table('head').bytes.writeUInt16BE(units, 18);
    table('hhea').bytes.writeUInt16BE(advances.length, 34);
    const data = Buffer.alloc(4 * advances.length + 2 * (3 - advances.length));
    advances.forEach((value, i) => data.writeUInt16BE(value, i * 4));
    table('hmtx').bytes = truncated ? data.subarray(0, -1) : data;
    return sfnt(font.subarray(0, 4), tables);
}

function sfnt(version, tables) {
    tables.sort((a, b) => a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0);
    const count = tables.length;
    const selector = Math.floor(Math.log2(count));
    const searchRange = 16 * 2 ** selector;
    const header = Buffer.alloc(12 + 16 * count);
    version.copy(header);
    header.writeUInt16BE(count, 4);
    header.writeUInt16BE(searchRange, 6);
    header.writeUInt16BE(selector, 8);
    header.writeUInt16BE(16 * count - searchRange, 10);
    const buffers = [header];
    let headOffset;
    let at = header.length;
    for (const [i, { tag, bytes }] of tables.entries()) {
        if (tag === 'head') {
            headOffset = at;
            bytes.writeUInt32BE(0, 8);
        }
        const record = 12 + 16 * i;
        header.write(tag, record, 4, 'ascii');
        header.writeUInt32BE(checksum(bytes), record + 4);
        header.writeUInt32BE(at, record + 8);
        header.writeUInt32BE(bytes.length, record + 12);
        const padding = Buffer.alloc((4 - bytes.length % 4) % 4);
        buffers.push(bytes, padding);
        at += bytes.length + padding.length;
    }
    const result = Buffer.concat(buffers);
    result.writeUInt32BE((0xb1b0afba - checksum(result)) >>> 0, headOffset + 8);
    return result;
}

export function makeNativeOpenTypeCff(font, options) {
    const tables = readTables(font).filter(({ tag }) => tag !== 'glyf' && tag !== 'loca');
    const maxp = tables.find(({ tag }) => tag === 'maxp');
    maxp.bytes = Buffer.from([0, 0, 0x50, 0, 0, 3]); // OpenType CFF maxp 0.5, three glyphs.
    tables.push({ tag: 'CFF ', bytes: makeNativeType1C(options) });
    return sfnt(Buffer.from('OTTO'), tables);
}

function number(value) {
    if (value >= -107 && value <= 107) return [value + 139];
    if (value >= 108 && value <= 1131) return [247 + ((value - 108) >> 8), (value - 108) & 255];
    const complement = -value - 108;
    if (complement >= 0 && complement <= 1023) return [251 + (complement >> 8), complement & 255];
    throw new RangeError(`Unexpected synthetic font operand ${value}.`);
}

function cipher(bytes, initial) {
    let state = initial;
    return Buffer.from(bytes.map(byte => {
        const encrypted = byte ^ (state >> 8);
        state = ((encrypted + state) * 52845 + 22719) & 0xffff;
        return encrypted;
    }));
}

const type1Commands = {
    hstem: [1], rlineto: [5], rrcurveto: [8], closepath: [9], callsubr: [10], return: [11],
    seac: [12, 6], sbw: [12, 7], div: [12, 12], callothersubr: [12, 16], pop: [12, 17],
    setcurrentpoint: [12, 33], hsbw: [13], endchar: [14], rmoveto: [21], vhcurveto: [30], hvcurveto: [31],
};

function nativeType1CharString(program) {
    const bytes = program.flatMap(item => {
        if (typeof item === 'number') return number(item);
        const command = type1Commands[item];
        if (!command) throw new RangeError(`Unexpected synthetic Type 1 command ${item}.`);
        return command;
    });
    return cipher(Buffer.from([1, 2, 3, 4, ...bytes]), 4330);
}

export function makeNativeType1({
    encoding = 'StandardEncoding def', names = ['A', 'space'], conditionalStemSnap = false, charstrings = {}, subrs = [],
    urwHintReplacement = false, otherSubrsDefinition = '', fontBBox = [0, 0, 520, 700], blueShift, counterControl = false,
    fontMatrix = [0.001, 0, 0, 0.001, 0, 0],
} = {}) {
    const clear = Buffer.from(`%!PS-AdobeFont-1.0: PdfaTest 1.0
11 dict begin
/FontName /PdfaTest def
/FontType 1 def
/FontMatrix [${fontMatrix.join(' ')}] readonly def
/FontBBox [${fontBBox.join(' ')}] readonly def
/PaintType 0 def
/Encoding ${encoding}
currentdict end
currentfile eexec
`);
    const stemSnap = conditionalStemSnap
        ? '/StemSnapH [18 22 26 30 34 36 40 44 48 52 54 62] systemdict /internaldict known\n'
            + '{1183615869 systemdict /internaldict get exec /StemSnapLength 2 copy known\n'
            + '{get 12 lt} {pop pop true} ifelse} {true} ifelse {pop [40 48]} if def\n'
        : '';
    const otherSubrs = urwHintReplacement
        ? '/OtherSubrs [{} {} {} {systemdict /internaldict known not {pop 3}\n'
            + '{1183615869 systemdict /internaldict get exec dup /startlock known {/startlock get exec}\n'
            + '{dup /strtlck known {/strtlck get exec} {pop 3} ifelse} ifelse} ifelse} executeonly] noaccess def\n'
        : otherSubrsDefinition;
    const blueShiftEntry = blueShift === undefined ? '' : `/BlueShift ${blueShift} def\n`;
    const counterEntries = counterControl ? '/LanguageGroup 1 def\n/RndStemUp false def\n' : '';
    const privateCapacity = 8 + Number(conditionalStemSnap) + Number(Boolean(otherSubrs))
        + Number(Boolean(blueShiftEntry)) + 2 * Number(counterControl);
    const start = Buffer.from(`1234dup /Private ${privateCapacity} dict dup begin\n`
        + '/RD {string currentfile exch readstring pop} executeonly def\n'
        + '/ND {noaccess def} executeonly def\n/NP {noaccess put} executeonly def\n'
        + '/lenIV 4 def\n/BlueValues [] def\n' + blueShiftEntry + counterEntries + stemSnap + otherSubrs + `/Subrs ${subrs.length} array`);
    const subrsHeader = Buffer.from(subrs.length ? '\n' : ' ');
    const subroutines = subrs.flatMap((program, index) => {
        if (!program) return [];
        const subroutine = nativeType1CharString(program);
        return [Buffer.from(`dup ${index} ${subroutine.length} RD `), subroutine, Buffer.from(' NP\n')];
    });
    const charstringsHeader = Buffer.from(`ND\n2 index /CharStrings ${names.length + 1} dict dup begin\n`);
    const character = name => {
        const path = name === 'space' ? []
            : [20, 0, 'rmoveto', 480, 0, 'rlineto', -240, 700, 'rlineto', -240, -700, 'rlineto', 'closepath'];
        const glyph = nativeType1CharString(charstrings[name] ?? [0, 600, 'hsbw', ...path, 'endchar']);
        return Buffer.concat([Buffer.from(`/${name} ${glyph.length} RD `), glyph, Buffer.from(' ND\n')]);
    };
    const end = Buffer.from('end\nend\nreadonly put\nnoaccess put\ndup /FontName get exch definefont pop\nmark currentfile closefile\n');
    const privateBytes = cipher(Buffer.concat([start, subrsHeader, ...subroutines, charstringsHeader,
        ...['.notdef', ...names].map(character), end]), 55665);
    const tail = Buffer.from('\n' + '0'.repeat(512) + '\ncleartomark\n');
    return {
        bytes: Buffer.concat([clear, privateBytes, tail]),
        lengths: `/Length1 ${clear.length} /Length2 ${privateBytes.length} /Length3 ${tail.length}`,
    };
}

function index(objects) {
    if (!objects.length) return Buffer.alloc(2);
    const header = Buffer.alloc(objects.length + 4);
    header.writeUInt16BE(objects.length);
    header[2] = 1;
    let offset = 1;
    for (const [i, object] of objects.entries()) {
        header[i + 3] = offset;
        offset += object.length;
    }
    header[objects.length + 3] = offset;
    return Buffer.concat([header, ...objects]);
}

export function makeNativeType1C({ format = 'standard', codes = [65, 66], privateGlyph = false, supplement = false } = {}) {
    const header = Buffer.from([1, 0, 4, 4]);
    const names = index([Buffer.from('PdfaTest')]);
    const strings = index(privateGlyph ? [Buffer.from('PrivateGlyph')] : []);
    const subroutines = index([]);
    const charsets = Buffer.alloc(5);
    charsets.writeUInt16BE(privateGlyph ? 391 : 34, 1);
    charsets.writeUInt16BE(1, 3);
    const encoding = format === 0 ? Buffer.from(supplement
        ? [0x80, codes.length, ...codes, 1, 66, 0, 34] : [0, codes.length, ...codes])
        : format === 1 ? Buffer.from([1, codes.length, ...codes.flatMap(code => [code, 0])]) : Buffer.alloc(0);
    const triangle = Buffer.from([...number(20), ...number(0), 21,
        ...[480, 0, -240, 700, -240, -700].flatMap(number), 5, 14]);
    const chars = index([Buffer.from([14]), triangle, Buffer.from([14])]);
    const privateDict = Buffer.from([...number(600), 20]);

    function integer(value) {
        return [28, value >> 8, value & 0xff];
    }
    function topDictionary(offset) {
        const charsetOffset = offset + encoding.length;
        const charStringsOffset = charsetOffset + charsets.length;
        return index([Buffer.from([
            ...[0, 0, 520, 700].flatMap(number), 5,
            ...integer(charsetOffset), 15,
            ...integer(format === 'standard' ? 0 : format === 'expert' ? 1 : offset), 16,
            ...integer(charStringsOffset), 17,
            ...integer(privateDict.length), ...integer(charStringsOffset + chars.length), 18,
        ])]);
    }
    const offset = header.length + names.length + topDictionary(0).length + strings.length + subroutines.length;
    return Buffer.concat([header, names, topDictionary(offset), strings, subroutines,
        encoding, charsets, chars, privateDict]);
}
