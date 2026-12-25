import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { extractInvoice, loadPdfRuntime, sha256 } from '../src/pdf-validation.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';
import { validatePdfA } from '../src/pdfa-validation.mjs';
import { appendPdfRevision, makeHybridPdf as makePdf, xmpFor } from './pdf-fixtures.mjs';
import { pdfaCases, referencePdf, referenceSha256 } from './pdfa-cases.mjs';
import { makePdfaColorFixture } from './pdfa-color-cases.mjs';
import { makeAmbiguousPdfaIdentification, makePdfaIdentificationPrefixCases } from './pdfa-identification-cases.mjs';
const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.TextEncoder = TextEncoder;
dom.window.eval(await readFile(new URL('../src/xml-rule-pins.js', import.meta.url), 'utf8'));
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const status = (data, id) => data.pdfReport.checks.find(c => c.id === id).status;
const completed = rule => rule.status === 'pass' || rule.status === 'not-applicable';

test('PDF/A file rules detect individual defects without certifying the document', async () => {
    assert.equal(await sha256(referencePdf), referenceSha256);
    for (const [name, input, failedRule] of pdfaCases) {
        const originalHash = await sha256(input);
        const report = await validatePdfA(input, { profile: '3b' });
        assert.equal(await sha256(input), originalHash, name);
        assert.equal(report.sourceSha256, originalHash, name);
        assert.equal(report.profile, '3b', name);
        assert.equal(report.status, failedRule ? 'invalid' : 'partial', name);
        const fileRules = report.rules.filter(result => result.id.startsWith('6.1.2-') || result.id.startsWith('6.1.3-'));
        assert.deepEqual(fileRules.filter(result => result.status === 'fail').map(result => result.id), failedRule ? [failedRule] : [], name);
        if (!failedRule) {
            assert.equal(report.status, 'partial', name);
            assert.ok(report.rules.filter(result => !/^6\.(?:6\.2\.3|2\.11)\./.test(result.id)).every(completed), name);
        }
    }
});

test('EOF allows one logical EOL and unknown trailer evidence stays open', async () => {
    for (const eol of ['\n', '\r', '\r\n', '\n\n']) {
        const report = await validatePdfA(Buffer.concat([referencePdf, Buffer.from(eol)]));
        assert.equal(report.rules.find(result => result.id === '6.1.3-3').status, eol === '\n\n' ? 'fail' : 'pass');
    }
    const report = await validatePdfA(makePdf(xml, { recovery: true }));
    assert.equal(report.status, 'invalid');
    assert.equal(report.rules.find(result => result.id === 'PDF-XREF-TARGET').status, 'fail');
    for (const id of ['6.1.3-1', '6.1.3-2', '6.1.3-3']) {
        assert.equal(report.rules.find(result => result.id === id).status, 'unknown');
    }
    const brokenRevision = await validatePdfA(Buffer.concat([referencePdf, Buffer.from('\nstartxref\n0\n%%EOF\n')]));
    assert.equal(brokenRevision.rules.find(result => result.id === '6.1.3-3').status, 'unknown');
});

