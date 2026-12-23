// Optional developer checks. Run the fork's original tests in their required environments.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { run } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchTestBrowser } from './launch-test-browser.mjs';
import { checkValidator, VERSION } from './mustang.mjs';

const [checkout, executable] = process.argv.slice(2);
if (!executable || process.argv.length !== 4) {
    throw new Error('Usage: npm run test:pdfjs-extras -- PDFJS_CHECKOUT CHROMIUM_EXECUTABLE');
}
const fork = path.resolve(checkout);
const chrome = path.resolve(executable);
const git = (...args) => execFileSync('git', args, { cwd: fork, encoding: 'utf8' }).trim();
const manifest = JSON.parse(await readFile(new URL('../vendor/pdfjs/manifest.json', import.meta.url), 'utf8'));
const commit = git('rev-parse', 'HEAD');
assert.equal(commit, manifest.commit, 'Use the PDF.js revision pinned in vendor/pdfjs/manifest.json');
assert.equal(git('-C', 'packages/pdfa-validator', 'rev-parse', 'HEAD'), manifest.pdfaValidator.commit,
    'Initialize the pinned PDF/A validator submodule');
assert.equal(git('status', '--porcelain', '--ignore-submodules=none'), '',
    'PDF.js and validator working trees must be clean');
for (const build of ['generic', 'generic-legacy']) {
    for (const name of ['pdf.mjs', 'pdf.worker.mjs']) {
        const file = path.join(fork, 'build', build, 'build', name);
        const header = (await readFile(file, 'utf8')).slice(0, 2048);
        const hash = /pdfjsBuild = ([a-f0-9]{7,40})\b/.exec(header)?.[1];
        assert.ok(hash && commit.startsWith(hash), 'Rebuild PDF.js before testing: ' + file);
    }
}
assert.ok(await checkValidator(), `Install the pinned Mustang CLI ${VERSION} and put JDK 17+ on PATH`);
console.log('PDF.js', commit, 'Mustang', VERSION);

// The Node version of stream_spec.js explicitly marks this test pending.
// Use PDF.js's own browser runner and collect its Jasmine reporter messages.
const { WebServer } = await import(pathToFileURL(path.join(fork, 'test/webserver.mjs')));
const server = new WebServer({ root: pathToFileURL(fork).href, host: '127.0.0.1' });
server.hooks.GET.unshift((url, request, response) => {
    if (url.pathname === '/favicon.ico' ||
        /^\/(?:test|src|web|node_modules|packages|external|build)\/[\w.@/-]+\.(?:html|css|m?js|json|wasm|svg|png)$/.test(url.pathname)) {
        return false;
    }
    response.writeHead(403).end();
    return true;
});
const browser = await launchTestBrowser(fork, chrome);
try {
    await new Promise(resolve => server.start(resolve));
    const base = `http://127.0.0.1:${server.port}`;
    const page = await browser.newPage();
    const results = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.protocol === 'data:' && request.resourceType() === 'image') return request.continue();
        if (url.origin !== base) {
            errors.push('Unexpected request to ' + url.origin);
            return request.abort();
        }
        if (request.method() === 'GET') return request.continue();
        if (request.method() === 'POST' && ['/info', '/submit_task_results', '/tellMeToQuit'].includes(url.pathname)) {
            if (url.pathname === '/submit_task_results') results.push(JSON.parse(request.postData()));
            return request.respond({ status: 200, body: '' });
        }
        errors.push('Unexpected test request: ' + url.pathname);
        return request.abort();
    });
    await Promise.all([
        page.waitForRequest(req => req.url() === base + '/tellMeToQuit?browser=Chromium', { timeout: 60000 }),
        page.goto(base + '/test/unit/unit_test.html?spec=stream%20PredictorStream&random=false&browser=Chromium'),
    ]);
    await page.waitForNetworkIdle();
    assert.deepEqual(errors, []);
    for (const result of results) {
        assert.equal(result.browser, 'Chromium');
        assert.equal(result.status, 'TEST-PASS', result.error || result.description);
    }
    // Jasmine omits pending specs from the submitted results.
    for (const target of ['should decode simple predictor data', 'should decode the FlateDecode stream produced by createImage']) {
        assert.equal(results.filter(r => r.description === target).length, 1, 'Missing or skipped: ' + target);
        console.log('PASS', await browser.version(), target);
    }
} finally {
    await browser.close();
    await new Promise(resolve => server.stop(resolve));
}

// The attachment comparison consumes results populated by earlier tests in the same file.
process.env.PDFJS_TEST_BROWSER = chrome;
process.env.PDFJS_REFERENCE_ADAPTER = fileURLToPath(new URL('./mustang.mjs', import.meta.url));
const tests = run({ files: [path.join(fork, 'test/embedded_file_inspection_test.mjs')] });
const passed = new Set();
for await (const { type, data } of tests) {
    if (type === 'test:fail') throw data.details.error;
    if (type !== 'test:pass') continue;
    assert.ok(data.skip === undefined && data.todo === undefined, 'Test skipped: ' + data.name);
    passed.add(data.name);
}
assert.ok(passed.has('optional Mustang/PDFBox attachment reference'), 'Mustang/PDFBox test missing');
assert.ok(passed.has('browser worker and Node return identical evidence'), 'Browser comparison missing');
console.log(`PASS ${passed.size} PDF.js tests including Mustang/PDFBox and the browser worker`);
