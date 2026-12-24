import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import { inspectSpreadsheet } from '../src/hybrid-spreadsheets.mjs';
import { formatEvidence, inspectFormat } from '../src/hybrid-formats.mjs';

const parser = new (new JSDOM('').window.DOMParser)();
const inspect = bytes => inspectSpreadsheet(bytes, text => parser.parseFromString(text, 'application/xml'));

function zip(files) {
    const headers = [], directory = [];
    let offset = 0;
    for (const [part, text] of files) {
        const name = Buffer.from(part), raw = Buffer.from(text);
        const method = part === 'mimetype' ? 0 : 8;
        const data = method ? deflateRawSync(raw) : raw;
        const local = Buffer.alloc(30), central = Buffer.alloc(46);
        local.writeUInt32LE(0x04034b50);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(method, 8);
        local.writeUInt32LE(crc32(raw), 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(raw.length, 22);
        local.writeUInt16LE(name.length, 26);
        central.writeUInt32LE(0x02014b50);
        local.copy(central, 6, 4);
        central.writeUInt32LE(offset, 42);
        headers.push(local, name, data);
        directory.push(central, name);
        offset += local.length + name.length + data.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(files.length, 8);
    end.writeUInt16LE(files.length, 10);
    end.writeUInt32LE(Buffer.concat(directory).length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...headers, ...directory, end]);
}

const workbook = [
    ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>'],
    ['_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" ' +
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="A"/></sheets></workbook>'],
];
const calc = [
    ['mimetype', 'application/vnd.oasis.opendocument.spreadsheet'],
    ['META-INF/manifest.xml', '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
        '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/></manifest:manifest>'],
    ['content.xml', '<document-content xmlns="urn:oasis:names:tc:opendocument:xmlns:office:1.0"><body><spreadsheet/></body></document-content>'],
];

test('ZIP recognition checks compressed package XML and distinguishes XLSX, ODS and non-spreadsheets', async () => {
    assert.equal(await inspect(zip(workbook)), 'xlsx');
    assert.equal(await inspect(zip(calc)), 'ods');
    assert.equal(await inspect(zip([['hello.txt', 'test']])), 'unsupported');
    for (const other of ['ms-excel.sheet.macroEnabled', 'openxmlformats-officedocument.wordprocessingml.document']) {
        const parts = workbook.map(([name, text]) => [name, text.replace('openxmlformats-officedocument.spreadsheetml.sheet', other)]);
        assert.equal(await inspect(zip(parts)), 'unsupported');
    }
    assert.equal(await inspect(zip([['mimetype', 'application/vnd.oasis.opendocument.text']])), 'unsupported');
    assert.equal(await inspect(Buffer.from('other text')), null);
});

test('XLSX uses the internal officeDocument target and resolves Override before Default (ECMA-376-2 §7.2.3.5)', async () => {
    const main = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
    const byExtension = `<Default Extension="XML" ContentType="${main}"/>`;
    const explicit = `<Override PartName="/XL/Workbook.xml" ContentType="${main}"/>`;
    const sample = (entries, target = 'Target="/xl/workbook.xml"', extra = []) => zip([
        [workbook[0][0], workbook[0][1].replace(/<Override .*?\/>/, entries)],
        [workbook[1][0], workbook[1][1].replace('Target="xl/workbook.xml"', target)],
        workbook[2], ...extra,
    ]);
    assert.equal(await inspect(sample(byExtension)), 'xlsx');
    assert.equal(await inspect(sample(byExtension, 'Target="/XL/WORKBOOK.xml"')), 'xlsx');
    assert.equal(await inspect(sample(explicit + byExtension.replace(main, 'application/xml'))), 'xlsx');
    assert.equal(await inspect(sample(byExtension + explicit.replace(main, 'application/xml'))), 'unsupported');
    assert.equal(await inspect(sample(byExtension + explicit.replace(main, 'application/vnd.ms-excel.sheet.macroEnabled.main+xml'))), 'unsupported');
    for (const bad of [sample(byExtension + byExtension.replace('XML', 'xml')),
        sample(explicit + explicit.replace('XL', 'xl')), sample(byExtension, 'TargetMode="External" Target="/xl/workbook.xml"'),
        sample(byExtension, 'Target="/missing.xml"'), sample(byExtension + explicit.replace('Workbook', 'Missing')),
        sample(byExtension, undefined, [['xl/other.xml', workbook[2][1]]])]) {
        assert.equal(await inspect(bad), 'unknown');
    }
});

test('Spoofed, corrupt and oversized ZIP evidence stays unresolved', async () => {
    const badName = zip(workbook);
    badName[30] ^= 1;
    const badMime = zip(calc);
    badMime[38] ^= 1;
    const workbookPart = text => zip([...workbook.slice(0, 2), ['xl/workbook.xml', text]]);
    const badTarget = zip(workbook.map(([name, text]) => [name, text.replace('Target="xl/workbook.xml"', 'Target="word/document.xml"')]));
    const badManifest = zip(calc.map(([name, text]) => [name, text.replace('manifest:full-path="/"', 'manifest:full-path="other"')]));
    for (const file of [badName, badMime, zip(workbook).subarray(0, -1), zip([...workbook, workbook[0]]),
        badTarget, badManifest, zip(calc.slice(0, 2)), workbookPart('<workbook/>'), workbookPart('<!DOCTYPE fake><fake/>'),
        workbookPart('a'.repeat(1024 * 1024 + 1)), zip([...calc, ...workbook])]) {
        assert.equal(await inspect(file), 'unknown');
    }
});

function cfb(name) {
    // One FAT sector, one directory sector and one eight-sector BIFF stream.
    const b = Buffer.alloc(11 * 512);
    b.set(Buffer.from('d0cf11e0a1b11ae1', 'hex'));
    for (const [pos, value] of [[26, 3], [28, 0xfffe], [30, 9], [32, 6]]) b.writeUInt16LE(value, pos);
    b.writeUInt32LE(1, 44);
    b.writeUInt32LE(1, 48);
    b.writeUInt32LE(4096, 56);
    b.writeUInt32LE(0xfffffffd, 512);
    b.writeUInt32LE(0xfffffffe, 516);
    for (let i = 2; i < 10; i++) b.writeUInt32LE(i === 9 ? 0xfffffffe : i + 1, 512 + 4 * i);
    b[1024 + 66] = 5;
    b.writeUInt32LE(1, 1024 + 76);
    b.write(name, 1152, 'utf16le');
    b.writeUInt16LE((name.length + 1) * 2, 1152 + 64);
    b[1152 + 66] = 2;
    b.fill(255, 1152 + 68, 1152 + 80);
    b.writeUInt32LE(2, 1152 + 116);
    b.writeUInt32LE(4096, 1152 + 120);
    b.set([9, 8, 16, 0, 0, 6, 5, 0], 1536);
    return b;
}

test('XLS needs a reachable workbook and BIFF globals, with bounded directory and FAT links', async () => {
    assert.equal(await inspect(cfb('Workbook')), 'xls');
    assert.equal(await inspect(cfb('WordDocument')), 'unsupported');
    assert.equal(await inspect(cfb('EncryptedPackage')), 'unknown');
    for (const [offset, value] of [[1536, 0], [1152 + 68, 1], [516, 1], [520, 2], [1024 + 76, 0xffffffff]]) {
        const file = cfb('Workbook');
        file.writeUInt32LE(value, offset);
        assert.equal(await inspect(file), 'unknown');
    }
});

test('BR-HYBRID-19 compares actual spreadsheet contents to the declared media type', async () => {
    for (const [bytes, format, mime] of [
        [cfb('Workbook'), 'xls', 'application/vnd.ms-excel'],
        [zip(workbook), 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        [zip(calc), 'ods', 'application/vnd.oasis.opendocument.spreadsheet'],
    ]) {
        const detected = await inspectFormat(bytes, null, value => parser.parseFromString(value, 'application/xml'));
        assert.equal(detected, format);
        const status = value => formatEvidence(detected, { key: 'F', stream: { bytes, subtype: { type: 'name', value } } }).status;
        assert.equal(status(mime), 'pass');
        assert.equal(status('application/zip'), 'fail');
    }
});

test('Small XLS workbooks use a separate mini FAT and a root mini stream', async () => {
    const b = cfb('Workbook');
    for (const [pos, value] of [[60, 3], [64, 1], [520, 0xfffffffe], [524, 0xfffffffe],
        [1024 + 116, 2], [1024 + 120, 128], [1152 + 116, 0], [1152 + 120, 100],
        [2048, 1], [2052, 0xfffffffe]]) b.writeUInt32LE(value, pos);
    assert.equal(await inspect(b), 'xls');
    b.writeUInt32LE(0, 2048);
    assert.equal(await inspect(b), 'unknown');
});
