import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.mjs';
import { historicalAssets } from '../src/xml-validator/historical-profiles.mjs';
import { PROFILE_PACKS, ruleAssets } from '../src/xml-validator/profiles.mjs';

test('Normal viewer serves files with reference validation disabled', async t => {
    const server = createServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const url = `http://127.0.0.1:${server.address().port}`;
    const health = await (await fetch(url + '/api/health')).json();
    assert.equal(health.available, false);
    assert.ok(Array.isArray(health.historicalReleases));
    assert.equal(health.historicalXml, health.historicalReleases.length > 0);
    assert.equal((await fetch(url + '/rules/historical/unknown.json')).status, 404);
    assert.equal((await fetch(url + '/rules/historical/ZUGFeRD21_DE.zip')).status, 404);
    for (const asset of new Set(health.historicalReleases.flatMap(historicalAssets))) {
        const response = await fetch(url + '/rules/' + asset);
        assert.equal(response.status, 200, asset);
        await response.body.cancel();
    }
    assert.equal((await fetch(url + '/')).status, 200);
    for (const asset of ['/src/pdf-validation.mjs', '/src/hybrid-validation.mjs', '/src/pdfa-validation.mjs', '/src/pdfa-xml.mjs', '/src/pdfa-xmp.mjs',
        '/src/hybrid-xmp.mjs', '/src/hybrid-attachments.mjs', '/src/xmp-values.mjs',
        '/src/hybrid-binding.mjs', '/src/hybrid-representations.mjs',
        '/src/invoice-attachments.mjs', '/src/attachment-view.mjs', '/src/attachment-preview.mjs',
        '/src/hybrid-formats.mjs', '/src/hybrid-spreadsheets.mjs', '/src/hybrid-supplements.mjs', '/src/hybrid-text.mjs',
        '/src/pdfa-xmp-packet.mjs', '/src/pdfa-xmp-rdf.mjs', '/vendor/pdfjs/pdf.mjs', '/vendor/pdfjs/pdf.worker.mjs', '/vendor/pdfjs/manifest.json',
        '/vendor/pdfjs/cmaps/LICENSE', '/dist/xml-validator.mjs', '/vendor/SaxonJS2.rt.js', '/rules/en16931-260/Apache-2.0.txt', ...PROFILE_PACKS.flatMap(p =>
        ruleAssets(p).map(n => '/rules/' + p.key + '/' + n))]) {
        const response = await fetch(url + asset);
        assert.equal(response.status, 200, asset);
        assert.ok((await response.text()).length > 100, asset);
    }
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
    assert.equal((await fetch(url + '/api/health', { headers: { Origin: 'https://example.com' } })).status, 403);
    assert.equal((await fetch(url + '/api/validate', { method: 'POST', body: 'abc' })).status, 403);
    const headers = { 'X-Viewer-Request': 'validate', 'Content-Type': 'application/xml' };
    const response = await fetch(url + '/api/validate', { method: 'POST', headers, body: '<x/>' });
    assert.deepEqual(await response.json(), { size: 4, kind: 'xml' });
    assert.equal((await fetch(url + '/api/validate', { method: 'POST', headers, body: '' })).status, 400);
});
