import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { historicalManifest } from './tools/historical-manifest.mjs';
import { assetHashes, historicalArchives, historicalAssets } from './src/xml-validator/historical-profiles.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EN_ASSET_PATHS } from './src/xml-validator/en16931.mjs';
import { XR_ASSET_PATHS } from './src/xml-validator/xrechnung-archives.mjs';
import { UBL_ASSETS, UBL_PACKS } from './src/xml-validator/ubl-profiles.mjs';
import { PROFILE_PACKS, ruleAssets } from './src/xml-validator/profiles.mjs';
import pdfJsManifest from './vendor/pdfjs/manifest.json' with { type: 'json' };
const root = path.dirname(fileURLToPath(import.meta.url));
const MAX_BYTES = 20 * 1024 * 1024;

const assets = new Map([
    ['/', ['index.html', 'text/html']], ['/index.html', ['index.html', 'text/html']],
    ['/app.js', ['app.js', 'text/javascript']], ['/style.css', ['style.css', 'text/css']],
    ['/src/lib.js', ['src/lib.js', 'text/javascript']],
    ['/src/xml-rule-pins.js', ['src/xml-rule-pins.js', 'text/javascript']],
    ['/src/validation.js', ['src/validation.js', 'text/javascript']],
    ['/src/xml-validator/historical-browser.mjs', ['src/xml-validator/historical-browser.mjs', 'text/javascript']],
    ['/src/xml-validator/historical-profiles.mjs', ['src/xml-validator/historical-profiles.mjs', 'text/javascript']],
    ['/src/pdf-validation.mjs', ['src/pdf-validation.mjs', 'text/javascript']],
    ['/src/hybrid-validation.mjs', ['src/hybrid-validation.mjs', 'text/javascript']],
    ['/src/hybrid-text.mjs', ['src/hybrid-text.mjs', 'text/javascript']],
    ['/src/hybrid-binding.mjs', ['src/hybrid-binding.mjs', 'text/javascript']],
    ['/src/hybrid-representations.mjs', ['src/hybrid-representations.mjs', 'text/javascript']],
    ['/src/hybrid-attachments.mjs', ['src/hybrid-attachments.mjs', 'text/javascript']],
    ['/src/invoice-attachments.mjs', ['src/invoice-attachments.mjs', 'text/javascript']],
    ['/src/attachment-view.mjs', ['src/attachment-view.mjs', 'text/javascript']],
    ['/src/attachment-preview.mjs', ['src/attachment-preview.mjs', 'text/javascript']],
    ['/src/hybrid-formats.mjs', ['src/hybrid-formats.mjs', 'text/javascript']],
    ['/src/hybrid-spreadsheets.mjs', ['src/hybrid-spreadsheets.mjs', 'text/javascript']],
    ['/src/hybrid-supplements.mjs', ['src/hybrid-supplements.mjs', 'text/javascript']],
    ['/src/hybrid-xmp.mjs', ['src/hybrid-xmp.mjs', 'text/javascript']],
    ['/src/xmp-values.mjs', ['src/xmp-values.mjs', 'text/javascript']],
    ['/src/pdfa-validation.mjs', ['src/pdfa-validation.mjs', 'text/javascript']],
    ['/src/pdfa-profiles.mjs', ['src/pdfa-profiles.mjs', 'text/javascript']],
    ['/src/pdfa-xml.mjs', ['src/pdfa-xml.mjs', 'text/javascript']],
    ['/src/pdfa-xmp.mjs', ['src/pdfa-xmp.mjs', 'text/javascript']],
    ['/src/pdfa-xmp-packet.mjs', ['src/pdfa-xmp-packet.mjs', 'text/javascript']],
    ['/src/pdfa-xmp-rdf.mjs', ['src/pdfa-xmp-rdf.mjs', 'text/javascript']],
    ['/vendor/pdfjs/pdf.mjs', ['vendor/pdfjs/pdf.mjs', 'text/javascript']],
    ['/vendor/pdfjs/pdf.worker.mjs', ['vendor/pdfjs/pdf.worker.mjs', 'text/javascript']],
    ['/vendor/pdfjs/manifest.json', ['vendor/pdfjs/manifest.json', 'application/json']],
    ['/vendor/pdfjs/LICENSE', ['vendor/pdfjs/LICENSE', 'text/plain']],
    ['/vendor/pdfjs/NOTICE', ['vendor/pdfjs/NOTICE', 'text/plain']],
    ['/vendor/pdfjs/cmaps/LICENSE', ['vendor/pdfjs/cmaps/LICENSE', 'text/plain']],
    ...['openjpeg', 'jbig2', 'qcms_bg'].map(name => [
        '/vendor/pdfjs/wasm/' + name + '.wasm', ['vendor/pdfjs/wasm/' + name + '.wasm', 'application/wasm']]),
    ...['openjpeg', 'jbig2'].map(name => ['/vendor/pdfjs/wasm/' + name + '_nowasm_fallback.js',
        ['vendor/pdfjs/wasm/' + name + '_nowasm_fallback.js', 'text/javascript']]),
    ['/vendor/pdfjs/iccs/CGATS001Compat-v2-micro.icc', ['vendor/pdfjs/iccs/CGATS001Compat-v2-micro.icc', 'application/vnd.iccprofile']],
    ...Object.keys(pdfJsManifest.files).filter(name => /^(?:wasm|iccs)\/LICENSE(?:_[A-Z0-9_]+)?$/.test(name))
        .map(name => ['/vendor/pdfjs/' + name, ['vendor/pdfjs/' + name, 'text/plain']]),
    ...Object.keys(pdfJsManifest.files).filter(name => /^cmaps\/[A-Za-z0-9-]+\.bcmap$/.test(name))
        .map(name => ['/vendor/pdfjs/' + name, ['vendor/pdfjs/' + name, 'application/octet-stream']]),
    ['/vendor/SaxonJS2.rt.js', ['vendor/SaxonJS2.rt.js', 'text/javascript']],
    ['/dist/xml-validator.mjs', ['dist/xml-validator.mjs', 'text/javascript']],
    ['/rules/xrechnung/CEN-LICENSE.txt', ['rules/xrechnung/CEN-LICENSE.txt', 'text/plain']],
    ['/rules/en16931-260/Apache-2.0.txt', ['rules/en16931-260/Apache-2.0.txt', 'text/plain']],
    ...Object.keys(assetHashes).map(name => ['/rules/' + name, ['rules/' + name, 'application/json']]),
    ...[...XR_ASSET_PATHS, ...EN_ASSET_PATHS].map(name => ['/rules/' + name,
        ['rules/' + name, name.endsWith('.gz') ? 'application/gzip' : 'application/json']]),
    ...ruleAssets(UBL_PACKS[0]).map(name =>
        ['/rules/' + UBL_ASSETS + '/' + name, ['rules/' + UBL_ASSETS + '/' + name, 'application/json']]),
    ...PROFILE_PACKS.flatMap(pack => ruleAssets(pack).map(name =>
        ['/rules/' + pack.key + '/' + name, ['rules/' + pack.key + '/' + name, name.endsWith('.xml') ? 'application/xml' : 'application/json']]))
]);

