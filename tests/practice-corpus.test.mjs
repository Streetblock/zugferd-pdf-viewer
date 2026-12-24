import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyPracticeCorpus } from './practice-corpus.mjs';

const read = name => readFile(new URL('fixtures/' + name + '.xml', import.meta.url), 'utf8');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const cii = 'urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basic';
const xr = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';

async function synthetic(t) {
    const dir = await mkdtemp(join(tmpdir(), 'practice-test-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const first = await read('invoice-basic');
    const second = await read('invoice-xrechnung-ubl');
    const bad = second.replace('>119.00</cbc:PayableAmount>', '>118.99</cbc:PayableAmount>');
    const cases = [
        { id: 'V01-001', sha256: sha(first), syntax: 'cii', profileId: cii, status: 'pass', reason: 'passed' },
        { id: 'V02-001', sha256: sha(second), syntax: 'ubl-invoice', profileId: xr, status: 'pass', reason: 'passed' },
        { id: 'V02-002', sha256: sha(bad), syntax: 'ubl-invoice', profileId: xr, status: 'fail', reason: 'technical-error' }
    ];
    const save = data => writeFile(join(dir, 'manifest.json'), JSON.stringify({ version: 1, kind: 'synthetic', cases: data }));
    await save(cases);
    for (const [i, xml] of [first, second, bad].entries()) await writeFile(join(dir, cases[i].id + '.xml'), xml);
    return { dir, cases, save, run: () => verifyPracticeCorpus(dir, 'synthetic') };
}

test('Synthetic CII and UBL controls verify pass and fail without counting as anonymized practice documents', async t => {
    const { dir, run } = await synthetic(t);
    await writeFile(join(dir, 'unlisted.xml'), '<broken>');
    assert.deepEqual(await run(), { cases: 3, vendors: 2 });
    await assert.rejects(verifyPracticeCorpus(dir), /Korpusart/);
    await assert.rejects(verifyPracticeCorpus(''), /PRACTICE_XML_DIR/);
    await assert.rejects(verifyPracticeCorpus('.'), /absoluter/);
});

test('Corpus rejects ambiguous provenance, path traversal and missing or insufficient expectations', async t => {
    const { cases: [a, b], save, run } = await synthetic(t);
    for (const data of [[], [a], [a, { ...b, id: 'V01-002' }], [a, { ...b, sha256: a.sha256 }],
        [a, { ...b, id: '../other' }], [a, { ...b, status: undefined }], [a, { ...b, status: 'unknown', reason: 'engine-error' }]]) {
        await save(data);
        await assert.rejects(run(), /Sollwerte|Herstellerkürzel/);
    }
});

test('Independent expected metadata, technical decision and source bytes are all binding', async t => {
    const { dir, cases: [a, b], save, run } = await synthetic(t);
    await save([{ ...a, syntax: 'ubl-creditnote' }, b]);
    await assert.rejects(run(), /Fall 1 · Syntax/);
    await save([{ ...a, profileId: xr }, b]);
    await assert.rejects(run(), /Fall 1 · Syntax/);
    await save([{ ...a, status: 'fail', reason: 'technical-error' }, b]);
    await assert.rejects(run(), /Fall 1 · Technische/);
    await save([a, b]);
    await writeFile(join(dir, 'V01-001.xml'), '<secret>');
    await assert.rejects(run(), { message: 'Fall 1 · XML-Prüfsumme weicht ab.' });
    await writeFile(join(dir, 'manifest.json'), 'private-parser-diagnostic');
    await assert.rejects(run(), { message: 'Lokaler Korpus konnte nicht geprüft werden.' });
});

test('A listed link cannot include any other file or directory', async t => {
    const { dir, run } = await synthetic(t);
    const file = join(dir, 'V01-001.xml');
    await rm(file);
    if (process.platform === 'win32') {
        // A junction is available without the Windows symlink privilege.
        const target = join(dir, 'other');
        await mkdir(target);
        await symlink(target, file, 'junction');
    } else await symlink('V02-001.xml', file);
    await assert.rejects(run(), /keine reguläre Datei/);
});
