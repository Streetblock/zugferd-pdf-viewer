import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server.mjs';
import { historicalManifest } from '../tools/historical-manifest.mjs';
import { historicalArchives, historicalAssets } from '../src/xml-validator/historical-profiles.mjs';
import { EN_ASSET_PATHS } from '../src/xml-validator/en16931.mjs';
import { XR_ASSET_PATHS } from '../src/xml-validator/xrechnung-archives.mjs';
import { UBL_ASSETS, UBL_PACKS } from '../src/xml-validator/ubl-profiles.mjs';
import { PROFILE_PACKS, ruleAssets } from '../src/xml-validator/profiles.mjs';

test('Historical inventory lists only known files and retains earlier partial installations', async t => {
    const dir = await mkdtemp(join(tmpdir(), 'viewer-inventory-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const target = join(dir, 'historical');
    assert.deepEqual(historicalManifest(target), { version: 1, assets: [] });
    await mkdir(target);
    await mkdir(join(target, 'EXTENDED-2.2.json'));
    for (const name of ['manifest.json', 'unknown.json', 'ZF22_DE.zip', 'BASIC.json']) {
        await writeFile(join(target, name), '{}');
    }
    assert.deepEqual(historicalManifest(target), { version: 1, assets: ['historical/BASIC.json'] });
    for (const asset of historicalAssets('2.1')) await writeFile(join(dir, asset), '{}');
    assert.deepEqual(historicalManifest(target).assets, historicalAssets('2.1').sort());
    for (const asset of historicalAssets('2.1.1')) await writeFile(join(dir, asset), '{}');
    const expected = [...new Set(['2.1', '2.1.1'].flatMap(historicalAssets))].sort();
    assert.deepEqual(historicalManifest(target).assets, expected);
});

test('Normal viewer serves files with reference validation disabled', async t => {
    const server = createServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const url = `http://127.0.0.1:${server.address().port}`;
    const health = await (await fetch(url + '/api/health')).json();
    assert.equal(health.available, false);
    assert.ok(Array.isArray(health.historicalReleases));
    assert.equal(health.historicalXml, health.historicalReleases.length > 0);
    const catalog = await fetch(url + '/rules/historical/manifest.json');
    assert.equal(catalog.status, 200);
    assert.equal(catalog.headers.get('Cache-Control'), 'no-store');
    const manifest = await catalog.json();
    assert.equal(manifest.version, 1);
    assert.deepEqual(Object.keys(historicalArchives).filter(release =>
        historicalAssets(release).every(name => manifest.assets.includes(name))), health.historicalReleases);
    assert.equal((await fetch(url + '/rules/historical/unknown.json')).status, 404);
    assert.equal((await fetch(url + '/rules/historical/ZUGFeRD21_DE.zip')).status, 404);
    for (const asset of new Set(health.historicalReleases.flatMap(historicalAssets))) {
        const response = await fetch(url + '/rules/' + asset);
        assert.equal(response.status, 200, asset);
        await response.body.cancel();
    }
    assert.equal((await fetch(url + '/')).status, 200);
    for (const asset of ['/src/pdf-validation.mjs', '/src/hybrid-validation.mjs', '/src/pdfa-validation.mjs', '/src/pdfa-xml.mjs', '/src/pdfa-xmp.mjs',
        '/src/xml-validator/historical-browser.mjs', '/src/xml-validator/historical-profiles.mjs',
        '/src/hybrid-xmp.mjs', '/src/hybrid-attachments.mjs', '/src/xmp-values.mjs',
        '/src/hybrid-binding.mjs', '/src/hybrid-representations.mjs',
        '/src/invoice-attachments.mjs', '/src/attachment-view.mjs', '/src/attachment-preview.mjs',
        '/src/hybrid-formats.mjs', '/src/hybrid-spreadsheets.mjs', '/src/hybrid-supplements.mjs', '/src/hybrid-text.mjs',
        '/src/pdfa-xmp-packet.mjs', '/src/pdfa-xmp-rdf.mjs', '/vendor/pdfjs/pdf.mjs', '/vendor/pdfjs/pdf.worker.mjs', '/vendor/pdfjs/manifest.json',
        '/vendor/pdfjs/cmaps/LICENSE', '/dist/xml-validator.mjs', '/vendor/SaxonJS2.rt.js', '/rules/en16931-260/Apache-2.0.txt',
        '/rules/xrechnung/CEN-LICENSE.txt',
        ...ruleAssets(UBL_PACKS[0]).map(n => '/rules/' + UBL_ASSETS + '/' + n), ...PROFILE_PACKS.flatMap(p =>
        ruleAssets(p).map(n => '/rules/' + p.key + '/' + n))]) {
        const response = await fetch(url + asset);
        assert.equal(response.status, 200, asset);
        assert.ok((await response.text()).length > 100, asset);
    }
    for (const name of [...XR_ASSET_PATHS, ...EN_ASSET_PATHS]) {
        const response = await fetch(url + '/rules/' + name);
        assert.equal(response.status, 200, name);
        if (name.endsWith('.gz')) {
            assert.equal(response.headers.get('Content-Type'), 'application/gzip');
            assert.deepEqual([...new Uint8Array(await response.arrayBuffer()).slice(0, 2)], [31, 139]);
        } else assert.equal((await response.json()).version, name.split('/')[1]);
    }
    assert.equal((await fetch(url + '/rules/xrechnung-historical/2.3/scenarios.xml')).status, 404);
    for (const name of ['UniJIS-UCS2-H.bcmap', 'Adobe-Japan1-UCS2.bcmap']) {
        const response = await fetch(url + '/vendor/pdfjs/cmaps/' + name);
        assert.equal(response.status, 200, name);
        assert.equal(response.headers.get('Content-Type'), 'application/octet-stream');
        assert.ok((await response.arrayBuffer()).byteLength > 100, name);
    }
    assert.equal((await fetch(url + '/vendor/pdfjs/cmaps/unknown.bcmap')).status, 404);
    for (const [file, type] of [
        ['wasm/openjpeg.wasm', 'application/wasm'], ['wasm/jbig2.wasm', 'application/wasm'],
        ['wasm/qcms_bg.wasm', 'application/wasm'], ['iccs/CGATS001Compat-v2-micro.icc', 'application/vnd.iccprofile'],
        ['wasm/openjpeg_nowasm_fallback.js', 'text/javascript; charset=utf-8'],
        ['wasm/jbig2_nowasm_fallback.js', 'text/javascript; charset=utf-8'],
        ['wasm/LICENSE_OPENJPEG', 'text/plain; charset=utf-8'], ['iccs/LICENSE', 'text/plain; charset=utf-8'],
    ]) {
        const response = await fetch(url + '/vendor/pdfjs/' + file);
        assert.equal(response.status, 200, file);
        assert.equal(response.headers.get('Content-Type'), type, file);
        assert.ok((await response.arrayBuffer()).byteLength > 100, file);
    }
    assert.equal((await fetch(url + '/vendor/pdfjs/wasm/quickjs-eval.wasm')).status, 404);
    assert.equal((await fetch(url + '/api/validate', { method: 'POST', headers: {
        'Content-Type': 'application/xml', 'X-Viewer-Request': 'validate'
    }, body: '<x/>' })).status, 503);
});

test('Server restricts origin, content type and exposed files; validates exact bytes', async t => {
    const server = createServer({ ready: true, runner: async (bytes, kind) => ({ size: bytes.length, kind }) });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const url = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(url + '/api/health')).status, 200);
    assert.equal((await fetch(url + '/tools/Validate.java')).status, 404);
    assert.equal((await fetch(url + '/rules/historical/manifest.json', { headers: { Origin: 'https://example.com' } })).status, 403);
    assert.equal((await fetch(url + '/src/xml-validator/node.mjs')).status, 404);
    assert.equal((await fetch(url + '/api/health', { headers: { Origin: 'https://example.com' } })).status, 403);
    assert.equal((await fetch(url + '/api/validate', { method: 'POST', body: 'abc' })).status, 403);
    const headers = { 'X-Viewer-Request': 'validate', 'Content-Type': 'application/xml' };
    const response = await fetch(url + '/api/validate', { method: 'POST', headers, body: '<x/>' });
    assert.deepEqual(await response.json(), { size: 4, kind: 'xml' });
    assert.equal((await fetch(url + '/api/validate', { method: 'POST', headers, body: '' })).status, 400);
});