test('PDF/A identification checks the declared part and target level', async t => {
    const xmp = xmpFor();
    const changedLevel = level => xmp.replace('pdfaid:conformance="B"', `pdfaid:conformance="${level}"`);
    const scenarios = [
        ['declared 3u meets target 3u', changedLevel('U'), '3u', ['pass', 'pass', 'pass']],
        ['declared 3a meets the 3u identification rule', changedLevel('A'), '3u', ['pass', 'pass', 'pass']],
        ['declared 3b is insufficient for target 3u', xmp, '3u', ['pass', 'pass', 'fail']],
        ['declared 3b meets its own target', xmp, '3b', ['pass', 'pass', 'pass']],
        ['declared 3u is insufficient for target 3a', changedLevel('U'), '3a', ['pass', 'pass', 'fail']],
        ['wrong part', changedLevel('U').replace('pdfaid:part="3"', 'pdfaid:part="2"'), '3u', ['pass', 'fail', 'pass']],
        ['namespace alone is insufficient', xmp.replace(' pdfaid:part="3" pdfaid:conformance="B"', ''),
            '3u', ['fail', 'not-applicable', 'not-applicable']],
        ['missing level with a part', xmp.replace(' pdfaid:conformance="B"', ''), '3u', ['pass', 'pass', 'fail']],
        ['duplicate level leaves identification open but violates XMP serialization', changedLevel('U').replace('/></rdf:RDF>', '><pdfaid:conformance>B</pdfaid:conformance></rdf:Description></rdf:RDF>'),
            '3u', ['pass', 'pass', 'unknown'], true],
        ['malformed XML leaves identification open but violates XMP serialization', '<broken>', '3u', ['unknown', 'unknown', 'unknown'], true],
    ];
    for (const [name, metadata, profile, expected, serializationFailure = false] of scenarios) {
        await t.test(name, async () => {
            const report = await validatePdfA(makePdf(xml, { xmp: metadata }), { profile });
            const identification = report.rules.filter(result => /^6\.6\.4-[1-3]$/.test(result.id));
            assert.deepEqual(identification.map(result => result.status), expected);
            assert.equal(report.rules.find(result => result.id === '6.6.2.1-4')?.status, serializationFailure ? 'fail' : 'pass');
            assert.equal(report.status, expected.includes('fail') || serializationFailure ? 'invalid' : 'partial');
        });
    }
});

