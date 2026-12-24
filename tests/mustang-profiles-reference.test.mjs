// Pinned third-party implementation, not a normative choice of release.
// Mustang 2.26.0 identifies its stylesheets as ZF_250. Its own warnings
// and its continued Schematron checks after XSD errors are tracked separately.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator } from '../src/xml-validator/node.mjs';
import { checkValidator, VERSION } from '../tools/mustang.mjs';
import { sha256 } from '../tools/pinned-zip.mjs';
import { loadFerd252Samples, loadFerd260Samples } from './ferd-samples.mjs';
import { profileCases } from './profile-cases.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = name => join(root, '..', 'Referenzen', 'FeRD', name);
const profiles = ['BASIC', 'EXTENDED'];

async function originals() {
    const cases = [];
    for (const [release, load, path] of [
        ['2.5.2', loadFerd252Samples, process.env.FERD_SAMPLES_252_ZIP || archive('Beispiele-ZUGFeRD-2.5.2-FNFE.zip')],
        ['2.6.0', loadFerd260Samples, process.env.FERD_SAMPLES_260_ZIP || archive('ZUGFeRD_2.6.0_DE.zip')]
    ]) {
        const { xmls } = await load(path);
        for (const { profile, name, bytes } of xmls) {
            if (!profiles.includes(profile)) continue;
            const file = basename(name);
            const warning = release === '2.5.2' && /^X(?:10|15)_01_/.test(file);
            cases.push({ name: release + ' / ' + file, profile, bytes, errors: [],
                warnings: warning ? ['BR-FXEXT-E-08rev'] : [] });
        }
    }
    assert.equal(cases.length, 59);
    assert.equal(cases.filter(c => c.warnings.length).length, 2);
    return cases;
}

async function controls() {
    const cases = [];
    for (const profile of profiles) {
        const key = profile.toLowerCase();
        const basic = profile === 'BASIC';
        const source = await readFile(join(root, 'tests', 'fixtures', 'invoice-' + key + '.xml'), 'utf8');
        function add(label, xml, errors, differences = {}) {
            if (label !== 'valid') assert.notEqual(xml, source, label);
            cases.push({ name: profile + ' / ' + label, profile, bytes: Buffer.from(xml), errors, ...differences });
        }
        // By default all three engines must report exactly these errors.
        // List exceptions by input, including stage changes within a rejection.
        function shared(label, errors, differences) {
            const c = profileCases.find(item => item.name === key + ' ' + label);
            add(label, c.edit(source), errors, differences);
        }
        shared('valid', []);
        shared('ZUGFeRD alias', []);
        shared('wrong total', basic ? ['BR-CO-15', 'BR-CO-16'] : ['BR-FXEXT-CO-15', 'BR-FXEXT-CO-16']);
        shared('invalid decimal', ['XSD'], { earlyExit: true });
        shared('invalid unit code', [basic ? 'FX-SCH-A-000534' : 'FX-SCH-A-001076'], { current: ['XSD'] });
        shared('missing invoice number', ['XSD'], { mustang: ['XSD', 'BR-02', 'FX-SCH-A-000019'] });
        shared('missing seller tax registration', ['BR-S-02']);
        shared('unsupported suffix', [], { unsupported: true, mustang: [basic ? 'FX-SCH-A-000493' : 'FX-SCH-A-000636'] });
        if (basic) {
            const upper = profileCases.find(c => c.name.startsWith('BASIC uppercase'));
            add('2019 uppercase BT-24', upper.edit(source), [], { unsupported: true, mustang: ['PROFILE', 'FX-SCH-A-000493'] });
            const relabel = profileCases.find(c => c.name === 'extended field relabelled BASIC');
            add('EXTENDED field', relabel.edit(await readFile(join(root, 'tests', 'fixtures', relabel.fixture), 'utf8')), ['XSD']);
        } else {
            for (const c of profileCases.filter(c => c.profile === profile && c.comparisonRule)) {
                const errors = c.comparisonRule === 'BR-FXEXT-CO-10' ? ['BR-FXEXT-CO-10'] : ['BR-FXEXT-CO-13', 'BR-FXEXT-CO-15'];
                add(c.name.slice(key.length + 1), c.edit(source), c.expectedFailure ? errors : []);
            }
        }
        add('empty unit', source.replace('unitCode="C62"', 'unitCode=""'), [], { current: ['XSD'] });
        add('no delivery', source.replace(/<ram:ApplicableHeaderTradeDelivery>.*?<\/ram:ApplicableHeaderTradeDelivery>/s, ''),
            ['XSD'], { current: [] });
        add('country ZZ', source.replace('>DE</ram:CountryID>', '>ZZ</ram:CountryID>'),
            [basic ? 'FX-SCH-A-000502' : 'FX-SCH-A-000777']);
        const arithmetic = { mustangWarnings: ['ARITHMETIC'] };
        add('negative price', source.replace('>100.00</ram:ChargeAmount>', '>-100.00</ram:ChargeAmount>'),
            basic ? ['BR-27'] : [], basic ? arithmetic : { ...arithmetic, currentWarnings: ['BR-FXEXT-CO-32'] });
        add('price off by one cent', source.replace('>100.00</ram:ChargeAmount>', '>100.01</ram:ChargeAmount>'), [], arithmetic);
        add('VAT off by 99 cents', source.replaceAll('>19.00<', '>19.99<').replaceAll('>119.00<', '>119.99<'),
            basic ? [] : ['BR-FXEXT-S-09b'], arithmetic);
    }
    assert.equal(cases.length, 38);
    return cases;
}

