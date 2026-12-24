import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { AttachmentView, downloadName } from '../src/attachment-view.mjs';

test('Attachment download names retain normal filenames and strip paths and unsafe suffixes', () => {
    for (const [name, expected] of [
        ['Aufmass.png', 'Aufmass.png'], ['..\\Unterlagen\\Größe.pdf', 'Größe.pdf'], ['../../foo/Beleg.ods', 'Beleg.ods'],
        ['a\u202eb.txt', 'a_b.txt'], ['rechnung.pdf.exe', 'rechnung.pdf.exe.bin'], ['logo.svg', 'logo.svg.bin'],
        ['../', 'Anlage.bin'], ['...', 'Anlage.bin'], ['a\0b.jpg', 'a_b.jpg'], ['NUL.txt', '_NUL.txt'],
    ]) assert.equal(downloadName(name), expected, name);
    assert.ok(downloadName('a'.repeat(500) + '.js').endsWith('.js.bin'));
    const long = downloadName('😀'.repeat(200) + '.pdf  ..');
    assert.ok(long.endsWith('.pdf') && Buffer.byteLength(long) <= 240);
    assert.equal(downloadName('Beleg' + ' '.repeat(40000) + '.txt').endsWith('.txt'), true);
});

test('The view keeps names inert, distinct downloads byte-exact and rendering separate from report state', async t => {
    const { window } = new JSDOM(await readFile(new URL('../index.html', import.meta.url), 'utf8'));
    t.after(() => window.close());
    const previous = globalThis.document;
    globalThis.document = window.document;
    t.after(() => {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    });
    const downloads = [], view = new AttachmentView((blob, name) => downloads.push({ blob, name }));
    const first = Buffer.from('Beleg'), second = Buffer.from([0, 3, 0, 201]);
    const src = { kind: 'pdf', filename: 'Anlage.txt', description: '<img src="x" onerror="alert(1)">', reference: '5R' };
    view.render({ files: [
        { bytes: first, sha256: 'a', sources: [src, { ...src, kind: 'xml', filename: 'kopie.txt' }] },
        { bytes: second, sha256: 'b', sources: [src] },
    ], issues: ['Ein weiterer Anhang ist nicht lesbar.'] });
    const section = document.querySelector('#attachments');
    assert.equal(section.hidden, false);
    assert.equal(section.querySelectorAll('.attachment-row').length, 2);
    assert.equal(section.querySelectorAll('.attachment-open').length, 1);
    assert.equal(section.querySelectorAll('.attachment-origin').length, 3);
    assert.equal(section.querySelector('img'), null);
    assert.match(section.textContent, /<img src/);
    assert.match(section.textContent, /nicht lesbar/);
    for (const link of section.querySelectorAll('.attachment-download, .attachment-alias')) link.click();
    assert.deepEqual(downloads.map(d => d.name), ['Anlage.txt', 'kopie.txt', 'Anlage.txt']);
    for (const [i, { blob }] of downloads.entries()) {
        assert.equal(blob.type, 'application/octet-stream');
        assert.deepEqual(Buffer.from(await blob.arrayBuffer()), i === 2 ? second : first);
    }
    view.clear();
    assert.ok(section.hidden);
    assert.equal(section.querySelector('#attachment-list').childElementCount, 0);
    assert.doesNotMatch(section.textContent, /Anlage.txt|nicht lesbar/);
});