test('PDF/A identification checks the prefixes of namespaced XMP properties', async t => {
    for (const { name, bytes, expect } of makePdfaIdentificationPrefixCases(xml)) {
        await t.test(name, async () => {
            const report = await validatePdfA(bytes, { profile: '3u' });
            const invoice = await extractInvoice(bytes, adapter);
            for (const result of [report, invoice.pdfReport.pdfA]) {
                for (const [id, expected] of Object.entries(expect)) {
                    const finding = result.rules.find(rule => rule.id === id);
                    assert.equal(finding?.status, expected, JSON.stringify(finding));
                    if (expected === 'fail') assert.match(finding.location, /^\/Metadata\/rdf:RDF\//);
                }
                assert.equal(result.status, Object.values(expect).includes('fail') ? 'invalid' : 'partial');
            }
        });
    }
    const ambiguous = await validatePdfA(makeAmbiguousPdfaIdentification(xml), { profile: '3u' });
    assert.equal(ambiguous.rules.find(rule => rule.id === '6.6.4-4')?.status, 'unknown');
});

test('Pinned PDF.js assets match the manifest and no PDF.js CDN remains', async () => {
    const manifest = JSON.parse(await readFile(new URL('../vendor/pdfjs/manifest.json', import.meta.url)));
    assert.match(manifest.commit, /^[a-f0-9]{40}$/);
    const validator = manifest.pdfaValidator;
    assert.equal(validator.name, '@streetblock/pdfa-validator');
    assert.equal(validator.repository, 'https://github.com/Streetblock/pdfa-validator');
    assert.match(validator.commit, /^[a-f0-9]{40}$/);
    const notice = await readFile(new URL('../vendor/pdfjs/NOTICE', import.meta.url), 'utf8');
    assert.ok(notice.includes(validator.repository + '/tree/' + validator.commit));
    assert.ok(notice.includes(manifest.repository + '/tree/' + manifest.commit));
    assert.equal(validator.version, '0.14.0');
    assert.deepEqual(validator.checks.signatureContents, {
        source: 'packages/pdfa-validator/signature.js',
        sha256: '30ec6190e985d8000e7bb593d4dac3375f052dbaf3d35a33dc24e9ccf69363ca',
    });
    assert.equal(validator.apiVersion, 1);
    assert.deepEqual(validator.checks.type4Calculator, {
        source: 'packages/pdfa-validator/calculator.js',
        sha256: '8e7254fd5533c7f45ea16947972e03d23cbaa2d117f75a436e9817d87c1bf01d',
    });
    assert.deepEqual(validator.checks.cidSystem, {
        source: 'packages/pdfa-validator/cid.js',
        sha256: 'a96aca1e6fd7e468bd5e1b6e1d6417b3645ca4a5c5ed2730d4ec5f434bb8814d',
    });
    assert.deepEqual(validator.checks.fontFlags, {
        source: 'packages/pdfa-validator/font_flags.js',
        sha256: '91ced123ef12bb3423d6646703c7afdf8683f4d0aa2b707ede5fb6e01dc22fdf',
    });
    assert.deepEqual(validator.checks.jpxAlpha, {
        source: 'packages/pdfa-validator/jpx.js',
        sha256: 'd3a375f093a9207e8e46c629e1eac2bcc585abaf292bf42cb078b8097a164905',
    });
    assert.deepEqual(validator.checks.jpxPdfA, {
        source: 'packages/pdfa-validator/jpx_pdfa.js',
        sha256: 'ed364a562ba1648fd7d75ade6463d4d9c8a43f82c4dbf2faf145298d735c8f92',
    });
    assert.deepEqual(validator.checks.jpxCodestream, {
        source: 'packages/pdfa-validator/jpx_codestream.js',
        sha256: '355d1f97ca3057acd3df4910c50c7488ebe7b0663485b9012b81aac9ebe989f9',
    });
    assert.deepEqual(validator.checks.trueType, {
        source: 'packages/pdfa-validator/truetype.js',
        sha256: '1a4e2adff745afeda628536c0ec1f08a184712a20f3996e2b4a4e8e54175b86e',
    });
    assert.deepEqual(validator.checks.type1Geometry, {
        source: 'packages/pdfa-validator/type1_geometry.js',
        sha256: 'd4fd8a667cd46660ce6b8efc25020b60fe65981c3213c1bb896ac9ded89621f5',
    });
    assert.deepEqual(validator.checks.type1CounterControl, {
        source: 'packages/pdfa-validator/type1_counter.js',
        sha256: '5c86e0b5487511f98bdd70c8d753bcd0a0fcad1ce22b7baeb9919938d7d8f37d',
    });
    assert.deepEqual(validator.checks.type1OtherSubrs, {
        source: 'packages/pdfa-validator/type1_othersubr.js',
        sha256: '6c2077696e073fff61b52136f017e765e3bc18ef47870ddb3a7c2ed28891c563',
    });
    for (const [name, hash] of Object.entries(manifest.files)) assert.equal(await sha256(await readFile(new URL('../vendor/pdfjs/' + name, import.meta.url))), hash);
    for (const name of ['index.html', 'app.js']) assert.doesNotMatch(await readFile(new URL('../' + name, import.meta.url), 'utf8'), /cdnjs.*pdf|pdfjsLib/);
});
for (const options of [{}, { compressed: true, objectStream: true }, { incremental: true, compressed: true }]) {
    test('Local extraction and basis checks preserve original bytes: ' + JSON.stringify(options), async () => {
        const bytes = makePdf(xml, options), original = await sha256(bytes);
        const data = await extractInvoice(bytes, adapter);
        assert.equal(await sha256(bytes), original);
        assert.equal(data.content, xml);
        assert.equal(data.pdfReport.xmlSha256, await sha256(new TextEncoder().encode(xml)));
        assert.equal(status(data, 'embedding'), 'pass');
        assert.equal(status(data, 'metadata'), 'pass');
        assert.equal(status(data, 'pdf'), 'unknown');
        assert.equal(data.pdfReport.pdfA.profile, '3b');
        assert.ok(data.pdfReport.pdfA.rules.every(completed));
        assert.equal(data.pdfReport.pdfA.structureCounts.revisions, options.incremental ? 2 : 1);
        assert.equal(data.pdfReport.status, 'partial');
        assert.ok(!JSON.stringify(data.pdfReport).includes('<rsm:CrossIndustryInvoice'));
    });
}
for (const [name, options, stage, expected, expectedPdf = 'unknown'] of [
    ['missing AF', { missingAF: true }, 'embedding', 'fail', 'fail'],
    ['page association does not satisfy the invoice catalog check', { missingAF: true, pageAF: true }, 'embedding', 'fail'],
    ['wrong MIME', { mime: 'text#2fplain' }, 'embedding', 'fail'],
    ['AF only', { afOnly: true }, 'embedding', 'fail'],
    ['Source in DE is a warning in 2.5.2 and fatal in 2.6.0', { relationship: 'Source' }, 'embedding', 'unknown'],
    ['repaired PDF', { recovery: true }, 'embedding', 'unknown', 'fail'],
    ['missing XMP', { missingXMP: true }, 'metadata', 'fail', 'fail'],
    ['broken XMP', { xmp: '<broken>' }, 'metadata', 'fail', 'fail'],
    ['DTD in XMP', { xmp: '<!DOCTYPE x><x/>' }, 'metadata', 'fail'],
    ['DE/DE XMP filename has different severities by release', { xmp: xmpFor().replace('fx:DocumentFileName="factur-x.xml"', 'fx:DocumentFileName="other.xml"') }, 'metadata', 'unknown'],
    ['listed profile mismatches the XML (BR-HYBRID-15)', { xmp: xmpFor('EXTENDED') }, 'metadata', 'unknown'],
    ['wrong namespace', { xmp: xmpFor().replace('http://www.aiim.org/pdfa/ns/id/', 'https://fake.invalid/') }, 'metadata', 'fail', 'fail'],
    ['PDF/A-2 ID', { xmp: xmpFor().replace('pdfaid:part="3"', 'pdfaid:part="2"') }, 'metadata', 'fail'],
    ['unknown version', { xmp: xmpFor().replace('fx:Version="1.0"', 'fx:Version="9.9"') }, 'metadata', 'unknown'],
]) test(name, async () => {
    const data = await extractInvoice(makePdf(xml, options), adapter);
    assert.equal(status(data, stage), expected);
    assert.equal(status(data, 'pdf'), expectedPdf);
});
for (const options of [{ duplicate: true }, { conflicting: true }]) test('Reject ambiguous XML source: ' + JSON.stringify(options), async () => {
    await assert.rejects(extractInvoice(makePdf(xml, options), adapter), /Mehrere|Widersprüchliche/);
});

test('Hash, extracted invoice and file checks use the same snapshot even if the caller reuses the buffer', async () => {
    const pdfjs = await loadPdfRuntime();
    const original = makePdf(xml);
    const replacement = makePdf(xml.replace('TEST-2026-001', 'TEST-2026-002'));
    for (const params of [adapter, { ...adapter, pdfjs }]) {
        const input = Buffer.from(original);
        const pending = extractInvoice(input, params);
        input.set(replacement);
        input[0] = 0;
        const data = await pending;
        assert.equal(data.pdfReport.sourceSha256, await sha256(original));
        assert.equal(data.content, xml);
        assert.equal(data.pdfReport.pdfA.rules.find(rule => rule.id === '6.1.2-1').status, 'pass');
    }
});

function withSupplement({ refs, filename = 'readme.txt', unicode = filename, key = 'readme.txt', mime = 'application#2fxml', payload = xml.replace('TEST-2026-001', 'TEST-2026-002') }) {
    const bytes = Buffer.from(payload);
    return appendPdfRevision(makePdf(xml, { extraMime: 'text#2fplain' }), new Map([
        [7, `<< /Names [(factur-x.xml) 4 0 R (${key}) 8 0 R] >>`],
        [8, `<< /Type /Filespec /F (${filename}) /UF (${unicode}) /AFRelationship /Supplement /EF << ${refs} >> >>`],
        [10, `<< /Type /EmbeddedFile /Subtype /${mime} /Length ${bytes.length} >>\nstream\n${bytes.toString('latin1')}\nendstream`],
    ]));
}

test('A supplementary Filespec cannot hide a second CII behind a different EF mapping', async () => {
    for (const refs of ['/F 9 0 R /UF 10 0 R', '/F 10 0 R /UF 9 0 R', '/F 9 0 R /DOS 10 0 R', '/F 9 0 R /Mac 10 0 R', '/F 9 0 R /Unix 10 0 R']) {
        await assert.rejects(extractInvoice(withSupplement({ refs }), adapter), /Widersprüchliche XML-Streams/, refs);
    }
    await assert.rejects(extractInvoice(withSupplement({ refs: '/F 10 0 R /UF 10 0 R' }), adapter), /Mehrere mögliche/);
    await assert.rejects(extractInvoice(withSupplement({ refs: '/F 10 0 R /UF null' }), adapter), /nicht lesbar/);
});

test('A possible XML invoice with an unsupported encoding cannot be silently ignored', async () => {
    for (const encoding of ['cp1252', 'koi8-r', 'Shift_JIS']) {
        const payload = xml.replace('UTF-8', encoding).replace('TEST-2026-001', 'TEST-2026-002');
        for (const mime of ['application#2fxml', 'text#2fplain']) {
            const pdf = withSupplement({ refs: '/F 10 0 R /UF 10 0 R', payload, mime });
            await assert.rejects(extractInvoice(pdf, adapter), /nicht eindeutig|Mehrere mögliche/);
        }
    }
});

test('An unreadable second invoice is recognized by either filename or its name tree key', async () => {
    for (const options of [
        { filename: 'factur-x.xml', unicode: 'readme.txt', refs: '/F null' },
        { unicode: 'XRECHNUNG.XML', refs: '/UF null' },
        { key: 'zugferd-invoice.xml', refs: '' },
        { key: 'other.xml', refs: '/F null' },
    ]) {
        await assert.rejects(extractInvoice(withSupplement(options), adapter), /nicht lesbar/);
    }
    const unresolved = appendPdfRevision(makePdf(xml), [[7, '<< /Names [(factur-x.xml) 4 0 R (xrechnung.xml) null] >>']]);
    await assert.rejects(extractInvoice(unresolved, adapter), /Namensbaum ist nicht lesbar/);
});

test('Different supplementary streams without invoice content remain separate from the invoice', async () => {
    const data = await extractInvoice(withSupplement({ refs: '/F 9 0 R /UF 10 0 R', payload: '<delivery-note/>' }), adapter);
    assert.equal(data.content, xml);
    assert.equal(status(data, 'embedding'), 'pass');
    const [first, second] = data.pdfReport.files.find(file => file.filename.value === 'readme.txt').embeddedFiles;
    assert.equal(first.sha256, await sha256(Buffer.from('Supplement')));
    assert.equal(second.sha256, await sha256(Buffer.from('<delivery-note/>')));
});

async function applyEmbeddedXml(result, data) {
    const validator = await createValidator();
    try {
        V.applyXmlReport(result, await validator.validateXml(data.bytes));
        assert.equal(result.checks.find(c => c.id === 'xml').status, 'pass');
    } finally { validator.dispose(); }
}

test('PDF findings persist after successful XML validation and reports cannot be rebound', async () => {
    const input = makePdf(xml, { missingAF: true });
    const data = await extractInvoice(input, adapter);
    const result = { ...V.preflight(xml, { isPdf: true }), sourceSha256: await sha256(input), xmlSha256: await sha256(data.bytes) };
    assert.throws(() => V.applyPdfReport(result, { ...data.pdfReport, xmlSha256: 'wrong' }), /Prüfsumme/);
    V.applyPdfReport(result, data.pdfReport);
    await applyEmbeddedXml(result, data);
    assert.equal(V.summary(result).status, 'fail');
    assert.ok(result.issues.some(i => i.rule === 'PDF-AF'));
    assert.equal(result.checks.filter(c => c.id === 'embedding').length, 1);
});
test('Successful basis checks never certify the PDF/A container', async () => {
    const input = makePdf(xml), data = await extractInvoice(input, adapter);
    const result = { ...V.preflight(xml, { isPdf: true }), sourceSha256: await sha256(input), xmlSha256: await sha256(data.bytes) };
    V.applyPdfReport(result, data.pdfReport);
    await applyEmbeddedXml(result, data);
    assert.equal(V.summary(result).status, 'unknown');
    assert.match(V.summary(result).label, /Textdarstellung und PDF\/A offen/);
});

test('A PDF/A-4f declaration leaves compliance open without applying PDF/A-3 rules', async () => {
    // Identification only. This synthetic PDF is not proof of PDF/A-4f compliance.
    const xmp = xmpFor().replace('pdfaid:part="3"', 'pdfaid:part="4" pdfaid:rev="2020"')
        .replace('pdfaid:conformance="B"', 'pdfaid:conformance="F"');
    const pdf = makePdf(xml, { xmp });
    const data = await extractInvoice(pdf, adapter);
    assert.equal(status(data, 'pdf'), 'unknown');
    assert.equal(data.pdfReport.pdfA.profile, '4f');
    assert.equal(data.pdfReport.pdfA.status, 'unsupported');
    assert.deepEqual(data.pdfReport.pdfA.rules, []);
    assert.equal(data.pdfReport.status, 'partial');
    assert.ok(data.pdfReport.issues.some(i => i.rule === 'PDF-A-UNSUPPORTED' && i.severity === 'warning'));
    const result = { ...V.preflight(xml, { isPdf: true }), sourceSha256: await sha256(pdf), xmlSha256: await sha256(data.bytes) };
    V.applyPdfReport(result, data.pdfReport);
    await applyEmbeddedXml(result, data);
    assert.equal(V.summary(result).status, 'unknown');
    assert.match(V.summary(result).label, /PDF\/A-4f.*nicht unterstützt/);
    const broken = await extractInvoice(makePdf(xml, { xmp, missingAF: true }), adapter);
    assert.equal(broken.pdfReport.status, 'invalid');
    assert.equal(status(broken, 'embedding'), 'fail');
    const wrongPart = await extractInvoice(makePdf(xml, { xmp: xmp.replace('conformance="F"', 'conformance="E"') }), adapter);
    assert.equal(status(wrongPart, 'metadata'), 'fail');
});

test('A proven PDF/A file error remains after successful XML validation', async () => {
    const input = Buffer.concat([makePdf(xml), Buffer.from('trailing data')]);
    const data = await extractInvoice(input, adapter);
    const result = { ...V.preflight(xml, { isPdf: true }), sourceSha256: await sha256(input), xmlSha256: await sha256(data.bytes) };
    V.applyPdfReport(result, data.pdfReport);
    await applyEmbeddedXml(result, data);
    assert.equal(status(data, 'embedding'), 'pass');
    assert.equal(status(data, 'metadata'), 'pass');
    assert.equal(status(data, 'pdf'), 'fail');
    assert.equal(V.summary(result).status, 'fail');
    assert.ok(result.issues.some(issue => issue.stage === 'pdf' && issue.rule === '6.1.3-3'));
});

test('The PDF and hybrid summaries identify profile and underlying PDF violations independently', async () => {
    const badProfile = makePdfaColorFixture(xml, { icc: 'mismatch', paint: '/Icc cs 1 sc 0 0 10 10 re f' });
    for (const [bytes, format, profile] of [
        [badProfile, true, false],
        [Buffer.concat([makePdf(xml), Buffer.from('trailing data')]), false, true],
        [Buffer.concat([badProfile, Buffer.from('trailing data')]), true, true],
    ]) {
        const { pdfReport } = await extractInvoice(bytes, adapter);
        const check = pdfReport.checks.find(c => c.id === 'pdf');
        assert.equal(check.status, 'fail');
        const messages = [check.detail];
        for (const edition of Object.values(pdfReport.hybrid.versions)) {
            const rule = edition.rules.find(r => r.id === 'BR-HYBRID-02');
            assert.equal(rule.status, 'fail');
            messages.push(rule.message);
        }
        for (const message of messages) {
            assert.equal(message.includes('ISO 32000-1'), format, message);
            assert.equal(message.includes('ISO 19005-3'), profile, message);
        }
        const failures = pdfReport.issues.filter(i => i.stage === 'pdf' && !i.release);
        if (format) assert.match(failures.find(i => i.rule === 'PDF-ICC-STRUCTURE').message, /ISO 32000-1:2008, 8\.6\.5\.5/);
        if (profile) assert.match(failures.find(i => i.rule === '6.1.3-3').message, /ISO 19005-3:2012, 6\.1\.3/);
    }
});
for (const profile of ['basic', 'extended']) test('XMP profile consistency for ' + profile, async () => {
    const source = await readFile(new URL('fixtures/invoice-' + profile + '.xml', import.meta.url), 'utf8');
    const data = await extractInvoice(makePdf(source, { xmp: xmpFor(profile.toUpperCase()) }), adapter);
    assert.equal(status(data, 'metadata'), 'pass');
});
test('XMP element notation and duplicate fields are handled without first-value wins', async () => {
    const elements = xmpFor().replace(/ (pdfaid|fx):([A-Za-z]+)="([^"]*)"/g, '').replace('/></rdf:RDF>', '><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description></rdf:RDF>');
    assert.equal(status(await extractInvoice(makePdf(xml, { xmp: elements }), adapter), 'metadata'), 'pass');
    const duplicate = xmpFor().replace('/></rdf:RDF>', '><fx:Version>1.0</fx:Version></rdf:Description></rdf:RDF>');
    const data = await extractInvoice(makePdf(xml, { xmp: duplicate }), adapter);
    assert.equal(status(data, 'metadata'), 'unknown');
    assert.deepEqual(data.pdfReport.issues.filter(i => i.rule === 'BR-HYBRID-09').map(i => i.severity), ['error', 'warning']);
});

