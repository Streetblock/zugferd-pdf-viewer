// Offline development setup. No downloads, Java invocation or application code.
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleHash, defaultBundle } from './kosit-bundle.mjs';
import { readPinnedZip, sha256 } from './pinned-zip.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const jar = 'validator-1.6.3-standalone.jar';
const config = 'xrechnung-3.0.2-validator-configuration-2026-08-31.zip';
const configHash = '2530cd107c414511c5d0462ec10f886910395abfca820db82e83d70bf01221a8';

async function installationFiles(source) {
    const bundle = await readPinnedZip(await readFile(source), bundleHash, name => name === jar || name === config);
    const resources = await readPinnedZip(bundle.get(config), configHash);
    const files = new Map([
        ['tools/kosit-validator-1.6.3.jar', bundle.get(jar)],
        ['.test-artifacts/xrechnung-2026-08-31.zip', bundle.get(config)],
    ]);
    for (const [name, bytes] of resources) {
        if (name.split('/').some(part => !/^[a-zA-Z0-9._-]+$/.test(part) || part === '.' || part === '..')) {
            throw new Error('Unzulässiger ZIP-Pfad ' + name);
        }
        files.set('.test-artifacts/kosit-config/' + name, bytes);
    }
    const lock = JSON.parse(await readFile(path.join(root, 'rules/xrechnung/reference-lock.json'), 'utf8'));
    for (const [name, hash] of Object.entries(lock.files)) {
        if (!files.get(name) || sha256(files.get(name)) !== hash) throw new Error('KoSIT-Prüfsumme stimmt nicht für ' + name);
    }
    return files;
}

async function existing(target) {
    try { return await lstat(target); }
    catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return null;
    }
}

// Check every destination before writing anything. Reject symlinks even when
// their current targets match. Create missing files with exclusive access.
async function install(files) {
    const directories = new Set();
    const missing = new Map();
    for (const [name, bytes] of files) {
        let parent = root;
        for (const part of name.split('/').slice(0, -1)) {
            parent = path.join(parent, part);
            if (directories.has(parent)) continue;
            const stat = await existing(parent);
            if (stat && !stat.isDirectory()) throw new Error('Kein reguläres Verzeichnis ' + parent);
            directories.add(parent);
        }
        const target = path.join(root, name);
        const stat = await existing(target);
        if (!stat) missing.set(target, bytes);
        else if (!stat.isFile() || stat.size !== bytes.length || !(await readFile(target)).equals(bytes)) {
            throw new Error('Vorhandene Datei bleibt unverändert. Bitte prüfen Sie ' + target);
        }
    }
    for (const [target, bytes] of missing) {
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, bytes, { flag: 'wx' });
    }
    console.log(`KoSIT 1.6.3 · ${missing.size} Dateien installiert, ${files.size - missing.size} bereits geprüft vorhanden.`);
}

if (process.argv.length > 3) throw new Error('Aufruf mit node tools/install-kosit.mjs [Bundle.zip]');
await install(await installationFiles(process.argv[2] ?? defaultBundle));
