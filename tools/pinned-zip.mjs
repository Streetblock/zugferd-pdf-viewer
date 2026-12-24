import { createHash } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import yauzl from 'yauzl';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Verify the entire archive before parsing any names or inflating entries.
export async function readPinnedZip(bytes, expected, include = () => true) {
    if (!bytes || sha256(bytes) !== expected) throw new Error('Unbekanntes Archiv. Erwartete SHA-256 ' + expected);
    const zip = await yauzl.fromBufferPromise(bytes);
    const files = new Map();
    for await (const entry of zip.eachEntry()) {
        const name = entry.fileName;
        if (name.endsWith('/') || !include(name)) continue;
        if (files.has(name)) throw new Error('Doppelter ZIP-Eintrag ' + name);
        files.set(name, await buffer(await zip.openReadStreamPromise(entry)));
    }
    return files;
}