function renameInvoiceAttachment(pdf, filename) {
    return appendPdfRevision(pdf, [
        [4, `<< /Type /Filespec /F (${filename}) /UF (${filename}) /AFRelationship /Alternative /EF << /F 5 0 R /UF 5 0 R >> >>`],
        [7, `<< /Names [(${filename}) 4 0 R] >>`],
    ]);
}

test('Current Factur-X profiles require the exact invoice filename even when XMP agrees', async () => {
    for (const [profile, id, filename] of [
        ['MINIMUM', 'urn:factur-x.eu:1p0:minimum', 'other.xml'],
        ['BASIC WL', 'urn:factur-x.eu:1p0:basicwl', 'other.xml'],
        ['BASIC', 'urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basic', 'zugferd-invoice.xml'],
        ['EN 16931', 'urn:cen.eu:en16931:2017', 'FACTUR-X.XML'],
        ['EN16931', 'urn:cen.eu:en16931:2017', 'wrong.xml'],
        ['EXTENDED', 'urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended', 'xrechnung.xml'],
    ]) {
        const xmp = xmpFor(profile).replace('factur-x.xml', filename);
        const source = xml.replace('urn:cen.eu:en16931:2017', id);
        const data = await extractInvoice(renameInvoiceAttachment(makePdf(source, { xmp }), filename), adapter);
        assert.equal(status(data, 'metadata'), 'unknown', profile);
        assert.ok(data.pdfReport.issues.some(issue => issue.rule === 'BR-HYBRID-08' && issue.release === '2.5.2' && issue.severity === 'error'), profile);
        assert.ok(data.pdfReport.issues.some(issue => issue.rule === 'BR-HYBRID-08' && issue.release === '2.6.0' && issue.severity === 'warning'), profile);
        if (profile === 'EN16931') assert.ok(data.pdfReport.issues.some(issue => issue.rule === 'BR-HYBRID-07'));
        assert.equal(status(data, 'embedding'), 'fail', profile);
        assert.equal(data.pdfReport.issues.filter(issue => issue.rule === 'BR-HYBRID-13' && issue.severity === 'error').length, 2, profile);
        assert.ok(!data.pdfReport.issues.some(issue => issue.rule === 'BR-HYBRID-14'), profile);
    }
});

