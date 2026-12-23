import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import yauzl from 'yauzl';

const ferd260Examples = {
    original: 'FeRD/AWV-Original vom 02.12.2026',
    pathVariable: 'FERD_SAMPLES_ZIP',
    expectedArchiveSha256: 'a1944c31295030d74bd94b01b4beafd31f46e47530b29df684857dd6559bcc86',
    profiles: [
        { folder: 'BASIC', name: 'BASIC', count: 3 },
        { folder: 'EN_16931', name: 'EN16931', count: 26 },
        { folder: 'EXTENDED', name: 'EXTENDED', count: 28 },
    ],
};

// Unlike the separate AWV examples, the full German release also contains
// legacy profiles, XRechnung, rule data, documentation and extra attachments.
const ferd260 = {
    original: 'FeRD-Komplettpaket für ZUGFeRD 2.6.0 DE',
    pathVariable: 'FERD_SAMPLES_260_ZIP',
    expectedArchiveSha256: '9d0ef87845a3cf5b710bfb0cbb10406e7412d417e95c05bad3d15cbaf3b8fd9e',
    baseFolder: 'Beispiele/',
    profiles: [
        { folder: '0. MINIMUM_nicht-mehr-unterstuetzt', name: 'MINIMUM', count: 2 },
        { folder: '1. BASIC-WL_nicht-mehr-unterstuetzt', name: 'BASIC-WL', count: 2 },
        { folder: '2. BASIC', name: 'BASIC', count: 3 },
        { folder: '3. EN16931', name: 'EN16931', count: 26 },
        { folder: '4. EXTENDED', name: 'EXTENDED', count: 28 },
        { folder: '5. XRECHNUNG', name: 'XRECHNUNG', count: 4 },
    ],
};

const ferd252 = {
    original: 'FNFE-Originalarchiv für ZUGFeRD 2.5.2',
    pathVariable: 'FERD_SAMPLES_252_ZIP',
    expectedArchiveSha256: 'ede1f8feed64fbbd82f067958baf3c30034243d6977093ad6956e7b1b8818f65',
    baseFolder: '5. ZUGFERD 2.5.2 - Example - Beispiele/',
    profiles: [
        { folder: '0. MINIMUM', name: 'MINIMUM', count: 2 },
        { folder: '1. BASIC WL', name: 'BASIC-WL', count: 2 },
        { folder: '2. BASIC', name: 'BASIC', count: 3 },
        { folder: '3. EN16931', name: 'EN16931', count: 25 },
        { folder: '4. EXTENDED', name: 'EXTENDED', count: 25 },
        { folder: '5. XRECHNUNG', name: 'XRECHNUNG', count: 4 },
    ],
};

export function loadFerdSamples(archivePath) {
    return loadSamples(archivePath, ferd260Examples);
}

export function loadFerd260Samples(archivePath) {
    return loadSamples(archivePath, ferd260);
}

export function loadFerd252Samples(archivePath) {
    return loadSamples(archivePath, ferd252);
}

async function loadSamples(archivePath, { original, pathVariable, expectedArchiveSha256, baseFolder = '', profiles }) {
    let archive;
    try {
        archive = await readFile(archivePath);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new Error(`Das FeRD-Originalarchiv fehlt unter "${archivePath}". Legen Sie das ZIP dort ab oder setzen Sie ${pathVariable} auf den Dateipfad.`, {
            cause: error,
        });
    }

    const archiveSha256 = createHash('sha256').update(archive).digest('hex');
    if (archiveSha256 !== expectedArchiveSha256) {
        throw new Error(`Das ZIP unter "${archivePath}" entspricht nicht dem ${original}. Erwartet ist SHA-256 ${expectedArchiveSha256}, erhalten wurde ${archiveSha256}.`);
    }

    const zip = await yauzl.fromBufferPromise(archive);
    const files = new Map();
    for await (const entry of zip.eachEntry()) {
        const name = entry.fileName;
        if (!name.startsWith(baseFolder) || name.split('/').at(-1).startsWith('._')) continue;
        if (name.endsWith('_fx.pdf') || name.endsWith('.xml')) {
            files.set(name, await buffer(await zip.openReadStreamPromise(entry)));
        }
    }

    const names = [...files.keys()].sort();
    const pdfs = [];
    const xmls = [];
    for (const { folder, name: profile, count } of profiles) {
        const prefix = baseFolder + folder + '/';
        const profileFiles = names.filter(name => name.startsWith(prefix));
        const profilePdfs = profileFiles.filter(name => name.endsWith('_fx.pdf'));
        const profileXmls = profileFiles.filter(name => name.endsWith('.xml'));
        if (profilePdfs.length !== count || profileXmls.length !== count) {
            throw new Error(`Für ${profile} werden je ${count} PDF- und XML-Muster erwartet. Das Archiv lieferte ${profilePdfs.length} PDF- und ${profileXmls.length} XML-Muster.`);
        }
        pdfs.push(...profilePdfs.map(name => ({ name, bytes: files.get(name), profile })));
        xmls.push(...profileXmls.map(name => ({ name, bytes: files.get(name), profile })));
    }
    return { archiveSha256, pdfs, xmls };
}
