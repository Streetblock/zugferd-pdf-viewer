// Exercise the original XPath scenario selectors, including deliberate
// differences where an isolated text node would select a weaker profile.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator, PROFILE_ID } from '../src/xml-validator/node.mjs';
import { XR_VARIANTS } from '../src/xml-validator/xrechnung-variants.mjs';
import { sha256 } from '../tools/pinned-zip.mjs';
import { inspectReport, installedKosit, severity, syntaxNames } from './kosit-oracle.mjs';
import { XR_ID } from './xrechnung-cases.mjs';
import { cvdFixture } from './xrechnung-cvd-cases.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function controls() {
    const cases = [];
    for (const [syntax, label] of Object.entries(syntaxNames)) {
        const name = syntax === 'cii' ? 'invoice-xrechnung' : syntax.slice(4) + '-xrechnung-ubl';
        const xml = await readFile(join(root, 'tests/fixtures', name + '.xml'), 'utf8');
        const invoice = syntax === 'ubl-invoice';
        const cius = 'EN16931 XRechnung (' + label + ')';
        const generic = 'EN16931 (' + label + ')';
        const tag = syntax === 'cii' ? 'ram:ID' : 'cbc:CustomizationID';
        function add(title, value, scenario, outcome = scenario ? 'agree' : 'reject', source = xml) {
            cases.push({ title: label + ' ' + title, syntax, bytes: Buffer.from(source.replace(XR_ID, value)),
                scenario, outcome });
        }
        add('comment', XR_ID.replace('kosit:', 'kosit:<!--x-->'), invoice ? cius : null);
        add('PI', XR_ID.replace('kosit:', 'kosit:<?split x?>'), invoice ? cius : null);
        add('surrounding markup', '<!--begin-->' + XR_ID + '<?end ok?>', cius);
        add('adjacent CDATA', XR_ID.replace('kosit', 'ko<![CDATA[sit]]>'), cius);
        add('character reference', XR_ID.replace('kosit', 'ko&#115;it'), cius);
        add('nested element', '<other>' + XR_ID + '</other>', invoice ? cius : null, 'reject');
        add('duplicate', XR_ID + '</' + tag + '><' + tag + '>' + XR_ID, cius, 'reject');
        add('split EN', PROFILE_ID.replace('cen', 'c<!--split-->en'), null);
        // KoSIT may accept the matching text() fragment and warn about the
        // actual value, or fall back to EN when the first fragment is BT-24.
        add('extra prefix', 'BAD<!--x-->' + XR_ID, invoice ? null : cius, invoice ? 'reject' : 'fragment');
        add('extra suffix', XR_ID + '<?split x?>BAD', invoice ? null : cius, invoice ? 'reject' : 'fragment');
        add('EN fragment', XR_ID.replace('#compliant', '<!--x-->#compliant'),
            invoice ? null : generic, invoice ? 'reject' : 'fallback');
        for (const v of XR_VARIANTS.filter(v => v.version === '3.0' && v.syntax === syntax)) {
            const source = v.variant === 'cvd' ? cvdFixture(syntax).replace(v.profileId, XR_ID) : xml;
            add(v.variant + ' split ID', v.profileId.replace('kosit:', 'kosit:<!--x-->'),
                invoice ? v.scenario : null, invoice ? 'agree' : 'reject', source);
        }
    }
    return cases;
}

test('BT-24 text nodes vs. KoSIT CIUS, Extension, CVD and EN scenario selection', { timeout: 180000 }, async t => {
    const { archive, run } = await installedKosit();
    const artifacts = join(root, '.test-artifacts');
    await mkdir(artifacts, { recursive: true });
    const dir = await mkdtemp(join(artifacts, 'kosit-identifiers-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const cases = await controls();
    const exit = await run(dir, cases);
    const validator = await createValidator();
    t.after(() => validator.dispose());
    let rejected = 0, stricter = 0;
    for (const [i, sample] of cases.entries()) await t.test(sample.title, async () => {
        const doc = XmlDocument.fromBuffer(await readFile(join(dir, i + '-report.xml')));
        let reference;
        try { reference = inspectReport(doc, sample, archive); }
        finally { doc.dispose(); }
        if (!reference.accepted) rejected++;
        assert.equal(reference.accepted, sample.outcome !== 'reject');
        const invoice = await validator.validateInvoice(sample.bytes);
        const report = invoice.xmlValidation;
        assert.equal(report.sourceSha256, sha256(sample.bytes));
        if (sample.outcome === 'agree') {
            assert.equal(invoice.summary.status, 'pass');
            assert.equal(report.status, 'valid');
            assert.equal(report.scenario, sample.scenario);
            assert.deepEqual(report.customLevels, reference.levels);
            assert.deepEqual(report.issues.map(i => [i.layer, i.rule, severity(i.originalFlag), i.severity, i.location]).sort(),
                reference.findings);
        } else {
            assert.equal(invoice.summary.status, 'fail');
            assert.equal(report.status, 'invalid');
            assert.equal(report.xsd.status, 'not-checked');
            assert.deepEqual(report.issues.map(i => i.rule), ['PROFILE-AMBIGUOUS']);
            if (reference.accepted) {
                stricter++;
                assert.deepEqual(reference.findings.map(([, id, , level]) => [id, level]),
                    sample.outcome === 'fragment' ? [['BR-DE-21', 'warning']] : []);
            }
        }
    });
    assert.equal(exit, rejected);
    assert.equal(stricter, 6);
    t.diagnostic(cases.length + ' KoSIT reports, six deliberately stricter decisions for partial BT-24 matches.');
});
