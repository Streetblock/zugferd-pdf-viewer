// Compare a set of generated PDFs against a browser/Node snapshot and veraPDF.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';

async function validateBatch(dir, inputs, profile, veraPdf, includeRule, countChecks) {
    let stdout, exitCode = 0;
    const options = ['--format', 'xml', '--flavour', profile];
    if (countChecks) options.push('--success');
    try {
        ({ stdout } = await promisify(execFile)(veraPdf, [...options, dir],
            { timeout: 120000, maxBuffer: 16 * 1024 * 1024 }));
    } catch (error) {
        if (error.code !== 1) throw error;
        ({ stdout, code: exitCode } = error);
    }
    const { document } = new JSDOM(stdout, { contentType: 'text/xml' }).window;
    for (const id of ['core', 'validation-model', 'apps']) {
        assert.equal(document.querySelector(`releaseDetails[id="${id}"]`)?.getAttribute('version'), '1.30.2');
    }
    const summary = document.querySelector('batchSummary');
    assert.equal(summary.getAttribute('totalJobs'), String(inputs.length));
    for (const key of ['failedToParse', 'encrypted', 'outOfMemory', 'veraExceptions']) {
        assert.equal(summary.getAttribute(key), '0', key);
    }
    const totals = summary.querySelector('validationReports');
    assert.equal(totals.getAttribute('failedJobs'), '0');
    const jobs = [...document.querySelectorAll('jobs > job')];
    assert.equal(jobs.length, inputs.length);
    const byPath = new Map(jobs.map(job => [path.resolve(job.querySelector('item > name').textContent), job]));
    const cases = inputs.map(({ name, file, bytes, report }) => {
        const job = byPath.get(file);
        assert.ok(job, 'Missing veraPDF result: ' + name);
        assert.equal(job.querySelector('item').getAttribute('size'), String(bytes.length), name);
        const validation = job.querySelector('validationReport');
        assert.equal(validation.getAttribute('jobEndStatus'), 'normal', name);
        assert.equal(validation.getAttribute('profileName').toLowerCase(), 'pdf/a-' + profile + ' validation profile', name);
        const failed = [...validation.querySelectorAll('rule[status="failed"]')].map(rule =>
            rule.getAttribute('clause') + '-' + rule.getAttribute('testNumber')).sort();
        assert.equal(validation.querySelector('details').getAttribute('failedRules'), String(failed.length), name);
        const compliant = failed.length === 0;
        assert.equal(validation.getAttribute('isCompliant'), String(compliant), name);
        const checks = {};
        if (countChecks) {
            for (const rule of validation.querySelectorAll('rule')) {
                const id = rule.getAttribute('clause') + '-' + rule.getAttribute('testNumber');
                if (!includeRule(id)) continue;
                assert.ok(!Object.hasOwn(checks, id), name + ' duplicate ' + id);
                const counts = ['passedChecks', 'failedChecks'].map(key => {
                    const count = rule.getAttribute(key);
                    assert.match(count, /^\d+$/, name + ' ' + id + ' ' + key);
                    return Number(count);
                });
                checks[id] = counts[0] + counts[1];
            }
        }
        return {
            name, sha256: report.sourceSha256,
            veraPdf: { compliant, failed, ...(countChecks ? { checks } : {}) },
            viewer: { status: report.status, findings: report.rules.filter(rule =>
                rule.status === 'fail' || includeRule(rule.id)) },
        };
    });
    const rejected = cases.filter(entry => !entry.veraPdf.compliant).length;
    assert.equal(totals.getAttribute('nonCompliant'), String(rejected));
    assert.equal(totals.getAttribute('compliant'), String(cases.length - rejected));
    assert.equal(exitCode, rejected ? 1 : 0);
    return { profile, veraPdfVersion: '1.30.2', cases };
}

export async function comparePdfASubset({ inputs: fixtures, snapshot, veraPdf, profile, includeRule, countChecks = false }) {
    assert.ok(fixtures.length > 0, 'Empty reference set');
    assert.ok(['3b', '3u'].includes(profile), 'Unsupported reference profile');
    // Keep temp paths and matched reports local to this run.
    const inputs = fixtures.map(({ name, bytes, expect, profile: declared = profile }) => {
        assert.equal(declared, profile, name);
        return { name, bytes, expect };
    });
    const byName = new Map(inputs.map(input => [input.name, input]));
    assert.equal(byName.size, inputs.length, 'Unique case names');
    for await (const line of createInterface({ input: createReadStream(snapshot), crlfDelay: Infinity })) {
        const { name, report } = JSON.parse(line);
        const input = byName.get(name);
        if (!input) continue;
        assert.ok(!input.report, 'Duplicate snapshot entry: ' + name);
        assert.equal(report.profile, profile, name);
        assert.equal(report.sourceSha256, createHash('sha256').update(input.bytes).digest('hex'), name);
        for (const [id, status] of Object.entries(input.expect)) {
            assert.equal(report.rules.find(rule => rule.id === id)?.status, status, name + ' ' + id);
        }
        input.report = report;
    }

    const dir = await mkdtemp(path.resolve(tmpdir(), 'viewer-pdfa-subset-'));
    try {
        for (const [index, input] of inputs.entries()) {
            assert.ok(input.report, 'Missing snapshot entry: ' + input.name);
            input.file = path.join(dir, index + '.pdf');
            await writeFile(input.file, input.bytes);
        }
        return await validateBatch(dir, inputs, profile, veraPdf, includeRule, countChecks);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}
