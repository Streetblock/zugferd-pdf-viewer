// Local, explicit opt-in only. Never enumerate a directory or forward invoice
// contents, filenames, hashes or validator diagnostics to the test reporter.
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const decisions = new Map([
    ['passed', 'pass'], ['technical-error', 'fail'], ['historical-profile', 'unknown'],
    ['version-uncertain', 'unknown'], ['unsupported-profile', 'unknown']
]);

function validEntry(entry) {
    return entry && typeof entry.id === 'string' && /^V[0-9]{2}-[0-9]{3}$/.test(entry.id)
        && typeof entry.sha256 === 'string' && /^[a-f0-9]{64}$/.test(entry.sha256)
        && ['cii', 'ubl-invoice', 'ubl-creditnote'].includes(entry.syntax)
        && typeof entry.profileId === 'string' && entry.profileId.length > 0 && entry.profileId.length <= 512
        && decisions.has(entry.reason) && decisions.get(entry.reason) === entry.status;
}

async function readBounded(path, limit) {
    const original = await lstat(path);
    if (!original.isFile() || original.size < 1 || original.size > limit) throw new Error();
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const current = await file.stat();
        if (!current.isFile() || current.dev !== original.dev || current.ino !== original.ino) throw new Error();
        const bytes = Buffer.alloc(original.size + 1);
        let offset = 0;
        while (offset < bytes.length) {
            const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, null);
            if (!bytesRead) break;
            offset += bytesRead;
        }
        if (offset !== original.size) throw new Error();
        return bytes.subarray(0, offset);
    } finally { await file.close(); }
}

async function run(directory, kind) {
    const root = await realpath(directory);
    const repo = await realpath(fileURLToPath(new URL('../', import.meta.url)));
    const fromRepo = relative(repo, root);
    if (!isAbsolute(fromRepo) && fromRepo !== '..' && !fromRepo.startsWith('..' + sep)) {
        return { error: 'Der lokale Korpus muss außerhalb des Viewer-Repositories liegen.' };
    }
    const manifest = JSON.parse(await readBounded(join(root, 'manifest.json'), 256 * 1024));
    if (manifest?.version !== 1 || manifest.kind !== kind || !Array.isArray(manifest.cases)
        || !manifest.cases.length || manifest.cases.length > 256 || !manifest.cases.every(validEntry)) {
        return { error: 'Korpusart, Version, Fallliste oder Sollwerte ungültig.' };
    }
    const { cases } = manifest;
    const vendors = new Set(cases.map(c => c.id.slice(0, 3)));
    if (vendors.size < 2 || new Set(cases.map(c => c.id)).size !== cases.length
        || new Set(cases.map(c => c.sha256)).size !== cases.length) {
        return { error: 'Zwei Herstellerkürzel sowie eindeutige Fall-IDs und Prüfsummen erforderlich.' };
    }
    const { createValidator, MAX_XML_BYTES } = await import('../src/xml-validator/node.mjs');
    const validator = await createValidator();
    try {
        for (const [i, entry] of cases.entries()) {
            const failure = message => ({ error: 'Fall ' + (i + 1) + ' · ' + message });
            let bytes;
            try { bytes = await readBounded(join(root, entry.id + '.xml'), MAX_XML_BYTES); }
            catch { return failure('XML fehlt, ist zu groß oder keine reguläre Datei.'); }
            if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) {
                return failure('XML-Prüfsumme weicht ab.');
            }
            const result = await validator.validateInvoice(bytes);
            const report = result.xmlValidation;
            if (result.xmlSha256 !== entry.sha256 || report.sourceSha256 !== entry.sha256) {
                return failure('Prüfbericht stimmt nicht mit den XML-Bytes überein.');
            }
            if ((report.syntax ?? 'cii') !== entry.syntax || report.profileId !== entry.profileId) {
                return failure('Syntax oder Profilkennung weicht ab.');
            }
            if (result.assessment.status !== entry.status || result.summary.status !== entry.status
                || result.assessment.reason !== entry.reason) {
                return failure('Technische Entscheidung oder Begründung weicht ab.');
            }
        }
        return { cases: cases.length, vendors: vendors.size };
    } finally { validator.dispose(); }
}

// libxml, XSLT processors and parse errors can quote arbitrary XML text. A
// dedicated process with closed output streams returns only fixed diagnostics.
export async function verifyPracticeCorpus(directory, kind = 'anonymized') {
    if (!directory || !isAbsolute(directory)) throw new Error('PRACTICE_XML_DIR muss ein absoluter Verzeichnispfad sein.');
    if (!['anonymized', 'synthetic'].includes(kind)) throw new Error('Unbekannte Korpusart.');
    const result = await new Promise(resolve => {
        let reply;
        const child = fork(fileURLToPath(import.meta.url), ['--practice-worker'], {
            execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], timeout: 300000
        });
        child.once('error', () => resolve());
        child.once('message', data => { reply = data; });
        child.once('exit', code => resolve(code === 0 ? reply : undefined));
        child.send({ directory, kind });
    });
    if (!result) throw new Error('Lokaler Korpus konnte nicht geprüft werden.');
    if (result.error) throw new Error(result.error);
    return result;
}

if (process.argv[2] === '--practice-worker' && process.send) {
    process.once('message', async ({ directory, kind }) => {
        try { process.send(await run(directory, kind)); }
        catch { process.exitCode = 1; }
        finally { process.disconnect(); }
    });
}