test('A bad or legacy version cannot exempt a wrong attachment name in the FX namespace', async () => {
    for (const version of ['9.9', '2p0', '']) {
        const xmp = xmpFor().replace('factur-x.xml', 'other.xml').replace('fx:Version="1.0"', `fx:Version="${version}"`);
        const data = await extractInvoice(renameInvoiceAttachment(makePdf(xml, { xmp }), 'other.xml'), adapter);
        assert.equal(status(data, 'metadata'), 'unknown');
        assert.equal(status(data, 'embedding'), 'fail');
        assert.deepEqual(data.pdfReport.issues.filter(i => i.rule === 'BR-HYBRID-13').map(i => i.severity), ['error', 'error']);
    }
});

for (const namespaceVersion of ['1p0', '2p0']) test(`Legacy ZUGFeRD XMP namespace ${namespaceVersion} is recognized`, async () => {
    const namespace = `urn:zugferd:pdfa:CrossIndustryDocument:invoice:${namespaceVersion}#`;
    const xmp = xmpFor()
        .replaceAll('urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#', namespace)
        .replace('Factur-X PDF/A Extension Schema', 'ZUGFeRD PDFA Extension Schema')
        .replace('>fx<', '>zf<')
        .replace('xmlns:fx=', 'xmlns:zf=')
        .replaceAll(' fx:', ' zf:')
        .replace('zf:Version="1.0"', 'zf:Version="2p0"')
        .replace('factur-x.xml', 'zugferd-invoice.xml');
    const input = renameInvoiceAttachment(makePdf(xml, { xmp }), 'zugferd-invoice.xml');
    const data = await extractInvoice(input, adapter);
    assert.equal(data.filename, 'zugferd-invoice.xml');
    assert.equal(data.pdfReport.metadata.namespace, namespace);
    assert.equal(data.pdfReport.metadata.Version, '2p0');
    assert.equal(status(data, 'metadata'), 'pass');
    assert.equal(status(data, 'pdf'), 'unknown');
});