function readMessage(node, profile) {
    const type = node.get('@type').content;
    if (type === '18') {
        assert.match(node.content, /^schema validation fails:/);
        return 'XSD';
    }
    if (type === '10') {
        assert.match(node.content, /^Arithmetical issue:/);
        return 'ARITHMETIC';
    }
    if (type === '25') {
        assert.match(node.content, /^Unsupported profile type /);
        return 'PROFILE';
    }
    assert.equal(type, '4');
    const match = node.content.match(/\[ID ([\w-]+)\] from \/xslt\/ZF_250\/FACTUR-X_(BASIC|EXTENDED)\.xslt\)/);
    assert.equal(match?.[2], profile, node.content);
    return match[1];
}

function assertMustang(doc, sample, invoice, index) {
    const errors = sample.mustang ?? sample.errors;
    const status = errors.length ? 'invalid' : 'valid';
    assert.equal(doc.get('/validation/@filename').content, index + '.xml');
    for (const path of ['/validation/summary', '/validation/xml/summary']) {
        assert.deepEqual(doc.find(path + '/@status').map(n => n.content), [status]);
    }
    const info = doc.find('/validation/xml/info');
    assert.equal(info.length, sample.earlyExit ? 0 : 1);
    const messages = doc.find('//messages/*');
    const observed = messages.map(m => {
        const rule = readMessage(m, sample.profile);
        const common = invoice.versions?.['2.5.2'].issues.find(i => i.stage === 'schematron' && i.rule === rule);
        if (common) assert.equal(m.get('@location').content, common.location, rule);
        return m.name + '/' + rule;
    });
    assert.deepEqual(observed.sort(), [...errors.map(e => 'error/' + e),
        ...(sample.mustangWarnings ?? sample.warnings ?? []).map(w => 'warning/' + w)].sort());
    if (info.length) {
        assert.equal(info[0].get('validator/@version').content, VERSION);
        assert.equal(info[0].get('profile').content, invoice.profileId);
        assert.ok(Number(info[0].get('rules/fired').content) > 0);
        assert.equal(Number(info[0].get('rules/failed').content), messages.filter(m => m.get('@type').content === '4').length);
    }
}

function assertViewer(report, sample, hash) {
    assert.equal(report.sourceSha256, hash);
    if (sample.unsupported) {
        assert.equal(report.status, 'unsupported');
        assert.equal(report.versions, undefined);
        assert.deepEqual(report.issues.map(i => i.rule), ['PROFILE-UNSUPPORTED']);
        return;
    }
    for (const [release, errors] of [['2.5.2', sample.errors], ['2.6.0', sample.current ?? sample.errors]]) {
        const part = report.versions[release];
        assert.equal(part.sourceSha256, hash);
        assert.equal(part.profile, sample.profile);
        assert.equal(part.status, errors.length ? 'invalid' : 'valid');
        assert.equal(part.xsd.status, errors.includes('XSD') ? 'invalid' : 'valid');
        assert.equal(part.schematron.status, errors.includes('XSD') ? 'not-checked' : part.status);
        const warnings = release === '2.6.0' ? sample.currentWarnings ?? sample.warnings : sample.warnings;
        const expected = [...errors.map(e => ['error', e]), ...(warnings ?? []).map(w => ['warning', w])];
        assert.deepEqual(part.issues.map(i => [i.severity, i.rule]).sort(), expected.sort(), release);
    }
}

test('Pinned Mustang vs both FeRD editions for BASIC and EXTENDED', { timeout: 300000 }, async t => {
    assert.ok(await checkValidator(), 'Install the pinned Mustang CLI and JDK 17+ before reference tests');
    const samples = [...await originals(), ...await controls()];
    const artifacts = join(root, '.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    const dir = await mkdtemp(join(artifacts, 'mustang-profiles-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    for (const [i, sample] of samples.entries()) await writeFile(join(dir, i + '.xml'), sample.bytes, { mode: 0o600 });
    await promisify(execFile)('java', [
        '-Xmx512m', '-Djava.awt.headless=true', '-Dorg.slf4j.simpleLogger.defaultLogLevel=off',
        '--class-path', join(root, 'tools', 'Mustang-CLI-' + VERSION + '.jar'),
        join(root, 'tests', 'MustangProfiles.java'), String(samples.length)
    ], { cwd: dir, timeout: 180000, windowsHide: true });
    const validator = await createValidator();
    t.after(() => validator.dispose());
    for (const [i, sample] of samples.entries()) await t.test(sample.name, async () => {
        const hash = sha256(sample.bytes);
        const report = await validator.validateXml(sample.bytes, { release: 'both' });
        assertViewer(report, sample, hash);
        const doc = XmlDocument.fromBuffer(await readFile(join(dir, i + '-' + hash + '.xml')));
        try { assertMustang(doc, sample, report, i); }
        finally { doc.dispose(); }
    });
    t.diagnostic('59 originals and 38 controls. Four release-dependent verdicts, three unknown profile IDs and separate Mustang warnings.');
});
