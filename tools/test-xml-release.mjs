// Offline development run. Each invocation gets a fresh report directory,
// never a stale success from a previous run or a report in Downloads.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { completedTests, releaseFiles } from './xml-release-gate.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { scripts } = JSON.parse(await readFile(join(root, 'package.json')));
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--require-practice')) throw new Error('Erwartet wird optional --require-practice.');
const practice = Boolean(process.env.PRACTICE_XML_DIR);
if (!practice && args.includes('--require-practice')) throw new Error('PRACTICE_XML_DIR fehlt.');
const files = releaseFiles(scripts, practice);
const artifacts = join(root, '.test-artifacts');
await mkdir(artifacts, { recursive: true });
const out = await mkdtemp(join(artifacts, 'xml-release-'));
console.log('Berichte in ' + out);
if (!practice) console.log('Praxisbestand offen. Keine anonymisierten Herstellerrechnungen konfiguriert.');

const execute = promisify(execFile);
async function run(name, args, isTest = false) {
    const log = join(out, name + '.log');
    try {
        const { stdout, stderr } = await execute(process.execPath, args, {
            cwd: root, windowsHide: true, timeout: 1200000, maxBuffer: 32 * 1024 * 1024
        });
        await writeFile(log, stdout + stderr);
        const tests = isTest ? completedTests(stdout) : 0;
        console.log('OK ' + name + (isTest ? ' · ' + tests : ''));
        return { name, passed: true, tests };
    } catch (error) {
        const message = error.stdout !== undefined ? error.stdout + error.stderr : error.message;
        await writeFile(log, '\n' + message, { flag: 'a' });
        console.error('Fehler in ' + name + ' · ' + log);
        return { name, passed: false };
    }
}

const checks = [
    ['xml-rule-pins', 'tools/build-xml-rule-pins.mjs', '--historical', '--check'],
    ['xrechnung-variants', 'tools/build-xrechnung-variants.mjs', '--check'],
    ['en16931-rules', 'tools/build-en16931.mjs', '--check']
];
const results = [];
for (const [name, ...args] of checks) results.push(await run(name, args));
if (results.every(r => r.passed)) {
    const pending = files.entries();
    const suites = [];
    async function worker() {
        for (const [index, file] of pending) {
            const name = file.slice('tests/'.length, -'.test.mjs'.length);
            suites[index] = await run(name, ['--test', '--test-isolation=none', '--test-reporter=tap', file], true);
        }
    }
    await Promise.all(Array.from({ length: 5 }, worker));
    results.push(...suites);
}
const passed = results.length === checks.length + files.length && results.every(r => r.passed);
const tests = results.reduce((sum, r) => sum + (r.tests ?? 0), 0);
const summary = { passed, tests, practiceConfigured: practice, node: process.version, results };
await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log((passed ? 'Bestanden' : 'Fehlgeschlagen') + ' · ' + tests + ' Tests in vollständig bestandenen Läufen.');
if (!passed) process.exitCode = 1;
