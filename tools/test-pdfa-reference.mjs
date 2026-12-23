import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';
import { createServer } from '../server.mjs';
import { launchTestBrowser } from './launch-test-browser.mjs';
import {
    checkFailureExpectations, comparePdfAFailures, expectedReferenceStatus, hasTrueTypeEncodingError,
    summarizeReferenceCases,
} from './pdfa-reference-comparison.mjs';

const execFileAsync = promisify(execFile);

function uniqueElement(root, selector) {
    const elements = root.querySelectorAll(selector);
    assert.equal(elements.length, 1, `veraPDF report must contain one ${selector}`);
    return elements[0];
}

function readReferenceReport(xml, { file, size, profile, veraPdfVersion, exitCode }) {
    const { document } = new JSDOM(xml, { contentType: 'text/xml' }).window;
    const report = document.documentElement;
    assert.equal(report.localName, 'report');
    for (const component of ['core', 'validation-model', 'apps']) {
        const release = uniqueElement(report, `buildInformation > releaseDetails[id="${component}"]`);
        assert.equal(release.getAttribute('version'), veraPdfVersion, `veraPDF ${component} version`);
    }
    const item = uniqueElement(report, 'jobs > job > item');
    assert.equal(path.resolve(uniqueElement(item, 'name').textContent), file, 'veraPDF input path');
    assert.equal(item.getAttribute('size'), String(size), 'veraPDF input size');

    const validation = uniqueElement(report, 'jobs > job > validationReport');
    assert.equal(validation.getAttribute('jobEndStatus'), 'normal', 'veraPDF validation completion');
    const profileName = validation.getAttribute('profileName');
    assert.equal(profileName?.toLowerCase(), `pdf/a-${profile} validation profile`, 'veraPDF profile');
    const compliantValue = validation.getAttribute('isCompliant');
    assert.ok(['true', 'false'].includes(compliantValue), 'veraPDF validation result');
    const compliant = compliantValue === 'true';
    assert.equal(exitCode, compliant ? 0 : 1, 'veraPDF exit code and report must agree');

    const batch = uniqueElement(report, 'batchSummary');
    assert.equal(batch.getAttribute('totalJobs'), '1', 'veraPDF job count');
    for (const attr of ['failedToParse', 'encrypted', 'outOfMemory', 'veraExceptions']) {
        assert.equal(batch.getAttribute(attr), '0', `veraPDF batch ${attr}`);
    }
    const summary = uniqueElement(batch, 'validationReports');
    const expectedCounts = { compliant: compliant ? 1 : 0, nonCompliant: compliant ? 0 : 1, failedJobs: 0 };
    for (const [attribute, count] of Object.entries(expectedCounts)) {
        assert.equal(summary.getAttribute(attribute), String(count), `veraPDF summary ${attribute}`);
    }
    const details = uniqueElement(validation, 'details');
    const ruleElements = [...details.querySelectorAll('rule')];
    const rules = new Map(ruleElements.map(element => {
        const id = `${element.getAttribute('clause')}-${element.getAttribute('testNumber')}`;
        const status = element.getAttribute('status');
        assert.match(id, /^\d+(?:\.\d+)+-\d+$/, 'veraPDF rule ID');
        assert.ok(['failed', 'passed'].includes(status), `veraPDF status for ${id}`);
        const locations = [...element.querySelectorAll(`check[status="${status}"] > context`)].map(context => context.textContent);
        return [id, { id, status: status === 'failed' ? 'fail' : 'pass', locations }];
    }));
    assert.equal(rules.size, ruleElements.length, 'Unique veraPDF rule IDs');
    const failures = [...rules.values()].filter(rule => rule.status === 'fail').sort((a, b) => a.id.localeCompare(b.id));
    assert.equal(details.getAttribute('failedRules'), String(failures.length), 'veraPDF failed rule count');
    assert.equal(details.getAttribute('passedRules'), String(rules.size - failures.length), 'veraPDF passed rule count');
    assert.equal(compliant, failures.length === 0, 'veraPDF compliance and failed rules must agree');
    return { compliant, profileName, rules, failures };
}

async function validateWithVeraPdf(executable, file, size, profile, veraPdfVersion) {
    const args = ['--format', 'xml', '--success', '--flavour', profile, file];
    const options = { timeout: 60000, maxBuffer: 16 * 1024 * 1024 };
    let stdout, stderr, exitCode;
    try {
        ({ stdout, stderr } = await execFileAsync(executable, args, options));
        exitCode = 0;
    } catch (error) {
        if (error.code !== 1) throw error;
        ({ stdout, stderr, code: exitCode } = error);
    }
    const reference = readReferenceReport(stdout, { file, size, profile, veraPdfVersion, exitCode });
    // Keep diagnostics separate from the reference verdict. Never store raw
    // stderr, which can include local paths and text from the input document.
    reference.trueTypeEncodingError = hasTrueTypeEncodingError(stderr);
    return reference;
}

