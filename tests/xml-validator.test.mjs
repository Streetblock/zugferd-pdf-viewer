import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import SaxonJS from 'saxon-js';
import { createValidator, MAX_XML_BYTES } from '../src/xml-validator/node.mjs';
import { createValidator as createCore } from '../src/xml-validator/core.mjs';
import { cases } from './xml-cases.mjs';
import { profileCases } from './profile-cases.mjs';

const bytes = await readFile(new URL('fixtures/invoice.xml', import.meta.url));
const xml = bytes.toString('utf8');
test('Historical profiles require explicit, local rule packages and never fall back to another release', async t => {
    const requested = [];
    const validator = await createCore({ SaxonJS, loadAsset: async name => {
        requested.push(name);
        if (name.startsWith('historical/')) throw new Error('not installed');
        return readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
    } });
    t.after(() => validator.dispose());
    const profile = 'urn:cen.eu:en16931:2017';
    for (const release of ['2.0.1', '2.1', '2.1.1', '2.2', '2.3', '2.3.2', '2.3.3', '2.4', '2.5', '2.5.1']) {
        for (const suffix of ['-fake', '#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0']) {
            const result = await validator.validateXml(xml.replace(profile, profile + suffix), { release });
            assert.equal(result.status, 'unsupported');
            assert.equal(result.schematron.fired, 0);
        }
        const report = await validator.validateXml(xml, { release });
        assert.equal(report.status, 'not-checked');
        assert.equal(report.issues[0].rule, 'ENGINE-ERROR');
        assert.deepEqual(requested.splice(0), ['historical/EN16931-' + release + '.json']);
    }
    await assert.rejects(validator.validateXml(xml, { release: '2.3.1' }), /Unbekannter/);
    const modern = await validator.validateXml(xml, { release: 'both' });
    assert.equal(modern.status, 'valid');
    assert.deepEqual(Object.keys(modern.versions), ['2.5.2', '2.6.0']);
    assert.ok(requested.every(name => !name.startsWith('historical/')));
});

test('Original XSD and Schematron run in Node without Java', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    for (const c of cases) await t.test(c.name, async () => {
        const report = await validator.validateXml(c.edit(xml));
        assert.equal(report.status, c.status, JSON.stringify(report.issues));
        if (c.rule) assert.ok(report.issues.some(i => i.rule === c.rule), JSON.stringify(report.issues));
        if (c.stage) assert.ok(report.issues.some(i => i.stage === c.stage), JSON.stringify(report.issues));
        if (c.status === 'valid') {
            assert.equal(report.xsd.status, 'valid');
            assert.equal(report.schematron.status, 'valid');
            assert.ok(report.schematron.fired > 0);
            assert.match(report.svrl, /schematron-output/);
        }
    });
    const utf16 = Buffer.concat([Buffer.from([255, 254]), Buffer.from(xml.replace('UTF-8', 'UTF-16'), 'utf16le')]);
    assert.equal((await validator.validateXml(utf16)).status, 'valid');
    const dtd16 = Buffer.concat([Buffer.from([255, 254]), Buffer.from(cases.at(-1).edit(xml).replace('UTF-8', 'UTF-16'), 'utf16le')]);
    assert.equal((await validator.validateXml(dtd16)).issues[0].stage, 'parse');
    assert.equal((await validator.validateXml(bytes)).sourceSha256, createHash('sha256').update(bytes).digest('hex'));
    await assert.rejects(validator.validateXml(new Uint8Array(MAX_XML_BYTES + 1)), /5 MB/);
    await assert.rejects(validator.validateXml(''), /1 Byte/);
    const active = validator.validateXml(xml);
    await assert.rejects(validator.validateXml(xml), /bereits/);
    assert.throws(() => validator.dispose(), /läuft/);
    assert.equal((await active).status, 'valid');
});