export function createServer({ ready = false, runner = null, engine = 'Browsermodus' } = {}) {
    let busy = false;
    return http.createServer(async (req, res) => {
        const reply = (status, body) => {
            res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
            res.end(JSON.stringify(body));
        };
        // Bind to loopback, reject DNS rebinding and cross-origin requests.
        const host = `127.0.0.1:${req.socket.localPort}`;
        if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`)) {
            reply(403, { error: 'Nur lokaler Zugriff über 127.0.0.1 erlaubt.' }); return;
        }
        if (req.method === 'GET' && ['/api/health', '/rules/historical/manifest.json'].includes(req.url)) {
            let manifest;
            try { manifest = historicalManifest(path.join(root, 'rules/historical')); }
            catch {
                if (req.url !== '/api/health') { reply(503, { error: 'Historische Regeldateien nicht lesbar.' }); return; }
                manifest = { assets: [] };
            }
            if (req.url === '/rules/historical/manifest.json') { reply(200, manifest); return; }
            const installed = new Set(manifest.assets);
            const historicalReleases = Object.keys(historicalArchives).filter(release =>
                historicalAssets(release).every(name => installed.has(name)));
            reply(200, { available: ready, engine, historicalXml: historicalReleases.length > 0, historicalReleases }); return;
        }
        if (req.method === 'POST' && req.url === '/api/validate') {
            if (req.headers['x-viewer-request'] !== 'validate') { reply(403, { error: 'Ungültige Anfrage.' }); return; }
            if (!ready || !runner) { reply(503, { error: 'Referenzmodus ist nicht aktiv. Für Entwickler: npm run dev:reference.' }); return; }
            if (busy) { reply(429, { error: 'Es läuft bereits eine Prüfung. Bitte erneut versuchen.' }); return; }
            const kind = req.headers['content-type'] === 'application/pdf' ? 'pdf'
                : req.headers['content-type'] === 'application/xml' ? 'xml' : null;
            if (!kind) { reply(415, { error: 'Nur PDF oder XML erlaubt.' }); return; }
            if (Number(req.headers['content-length']) > MAX_BYTES) { reply(413, { error: 'Maximal 20 MB.' }); return; }
            busy = true;
            try {
                let size = 0;
                const chunks = [];
                for await (const chunk of req) {
                    size += chunk.length;
                    if (size > MAX_BYTES) { reply(413, { error: 'Maximal 20 MB.' }); return; }
                    chunks.push(chunk);
                }
                const bytes = Buffer.concat(chunks);
                if (!bytes.length) { reply(400, { error: 'Leere Datei.' }); return; }
                reply(200, await runner(bytes, kind));
            } catch {
                reply(500, { error: 'Prüfung abgebrochen oder Zeitlimit überschritten. Kein Konformitätsnachweis; Datei und Java-Installation prüfen.' });
            } finally { busy = false; }
            return;
        }
        const asset = req.method === 'GET' && assets.get(req.url);
        if (!asset) { reply(404, { error: 'Nicht gefunden.' }); return; }
        try {
            const bytes = await readFile(path.join(root, asset[0]));
            const contentType = asset[1].startsWith('text/') || asset[1] === 'application/json' ? `${asset[1]}; charset=utf-8` : asset[1];
            res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
            res.end(bytes);
        } catch { reply(404, { error: 'Datei fehlt. Bitte Build prüfen.' }); }
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const reference = process.argv.includes('--reference') ? await import('./tools/mustang.mjs') : null;
    const ready = reference ? await reference.checkValidator() : false;
    const engine = reference ? `Mustangproject ${reference.VERSION}` : 'Browsermodus ohne Java';
    const server = createServer({ ready, runner: reference?.validate, engine });
    server.requestTimeout = 30000;
    server.listen(8765, '127.0.0.1', () => {
        console.log(`Viewer: http://127.0.0.1:8765 — XML-Prüfung im Browser; ${ready ? 'Mustang-Referenz zusätzlich bereit' : 'ohne Java'}`);
    });
}