function checkFixture(dir, testCase, manifest) {
    assert.equal(typeof testCase.file, 'string', 'Fixture file name');
    const file = path.resolve(dir, testCase.file);
    const relative = path.relative(dir, file);
    assert.ok(relative && !path.isAbsolute(testCase.file) && !path.isAbsolute(relative)
        && relative !== '..' && !relative.startsWith('..' + path.sep), `Fixture outside directory: ${testCase.file}`);
    assert.match(testCase.sha256, /^[a-f0-9]{64}$/, `SHA-256 for ${relative}`);
    assert.equal(typeof testCase.compliant, 'boolean', `Expected reference compliance for ${relative}`);
    checkFailureExpectations(testCase, manifest);
    assert.ok(testCase.rules && typeof testCase.rules === 'object' && !Array.isArray(testCase.rules)
        && Object.keys(testCase.rules).length, `Expected browser rule statuses for ${relative}`);
    return file;
}

const [manifestPath, fixtureDir, veraPdf, puppeteerDir, executablePath] = process.argv.slice(2);
if (!executablePath || process.argv.length !== 7) {
    throw new Error('Usage: npm run test:pdfa-reference -- MANIFEST_JSON FIXTURE_DIR VERAPDF_EXECUTABLE PDFJS_CHECKOUT CHROME_EXECUTABLE');
}
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const { profile, veraPdfVersion, cases } = manifest;
assert.ok(['3a', '3b', '3u'].includes(profile), 'Expected PDF/A profile 3a, 3b or 3u');
assert.match(veraPdfVersion, /^\d+\.\d+\.\d+$/, 'Expected pinned veraPDF version');
assert.ok(Array.isArray(cases) && cases.length, 'Expected one or more test cases');
const files = cases.map(testCase => checkFixture(path.resolve(fixtureDir), testCase, manifest));

const temp = await mkdtemp(path.join(tmpdir(), 'viewer-pdfa-reference-'));
const server = createServer();
let browser;
try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = `http://127.0.0.1:${server.address().port}`;
    browser = await launchTestBrowser(puppeteerDir, executablePath);
    const page = await browser.newPage();
    let usedWorker = false;
    await page.setRequestInterception(true);
    page.on('request', request => {
        if (request.url() === base + '/vendor/pdfjs/pdf.worker.mjs') usedWorker = true;
        if (request.method() === 'GET' && request.url().startsWith(base + '/')) return request.continue();
        return request.abort();
    });
    await page.goto(base + '/api/health');

    const results = [];
    for (const [index, testCase] of cases.entries()) {
        const bytes = await readFile(files[index]);
        const hash = createHash('sha256').update(bytes).digest('hex');
        assert.equal(hash, testCase.sha256, `Fixture SHA-256 for ${testCase.file}`);

        const input = path.join(temp, 'reference.pdf');
        await writeFile(input, bytes);
        const reference = await validateWithVeraPdf(veraPdf, input, bytes.length, profile, veraPdfVersion);
        const report = await page.evaluate(async (data, pdfaProfile) => {
            const { validatePdfA } = await import('/src/pdfa-validation.mjs');
            const bytes = Uint8Array.from(atob(data), byte => byte.charCodeAt(0));
            return validatePdfA(bytes, { profile: pdfaProfile });
        }, bytes.toString('base64'), profile);
        assert.equal(report.sourceSha256, hash, `Browser SHA-256 for ${testCase.file}`);
        assert.equal(report.profile, profile, `Browser profile for ${testCase.file}`);

        const { browserFailures, openFontRules, missingFailures, additionalFailures, errors } =
            comparePdfAFailures(testCase, reference, report, manifest);
        const comparedRules = Object.entries(testCase.rules).map(([id, expected]) => {
            assert.ok(['pass', 'fail', 'unknown', 'not-applicable'].includes(expected), `Expected status for ${id}`);
            const browserRule = report.rules.find(rule => rule.id === id) ?? null;
            const referenceRule = reference.rules.get(id) ?? null;
            if (browserRule?.status !== expected) errors.push(`${id}: expected browser ${expected}, got ${browserRule?.status ?? 'absent'}`);
            const expectedVera = expectedReferenceStatus(testCase, id);
            if (expectedVera && (referenceRule?.status ?? 'absent') !== expectedVera) {
                errors.push(`${id}: expected veraPDF ${expectedVera}, got ${referenceRule?.status ?? 'absent'}`);
            }
            return { id, expected, browser: browserRule, veraPdf: referenceRule };
        });
        results.push({
            file: testCase.file,
            sha256: hash,
            reference: { compliant: reference.compliant, profileName: reference.profileName,
                failures: reference.failures, trueTypeEncodingError: reference.trueTypeEncodingError },
            browser: { status: report.status, coverage: report.coverage, failures: browserFailures, openFontRules },
            comparedRules,
            missingFailures,
            additionalFailures,
            errors,
        });
    }
    assert.ok(usedWorker, 'Browser must load the vendored PDF.js worker');
    console.log(JSON.stringify({
        profile, veraPdfVersion, browserVersion: await browser.version(),
        summary: summarizeReferenceCases(results), cases: results,
    }, null, 2));
    process.exitCode = results.some(result => result.errors.length) ? 1 : 0;
} finally {
    try {
        await browser?.close();
    } finally {
        await Promise.all([new Promise(resolve => server.close(resolve)), rm(temp, { recursive: true, force: true })]);
    }
}
