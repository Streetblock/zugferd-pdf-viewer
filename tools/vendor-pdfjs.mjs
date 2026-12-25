import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import path from 'node:path';
const run = promisify(execFile);
const source = process.argv[2];
if (!source) throw new Error('Usage: node tools/vendor-pdfjs.mjs PATH_TO_PDFJS_FORK');
const git = async (...args) => (await run('git', ['-C', source, ...args])).stdout.trim();
const commit = await git('rev-parse', 'HEAD');
const build = path.join(source, 'build/generic-legacy/build');
const packageRoot = 'packages/pdfa-validator';
const repository = 'https://github.com/Streetblock/pdfa-validator';
const entry = await git('ls-tree', 'HEAD', '--', packageRoot);
const validatorCommit = /^160000 commit ([a-f0-9]{40})\t/.exec(entry)?.[1];
if (!validatorCommit || await git('config', '-f', '.gitmodules', '--get', 'submodule.' + packageRoot + '.url') !== repository + '.git') {
    throw new Error('Expected the Streetblock PDF/A validator submodule in PDF.js');
}
if (await git('-C', packageRoot, 'rev-parse', 'HEAD').catch(() => null) !== validatorCommit) {
    throw new Error('Wrong or missing validator checkout. Run git submodule update --init -- ' + packageRoot);
}
if (await git('status', '--porcelain', '--ignore-submodules=none')) {
    throw new Error('PDF.js and validator working trees must be clean. Commit before building.');
}
const { name, version, pdfa } = JSON.parse(await readFile(path.join(source, packageRoot, 'package.json')));
const requiredChecks = [
    'type4Calculator', 'cidSystem', 'fontFlags', 'jpxAlpha', 'jpxCodestream', 'jpxPdfA', 'trueType',
    'type1Geometry', 'type1CounterControl', 'type1OtherSubrs', 'signatureContents',
];
if (name !== '@streetblock/pdfa-validator' || pdfa?.apiVersion !== 1 || !requiredChecks.every(id => pdfa.checks?.[id])) {
    throw new Error('Expected the Streetblock PDF/A validator API v1 with Type 4, CID, font flags, JPEG 2000, TrueType, Type 1 and signature checks');
}
// A clean checkout alone does not establish which checks went into the worker.
// Verify the bundled sources before updating any of the distributed files.
const map = JSON.parse(await readFile(path.join(build, 'pdf.worker.mjs.map')));
const checks = {};
for (const [id, file] of Object.entries(pdfa.checks)) {
    if (!/^[\w-]+\.js$/.test(file)) throw new Error('Unexpected PDF/A check path: ' + file);
    const relative = packageRoot + '/' + file;
    const content = await readFile(path.join(source, relative), 'utf8');
    const matches = map.sources.flatMap((entry, i) => entry.endsWith('/' + relative) ? [i] : []);
    if (matches.length !== 1 || map.sourcesContent?.[matches[0]] !== content) {
        throw new Error('PDF.js worker source map does not match ' + relative);
    }
    checks[id] = { source: relative, sha256: createHash('sha256').update(content).digest('hex') };
}
const pdfaValidator = { name, version, apiVersion: pdfa.apiVersion, repository, commit: validatorCommit, checks };
const destination = new URL('../vendor/pdfjs/', import.meta.url);
const cmapBuild = path.join(source, 'build/generic-legacy/web/cmaps');
const cmapDestination = new URL('cmaps/', destination);
const isCmap = name => /^[A-Za-z0-9-]+\.bcmap$/.test(name);
const cmapNames = (await readdir(cmapBuild)).filter(isCmap).sort();
if (!cmapNames.length) throw new Error('No packed Adobe CMaps in PDF.js build');
// The generic build also contains QuickJS. Only ship the image decoders,
// colour-management resources and their licenses for the local PDF preview.
const renderAssets = new Map();
for (const [component, names] of Object.entries({
    openjpeg: ['openjpeg.wasm', 'openjpeg_nowasm_fallback.js', 'LICENSE_OPENJPEG', 'LICENSE_PDFJS_OPENJPEG'],
    jbig2: ['jbig2.wasm', 'jbig2_nowasm_fallback.js', 'LICENSE_JBIG2', 'LICENSE_PDFJS_JBIG2'],
    qcms: ['qcms_bg.wasm', 'LICENSE_QCMS', 'LICENSE_PDFJS_QCMS'],
    iccs: ['CGATS001Compat-v2-micro.icc', 'LICENSE'],
})) {
    for (const asset of names) {
        const relative = (component === 'iccs' ? 'iccs/' : 'wasm/') + asset;
        const bytes = await readFile(path.join(source, 'build/generic-legacy/web', relative));
        if (!bytes.equals(await readFile(path.join(source, 'external', component, asset)))) {
            throw new Error('PDF.js build does not match the pinned renderer asset: ' + relative);
        }
        renderAssets.set(relative, asset.startsWith('LICENSE')
            ? Buffer.from(bytes.toString('utf8').replace(/[ \t]+$/gm, '')) : bytes);
    }
}
await mkdir(destination, { recursive: true });
const files = {};
for (const name of ['pdf.mjs', 'pdf.worker.mjs']) {
    let text = await readFile(path.join(build, name), 'utf8');
    if (!text.includes(commit.slice(0, 9))) throw new Error('Build does not match committed PDF.js source: ' + name);
    // Source maps are not distributed. Runtime code remains unchanged.
    text = text.replace(/^\/\/# sourceMappingURL=.*$/gm, '');
    await writeFile(new URL(name, destination), text);
    files[name] = createHash('sha256').update(text).digest('hex');
}
await mkdir(cmapDestination, { recursive: true });
for (const name of ['LICENSE', ...cmapNames]) {
    let bytes = await readFile(path.join(cmapBuild, name));
    if (name === 'LICENSE') bytes = Buffer.from(bytes.toString('utf8').replace(/[ \t]+$/gm, ''));
    await writeFile(new URL(name, cmapDestination), bytes);
    files['cmaps/' + name] = createHash('sha256').update(bytes).digest('hex');
}
const shippedCmaps = new Set(cmapNames);
for (const name of await readdir(cmapDestination)) {
    if (isCmap(name) && !shippedCmaps.has(name)) await unlink(new URL(name, cmapDestination));
}
for (const directory of ['wasm/', 'iccs/']) await mkdir(new URL(directory, destination), { recursive: true });
for (const [relative, bytes] of renderAssets) {
    await writeFile(new URL(relative, destination), bytes);
    files[relative] = createHash('sha256').update(bytes).digest('hex');
}
// The vendored license is tracked as binary with CRLF on every platform.
const license = await readFile(path.join(source, 'LICENSE'), 'utf8');
await writeFile(new URL('LICENSE', destination), license.replace(/\r?\n/g, '\r\n'));
await writeFile(new URL('NOTICE', destination), `PDF.js: Mozilla Foundation and contributors, Apache-2.0.\nStreetblock modifications (2026): read-only embedded-file and PDF/A structure inspection APIs.\nBundled in worker: ${name} ${version}, Apache-2.0.\nValidator source: ${repository}/tree/${validatorCommit}\nSource: https://github.com/Streetblock/pdf.js/tree/${commit}\nBuild: git submodule update --init -- ${packageRoot} && npm ci && npx gulp generic-legacy\nSource map comments removed; no runtime edits.\nAdobe packed CMaps: see cmaps/LICENSE.\nOpenJPEG, JBIG2 and qcms: see wasm/LICENSE_* for upstream and PDF.js wrapper licenses.\nCompact ICC Profiles (CGATS001Compat-v2-micro.icc): CC0-1.0, see iccs/LICENSE.\n`);
await writeFile(new URL('manifest.json', destination), JSON.stringify({ repository: 'https://github.com/Streetblock/pdf.js', commit, build: 'generic-legacy', pdfaValidator, files }, null, 2) + '\n');
console.log('Vendored PDF.js commit ' + commit);