test('XRechnung 3.0 hybrid metadata matches the embedded invoice', async t => {
    const source = await readFile(new URL('fixtures/invoice-xrechnung.xml', import.meta.url), 'utf8');
    const xmp = xmpFor('XRECHNUNG')
        .replace('fx:DocumentFileName="factur-x.xml"', 'fx:DocumentFileName="xrechnung.xml"')
        .replace('fx:Version="1.0"', 'fx:Version="3.0"');
    const make = metadata => makePdf(source, { xmp: metadata, mime: 'text#2fxml' });

    await t.test('official XRechnung metadata values and filename', async () => {
        const data = await extractInvoice(renameInvoiceAttachment(make(xmp), 'xrechnung.xml'), adapter);
        assert.equal(data.filename, 'xrechnung.xml');
        assert.equal(data.content, source);
        assert.equal(data.pdfReport.profile, 'XRechnung 3.0 (CII)');
        assert.equal(data.pdfReport.metadata.Version, '3.0');
        assert.equal(data.pdfReport.metadata.ConformanceLevel, 'XRECHNUNG');
        assert.equal(status(data, 'embedding'), 'pass');
        assert.equal(status(data, 'metadata'), 'pass');
        assert.equal(status(data, 'pdf'), 'unknown');
    });

    await t.test('metadata declares a different invoice profile', async () => {
        const input = renameInvoiceAttachment(make(xmp.replace('fx:ConformanceLevel="XRECHNUNG"', 'fx:ConformanceLevel="EN 16931"')), 'xrechnung.xml');
        const data = await extractInvoice(input, adapter);
        assert.equal(status(data, 'metadata'), 'unknown');
        assert.deepEqual(data.pdfReport.issues.filter(i => i.rule === 'BR-HYBRID-15').map(i => i.severity), ['warning', 'warning']);
    });

    await t.test('metadata names a different attachment', async () => {
        const input = renameInvoiceAttachment(make(xmp.replace('fx:DocumentFileName="xrechnung.xml"', 'fx:DocumentFileName="factur-x.xml"')), 'xrechnung.xml');
        const data = await extractInvoice(input, adapter);
        assert.equal(status(data, 'metadata'), 'unknown');
        assert.equal(data.pdfReport.issues.filter(issue => issue.rule === 'BR-HYBRID-14' && issue.severity === 'warning').length, 2);
        assert.ok(data.pdfReport.issues.some(issue => issue.rule === 'BR-HYBRID-14' && issue.release === '2.6.0' && issue.exception === 'BR-FX-DE-03'));
    });

    await t.test('matching but nonconforming attachment names still fail', async () => {
        const data = await extractInvoice(make(xmp.replace('fx:DocumentFileName="xrechnung.xml"', 'fx:DocumentFileName="factur-x.xml"')), adapter);
        assert.equal(status(data, 'embedding'), 'fail');
        assert.equal(data.pdfReport.issues.filter(issue => issue.rule === 'BR-HYBRID-13' && issue.severity === 'error').length, 2);
    });

    await t.test('generic Factur-X version is not a verified XRechnung version', async () => {
        const input = renameInvoiceAttachment(make(xmp.replace('fx:Version="3.0"', 'fx:Version="1.0"')), 'xrechnung.xml');
        const data = await extractInvoice(input, adapter);
        assert.equal(status(data, 'metadata'), 'unknown');
        assert.deepEqual(data.pdfReport.issues.filter(i => i.rule === 'BR-HYBRID-09').map(i => i.severity), ['error', 'warning']);
    });
});