test('Display receives the exact Schematron source without copying the invoice into the report', async t => {
    const sources = [];
    const validator = await createCore({
        SaxonJS: { ...SaxonJS, transform: (options, mode) => {
            sources.push(options.sourceText);
            return SaxonJS.transform(options, mode);
        } },
        loadAsset: name => readFile(new URL('../rules/' + name, import.meta.url), 'utf8'),
    });
    t.after(() => validator.dispose());
    const input = Buffer.from('\ufeff' + xml.replace('UTF-8', 'UTF-16').replace('TEST-2026-001', 'RE-Müller'), 'utf16le');
    const displayed = [];
    const report = await validator.validateXml(input, { onSourceText: text => displayed.push(text) });
    assert.equal(report.status, 'valid', JSON.stringify(report.issues));
    assert.equal(displayed.length, 1);
    assert.match(displayed[0], /RE-Müller/);
    assert.deepEqual(displayed, sources);
    assert.equal(Object.hasOwn(report, 'sourceText'), false);
    assert.equal(report.sourceSha256, createHash('sha256').update(input).digest('hex'));
});

test('Hash and validation share an immutable snapshot of Buffer, Uint8Array and ArrayBuffer inputs', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const offsetBuffer = Buffer.concat([Buffer.from('prefix'), bytes, Buffer.from('suffix')]).subarray(6, 6 + bytes.length);
    for (const input of [offsetBuffer, new Uint8Array(bytes), new Uint8Array(bytes).buffer]) {
        const writable = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
        for (const initiallyValid of [false, true]) {
            writable[0] = initiallyValid ? bytes[0] : 0x21;
            const expectedHash = createHash('sha256').update(writable).digest('hex');
            const pending = validator.validateXml(input);
            writable[0] = initiallyValid ? 0x21 : bytes[0];
            const result = await pending;
            assert.equal(result.sourceSha256, expectedHash);
            assert.equal(result.status, initiallyValid ? 'valid' : 'invalid');
            if (!initiallyValid) assert.equal(result.issues[0].stage, 'parse');
        }
    }
});

test('BASIC and EXTENDED select their own complete rule packages', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    for (const c of profileCases) await t.test(c.name, async () => {
        const source = await readFile(new URL('fixtures/' + c.fixture, import.meta.url), 'utf8');
        const result = await validator.validateXml(c.edit(source));
        if (c.comparisonRule) {
            assert.ok(['valid', 'invalid'].includes(result.status), JSON.stringify(result.issues));
            assert.equal(result.issues.some(i => i.rule === c.comparisonRule), c.expectedFailure);
        } else assert.equal(result.status, c.status, JSON.stringify(result.issues));
        if (c.status !== 'unsupported') {
            assert.equal(result.profile, c.profile);
            assert.equal(result.ruleset, 'ZUGFeRD 2.5.2 / Factur-X 1.09.2 ' + c.profile);
            assert.equal(result.rulesetSha256.length, 64);
        }
        if (c.stage) assert.ok(result.issues.some(i => i.stage === c.stage), JSON.stringify(result.issues));
        if (c.rule) assert.ok(result.issues.some(i => i.rule === c.rule), JSON.stringify(result.issues));
        if (c.status === 'valid') {
            assert.equal(result.xsd.status, 'valid');
            assert.equal(result.schematron.status, 'valid');
            assert.ok(result.schematron.fired > 0);
        }
    });
    // Returning to EN16931 after several profile changes must use its original pack.
    assert.equal((await validator.validateXml(bytes)).status, 'valid');
});

