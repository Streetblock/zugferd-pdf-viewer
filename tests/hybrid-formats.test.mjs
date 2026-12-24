import assert from 'node:assert/strict';
import test from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { inspectFormat } from '../src/hybrid-formats.mjs';

function chunk(type, data = Buffer.alloc(0)) {
    const bytes = Buffer.alloc(data.length + 12);
    bytes.writeUInt32BE(data.length);
    bytes.write(type, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
}

const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const header = (depth, color) => chunk('IHDR', Buffer.of(0, 0, 0, 1, 0, 0, 0, 1, depth, color, 0, 0, 0));
const gray = header(8, 0), indexed = header(1, 3);
const pixels = deflateSync(Buffer.of(0, 0));
const data = chunk('IDAT', pixels), end = chunk('IEND');
const palette = chunk('PLTE', Buffer.of(255, 0, 0));
const text = chunk('tEXt', Buffer.from('Title\0Sample'));
const image = (...chunks) => Buffer.concat([signature, ...chunks]);

test('PNG recognizes critical chunks, a palette and the zlib header split across consecutive IDATs', async () => {
    assert.equal(await inspectFormat(image(gray, data, end)), 'png');
    const chunks = [indexed, palette, chunk('IDAT', pixels.subarray(0, 1)), chunk('IDAT'),
        chunk('IDAT', pixels.subarray(1)), text, end];
    assert.equal(await inspectFormat(image(...chunks)), 'png');
});

test('PNG rejects malformed headers, palette and data even with freshly computed CRCs', async () => {
    const invalid = [header(4, 2), header(16, 3), header(8, 1), chunk('IHDR', Buffer.alloc(12))];
    for (const [offset, value] of [[3, 0], [4, 128], [10, 1], [11, 1], [12, 2]]) {
        const fields = Buffer.from(gray.subarray(8, -4));
        fields[offset] = value;
        invalid.push(chunk('IHDR', fields));
    }
    for (const first of invalid) assert.equal(await inspectFormat(image(first, data, end)), 'unsupported');
    for (const parts of [
        [text, gray, data], [gray, gray, data], [gray, palette, data], [indexed, data],
        [indexed, chunk('PLTE', Buffer.alloc(9)), data], [indexed, palette, palette, data],
        [gray, chunk('ABCD'), data], [gray, chunk('abct'), data], [gray], [gray, chunk('IDAT')],
        [gray, chunk('IDAT'), text, data], [gray, data, text, data], [gray, chunk('IDAT', Buffer.alloc(12))],
    ]) assert.equal(await inspectFormat(image(...parts, end)), 'unsupported');
});

test('PNG requires complete chunks, all CRCs and the exact end of the stream', async () => {
    const good = image(gray, text, data, end);
    for (const offset of [signature.length + gray.length, good.length - data.length - end.length,
        good.length - end.length, good.length]) {
        const broken = Buffer.from(good);
        broken[offset - 1] ^= 1;
        assert.equal(await inspectFormat(broken), 'unsupported');
    }
    for (const broken of [signature, good.subarray(0, -1), image(gray, data), image(gray, data, end, end),
        image(gray, data, chunk('IEND', Buffer.of(1))), image(gray, data, end, Buffer.of(0))]) {
        assert.equal(await inspectFormat(broken), 'unsupported');
    }
});
