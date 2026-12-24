import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverHistoricalReleases, readHistoricalAsset, selectHistoricalFiles } from '../src/xml-validator/historical-browser.mjs';
import { assetHashes, cenAsset, historicalArchives, historicalAssets } from '../src/xml-validator/historical-profiles.mjs';

const base = new URL('https://viewer.invalid/sub/path/rules/');
const file = name => new File(['{"text":"Prüfung"}'], name.split('/').pop());

test('Static discovery ignores external paths, unrecognised editions and incomplete shared plans', async t => {
    const assets = ['https://other.invalid/plan', '../rules/historical/BASIC.json', ...historicalAssets('2.5.1'),
        ...historicalAssets('2.2').filter(n => n !== cenAsset('2.2')), ...historicalAssets('2.1.1'), ...historicalAssets('2.1.1')];
    const request = t.mock.method(globalThis, 'fetch', async () => Response.json({
        version: 1, assets, historicalReleases: ['2.1', '2.2', '2.3.1'], baseUrl: 'https://other.invalid/',
    }));
    assert.deepEqual(await discoverHistoricalReleases(base), ['2.1.1', '2.5.1']);
    assert.equal(request.mock.callCount(), 1);
    const [url, options] = request.mock.calls[0].arguments;
    assert.equal(url.href, base + 'historical/manifest.json');
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-cache');
});

test('Discovery tolerates absent packages and rejects an invalid or oversized inventory', async t => {
    const assets = historicalAssets('2.1');
    let body;
    t.mock.method(globalThis, 'fetch', async () => body);
    body = new Response('', { status: 404 });
    assert.deepEqual(await discoverHistoricalReleases(base), []);
    for (body of [new Response('<html>fallback</html>'), new Response('', { status: 500 }),
        Response.json({ version: 2, assets }), Response.json({ version: 1, assets: [...assets, null] }),
        Response.json({ version: 1, assets, extra: 'x'.repeat(16384) })]) {
        await assert.rejects(discoverHistoricalReleases(base), /nicht lesbar/);
    }
});

test('Selecting a prepared directory needs no catalogue and never reads unused rules', () => {
    const selection = Object.keys(assetHashes).map(name => ({
        name: name.split('/').pop(), size: 10, text: () => assert.fail('Read before opt-in'),
    }));
    const { files, releases } = selectHistoricalFiles([file('manifest.json'), file('unknown.json'), ...selection]);
    assert.deepEqual(releases, Object.keys(historicalArchives));
    assert.deepEqual([...files.keys()], Object.keys(assetHashes));
    assert.deepEqual(selectHistoricalFiles(historicalAssets('2.1').map(file)).releases, ['2.1']);
});

test('Local selection requires a full set and unambiguous bounded filenames', () => {
    const selection = historicalAssets('2.2').map(file);
    const [first, ...rest] = selection;
    assert.throws(() => selectHistoricalFiles(rest), /vollständige Ausgabe/);
    assert.throws(() => selectHistoricalFiles([...rest, { name: '../' + first.name, size: 1 }]), /vollständige Ausgabe/);
    assert.throws(() => selectHistoricalFiles([...selection, first]), /mehrfach/);
    for (const size of [0, 32 * 1024 * 1024 + 1]) {
        assert.throws(() => selectHistoricalFiles([...rest, { name: first.name, size }]), /leer oder zu groß/);
    }
});

test('Local files replace hosted history without fallback or requests for unknown names', async t => {
    const request = t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected request'));
    const { files } = selectHistoricalFiles(historicalAssets('2.1').map(file));
    assert.equal(await readHistoricalAsset('historical/BASIC.json', files, base), '{"text":"Prüfung"}');
    await assert.rejects(readHistoricalAsset('historical/BASIC-2.2.json', files, base), /nicht verfügbar/);
    await assert.rejects(readHistoricalAsset('historical/../external.json', null, base), /Unbekannte/);
    assert.equal(request.mock.callCount(), 0);
});

test('Hosted plans require same-origin, non-redirected, bounded UTF-8 responses', async t => {
    const name = 'historical/EN16931-2.1.json';
    const bytes = new TextEncoder().encode('Prüfung');
    let body = new Response(new ReadableStream({ start(controller) {
        controller.enqueue(bytes.slice(0, 3));
        controller.enqueue(bytes.slice(3));
        controller.close();
    } }));
    const request = t.mock.method(globalThis, 'fetch', async () => body);
    assert.equal(await readHistoricalAsset(name, null, base), 'Prüfung');
    const [url, options] = request.mock.calls[0].arguments;
    assert.equal(url.href, base + name);
    assert.equal(options.mode, 'same-origin');
    assert.equal(options.redirect, 'error');
    body = new Response('', { status: 404 });
    await assert.rejects(readHistoricalAsset(name, null, base), /nicht verfügbar/);
    body = new Response(new Uint8Array([0xff]));
    await assert.rejects(readHistoricalAsset(name, null, base), TypeError);
});