test('Rule packages load lazily, cache by profile, and recover without fallback', async () => {
    const basic = await readFile(new URL('fixtures/invoice-basic.xml', import.meta.url), 'utf8');
    const loaded = [];
    let corrupt = true;
    const loadAsset = async name => {
        loaded.push(name);
        const source = await readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
        return corrupt && name === 'basic/schemas.json' ? source + ' ' : source;
    };
    const validator = await createCore({ SaxonJS, loadAsset });
    try {
        assert.equal(loaded.length, 0);
        assert.equal((await validator.validateXml(xml.replace('urn:cen.eu:en16931:2017', '../../extended'))).status, 'unsupported');
        assert.equal(loaded.length, 0, 'Unknown IDs must not load assets or construct paths');
        const failed = await validator.validateXml(basic);
        assert.equal(failed.status, 'not-checked');
        assert.match(failed.issues[0].message, /Regeldatei beschädigt/);
        assert.ok(loaded.every(n => n.startsWith('basic/')));
        corrupt = false;
        assert.equal((await validator.validateXml(basic)).status, 'valid');
        const count = loaded.length;
        assert.equal((await validator.validateXml(basic)).status, 'valid');
        assert.equal(loaded.length, count, 'Already loaded profile should be reused');
        assert.equal((await validator.validateXml(bytes)).status, 'valid');
        assert.ok(loaded.some(n => n.startsWith('en16931/')));
        assert.ok(loaded.every(n => !n.startsWith('extended/')));
    } finally { validator.dispose(); }
});

test('A damaged or swapped release keeps its peer result, never substitutes it, and can retry', async t => {
    let problem = 'manifest';
    const calls = [];
    const validator = await createCore({
        SaxonJS,
        loadAsset: async name => {
            calls.push(name);
            const text = await readFile(new URL('../rules/' + name, import.meta.url), 'utf8');
            if (problem === 'manifest' && name === 'en16931-260/manifest.json') {
                return JSON.stringify({ ...JSON.parse(text), release: '2.5.2' });
            }
            if (problem === 'codes' && name === 'en16931-260/source/FACTUR-X_EN16931_codedb.xml') return text + ' ';
            return text;
        }
    });
    t.after(() => validator.dispose());
    await assert.rejects(validator.validateXml(xml, { release: '../other' }), /Regelstand/);
    assert.equal(calls.length, 0);
    for (problem of ['manifest', 'codes']) {
        const report = await validator.validateXml(xml, { release: 'both' });
        assert.equal(report.status, 'not-checked');
        assert.equal(report.versions['2.5.2'].status, 'valid');
        assert.equal(report.versions['2.6.0'].status, 'not-checked');
        assert.equal(report.issues.length, 1);
        assert.equal(report.issues[0].release, '2.6.0');
        assert.equal(report.issues[0].rule, 'ENGINE-ERROR');
    }
    problem = null;
    assert.equal((await validator.validateXml(xml, { release: 'both' })).status, 'valid');
    assert.equal(calls.filter(n => n === 'en16931/manifest.json').length, 1);
    assert.equal(calls.filter(n => n === 'en16931-260/manifest.json').length, 3);
    assert.ok(calls.every(n => /^en16931(-260)?\//.test(n)));
});

test('Both versions use one immutable snapshot and display the same serialization once', async t => {
    const sources = [], displayed = [];
    const validator = await createCore({
        SaxonJS: { ...SaxonJS, transform: (options, mode) => {
            sources.push(options.sourceText);
            return SaxonJS.transform(options, mode);
        } },
        loadAsset: name => readFile(new URL('../rules/' + name, import.meta.url), 'utf8')
    });
    t.after(() => validator.dispose());
    const input = Buffer.from('\ufeff' + xml.replace('UTF-8', 'UTF-16'), 'utf16le');
    const hash = createHash('sha256').update(input).digest('hex');
    const pending = validator.validateXml(input, { release: 'both', onSourceText: text => displayed.push(text) });
    input.fill(0);
    assert.throws(() => validator.dispose(), /läuft/);
    const result = await pending;
    assert.equal(result.status, 'valid');
    assert.equal(result.sourceSha256, hash);
    assert.equal(displayed.length, 1);
    assert.deepEqual(sources, [displayed[0], displayed[0]]);
    for (const part of Object.values(result.versions)) {
        assert.equal(part.sourceSha256, hash);
        assert.equal(Object.hasOwn(part, 'sourceText'), false);
    }
});

test('Disposed instances cannot validate', async () => {
    const validator = await createValidator();
    validator.dispose(); validator.dispose();
    await assert.rejects(validator.validateXml(xml), /geschlossen/);
});
