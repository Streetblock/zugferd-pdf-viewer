import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import test, { after } from 'node:test';
import { completeFixture, simulateLocalReport } from './pdfa-profile-fixture.mjs';
import { JSDOM } from 'jsdom';
import { extractInvoice, finalizePdfReport } from '../src/pdf-validation.mjs';
import { assessHybrid } from '../src/hybrid-validation.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';
import { cvdFixture } from './xrechnung-cvd-cases.mjs';
import { XR_ID } from './xrechnung-cases.mjs';
import { createHarness } from './ferd-test-harness.mjs';
import { makeTextPdf } from './hybrid-text-fixtures.mjs';
import { appendPdfRevision, makeHybridPdf as makePdf, makeXRechnungPdf, xmpFor } from './pdf-fixtures.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
// Replace only the private receipt lookup in this test process. All normal
// imports (including the PDF extractor) still use the real implementation.
const hooks = registerHooks({
    resolve(specifier, context, next) {
        if (specifier === '../src/pdf-validation.mjs' && context.parentURL === new URL('../src/validation.js', import.meta.url).href) {
            return { url: new URL('./pdfa-profile-fixture.mjs', import.meta.url).href, shortCircuit: true };
        }
        return next(specifier, context);
    }
});
after(() => hooks.deregister());
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const country = '<ram:CountryID>DE</ram:CountryID>';
const filename = 'fx:DocumentFileName="factur-x.xml"';
const xmpName = name => xmpFor().replace(filename, `fx:DocumentFileName="${name}"`);

function changeCountry(party, replacement) {
    const tag = `<ram:${party}TradeParty>`;
    const start = xml.indexOf(tag);
    assert.ok(start !== -1);
    const changed = xml.slice(0, start) + xml.slice(start).replace(country, replacement);
    assert.notEqual(changed, xml);
    return changed;
}

function renamedAttachment(actual, unicode = actual, xmp = xmpFor()) {
    return appendPdfRevision(makePdf(xml, { xmp }), new Map([
        [4, `<< /Type /Filespec /F (${actual}) /UF (${unicode}) /AFRelationship /Alternative /EF << /F 5 0 R /UF 5 0 R >> >>`],
        [7, `<< /Names [(${actual}) 4 0 R] >>`]
    ]));
}

async function inspect(input, options = {}) {
    const { pdfReport } = await extractInvoice(input, { ...adapter, ...options });
    assert.deepEqual(Object.keys(pdfReport.hybrid.versions).sort(), ['2.5.2', '2.6.0']);
    return pdfReport;
}

function expectRule(report, id, old, current) {
    for (const [version, expected] of [['2.5.2', old], ['2.6.0', current]]) {
        const results = report.hybrid.versions[version].rules.filter(rule => rule.id === id);
        assert.equal(results.length, 1, `${version} ${id}`);
        assert.equal(results[0].status, expected, `${version} ${id}: ${JSON.stringify(results[0])}`);
        const relaxed = version === '2.6.0' && expected === 'warning';
        assert.equal(results[0].exception, relaxed ? 'BR-FX-DE-03' : undefined);
    }
}

const guideline = 'urn:cen.eu:en16931:2017';
const frenchCountry = '<ram:CountryID>FR</ram:CountryID>';
const frenchXR = (await readFile(new URL('fixtures/invoice-xrechnung.xml', import.meta.url), 'utf8'))
    .replaceAll(country, frenchCountry);

function nationalRules(report, release) {
    return report.hybrid.versions[release].rules.filter(r => r.stage === 'national' && r.status !== 'not-applicable');
}

function display(source, report) {
    return V.applyPdfReport({ ...V.preflight(source, { isPdf: true }),
        sourceSha256: report.sourceSha256, xmlSha256: report.xmlSha256 }, report);
}

// Exercise the future positive path without certifying a synthetic PDF. Supply
// explicit test doubles for a full PDF/A engine and painted text only. The
// invoice, profile rules, attachments, XMP and both assessments run as usual.
async function simulatedReport(source, { compatibilityMode = false, ...options } = {}) {
    const report = await inspect(makePdf(source, options));
    const { metadata, hybrid } = report;
    assert.equal(report.pdfA.status, 'partial');
    report.pdfA = completeFixture('3b', report.sourceSha256);
    report.issues = report.issues.filter(i => !i.release);
    report.hybrid = assessHybrid(hybrid, { ...hybrid, pdfA: report.pdfA, sourceSha256: report.sourceSha256, metadata, compatibilityMode,
        presentation: { ...hybrid.presentation, satisfied: true, message: 'Test' }, level: metadata.ConformanceLevel });
    finalizePdfReport(report);
    return simulateLocalReport(report);
}

function validatePdf(t) {
    const validator = createValidator();
    t.after(async () => (await validator).dispose());
    return async (source, pdfReport, options = {}) => (await validator).validateInvoice(source,
        { pdfReport, sourceSha256: pdfReport.sourceSha256, ...options });
}

test('Technical release verdicts are independent of visual review and of the other release', async t => {
    const validate = validatePdf(t);
    const newerOnly = xml.replace(/<ram:ApplicableHeaderTradeDelivery>.*?<\/ram:ApplicableHeaderTradeDelivery>/s, '');
    const olderOnly = xml.replace('unitCode="C62"', 'unitCode=""');
    for (const [source, options, expected] of [
        [xml, {}, ['pass', 'pass']],
        [xml, { mime: 'application#2fxml' }, ['fail', 'pass']],
        [xml, { relationship: 'Data' }, ['warning', 'fail']],
        [newerOnly, {}, ['fail', 'pass']],
        [olderOnly, {}, ['pass', 'fail']],
        [newerOnly, { relationship: 'Data' }, ['fail', 'fail']],
        [olderOnly, { mime: 'application#2fxml' }, ['fail', 'fail']],
    ]) {
        const pdf = await simulatedReport(source, options);
        const result = await validate(source, pdf);
        const { technical, visualReview, layers } = result.assessment;
        assert.deepEqual(Object.values(technical).map(v => v.status), expected);
        assert.deepEqual(Object.values(technical).map(v => v.strictStatus), expected);
        assert.equal(result.summary.status, expected.every(s => s === 'fail') ? 'fail' : 'pass');
        assert.equal(result.assessment.status, result.summary.status);
        if (result.summary.status === 'pass') {
            for (const v of Object.values(technical)) assert.equal(result.summary.label.includes(v.release), v.status !== 'fail');
            assert.match(result.summary.label, /Sichtprüfung ausstehend/);
        }
        assert.equal(visualReview.status, 'manual');
        assert.deepEqual(visualReview.rules.map(r => [r.release, r.id]), [
            ['2.5.2', 'BR-HYBRID-01'], ['2.6.0', 'BR-HYBRID-01'],
            ['2.6.0', 'BR-HYBRID-17'], ['2.6.0', 'BR-HYBRID-18'],
        ]);
        assert.equal(visualReview.rules[2].effectiveSeverity, 'warning');
        assert.equal(visualReview.rules[3].effectiveSeverity, 'fatal');
        assert.equal(layers.find(l => l.id === 'visual-review').status, 'manual');
        for (const v of Object.values(technical)) assert.equal(layers.find(l => l.id === 'technical-' + v.release).status, v.status);
    }
});

test('A local waiver is visible beside the strict technical verdict and cannot clear PDF/A or B2G', async t => {
    const validate = validatePdf(t);
    const report = await simulatedReport(xml, { relationship: 'Data', compatibilityMode: true });
    const r = await validate(xml, report);
    assert.equal(r.assessment.technical['2.6.0'].status, 'warning');
    assert.equal(r.assessment.technical['2.6.0'].strictStatus, 'fail');
    assert.match(r.summary.label, /^Kompatibilitätsmodus .*mit Warnungen/);
    const b2g = await validate(xml, report, { b2g: true });
    assert.ok(Object.values(b2g.assessment.technical).every(v => v.status === 'fail'));
    for (const status of ['partial', 'unsupported', 'invalid']) {
        const partial = await validate(xml, { ...report, pdfA: { ...report.pdfA, status } });
        const expected = status === 'invalid' ? 'fail' : 'unknown';
        assert.equal(partial.summary.status, expected);
        assert.ok(Object.values(partial.assessment.technical).every(v => v.status === expected));
        assert.equal(partial.assessment.technical['2.6.0'].strictStatus, 'fail');
    }
});

test('A partial PDF/A run stays open for current XRechnung even when the XML passes', async t => {
    const validate = validatePdf(t);
    const cius = await readFile(new URL('fixtures/invoice-xrechnung.xml', import.meta.url), 'utf8');
    const extension = cius.replace(XR_ID, XR_ID + '#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0');
    for (const source of [cius, extension, cvdFixture('cii')]) {
        const report = await inspect(makeXRechnungPdf(source));
        const r = await validate(source, report);
        assert.equal(r.summary.status, 'unknown');
        for (const part of Object.values(r.assessment.technical)) {
            assert.equal(part.xml, 'pass');
            assert.equal(part.pdfA, 'unknown');
            assert.equal(part.status, 'unknown');
        }
    }
});

test('Incomplete, contradictory and unrelated evidence cannot manufacture a technical pass', async t => {
    const validate = validatePdf(t);
    const report = await simulatedReport(xml, { mime: 'application#2fxml' });
    for (const mutate of [
        (v, p) => { p.pdfA.coverage = 'file-structure-subset'; },
        (v, p) => { p.pdfA.profile = '3u'; },
        (v, p) => { p.pdfA.rules[0].status = 'unknown'; },
        (v, p) => { p.checks.find(c => c.id === 'metadata').status = 'unknown'; },
        (v, p) => { p.hybrid.profileId = 'urn:other'; },
        (v, p) => { p.hybrid.buyerCountry = 'FR'; },
        (v, p) => { p.hybrid.sellerCountry = 'FR'; },
        (v, p) => { p.hybrid.domesticDE = false; },
        (v, p) => { p.hybrid.applicationSource = 'user'; },
        (v, p) => { p.checks.push({ id: 'pdf', status: 'pass' }); },
        (v, p) => { p.issues.push({ stage: 'embedding', severity: 'warning', rule: 'PDF-RECOVERY' }); },
        (v, p) => { p.issues.push({ release: '2.6.0', stage: 'embedding', rule: 'BR-HYBRID-12', severity: 'error' }); },
        (v, p) => { delete p.hybrid.versions['2.6.0']; },
        v => { v.release = '2.5.2'; },
        v => { v.strictStatus = 'fail'; },
        v => { v.rules = []; },
        v => { v.rules.pop(); },
        v => { v.rules.push(v.rules[0]); },
        v => { v.rules.find(r => r.id === 'BR-HYBRID-12').strictStatus = 'fail'; },
        v => { v.rules.find(r => r.id === 'BR-HYBRID-21').status = 'manual'; },
        v => { v.rules.find(r => r.id === 'BR-HYBRID-02').status = 'unknown'; },
    ]) {
        const copy = structuredClone(report);
        mutate(copy.hybrid.versions['2.6.0'], copy);
        const result = await validate(xml, simulateLocalReport(copy));
        assert.equal(result.assessment.technical['2.6.0'].status, 'unknown', String(mutate));
        assert.equal(result.summary.status, 'unknown', String(mutate));
    }
    const r = await validate(xml, report);
    V.applyXmlReport(r, { ...r.xmlValidation, issues: [{ severity: 'error' }] });
    assert.equal(V.pdfAssessment(r).technical['2.6.0'].status, 'unknown');
    assert.equal(V.summary(r).status, 'unknown');
});

test('A readable, valid XML and visible invoice text cannot conceal an unembedded font in either edition', async t => {
    const harness = await createHarness(t);
    const { pdfReport, xmlReport, summary } = await harness.inspectPdf(makeTextPdf(xml, 'visible'), { release: 'both' });
    assert.equal(xmlReport.status, 'valid');
    assert.equal(pdfReport.hybrid.presentation.satisfied, true);
    assert.equal(pdfReport.pdfA.status, 'invalid');
    assert.ok(pdfReport.pdfA.rules.some(r => r.id === '6.2.11.4.1-1' && r.status === 'fail'));
    assert.deepEqual(Object.values(pdfReport.hybrid.versions).map(v => v.status), ['fail', 'fail']);
    expectRule(pdfReport, 'BR-HYBRID-02', 'fail', 'fail');
    assert.match(pdfReport.hybrid.versions['2.5.2'].rules.find(r => r.id === 'BR-HYBRID-02').message,
        /BR-FX-DE-03.*Nachweis fehlt/);
    assert.deepEqual(pdfReport.issues.filter(i => i.rule === 'BR-HYBRID-02').map(i => [i.release, i.severity]),
        [['2.5.2', 'error'], ['2.6.0', 'error']]);
    assert.equal(summary.status, 'fail');
    assert.match(summary.label, /PDF\/A/);
});

test('BR-HYBRID-02 distinguishes a declaration from conformity, missing evidence and a prohibited profile', async () => {
    for (const [part, level, status] of [['3', 'A', 'unknown'], ['3', 'B', 'unknown'], ['3', 'U', 'unknown'],
        ['4', 'F', 'unknown'], ['2', 'B', 'fail'], ['4', 'E', 'fail'], ['3', 'F', 'fail']]) {
        const xmp = xmpFor().replace('part="3"', 'part="' + part + '"').replace('conformance="B"', 'conformance="' + level + '"');
        const report = await inspect(makePdf(xml, { xmp }));
        expectRule(report, 'BR-HYBRID-02', status, status);
        assert.deepEqual(Object.values(report.hybrid.versions).map(v => v.status), [status, status], part + level);
        if (part === '4' && level === 'F') assert.equal(report.pdfA.status, 'unsupported');
        assert.equal(V.summary(display(xml, report)).status, status);
        if (status === 'fail') assert.match(V.summary(display(xml, report)).label, /PDF\/A-Kennung/);
    }
    const ambiguous = xmpFor().replace('/></rdf:RDF>', '><pdfaid:part>2</pdfaid:part></rdf:Description></rdf:RDF>');
    const duplicate = await inspect(makePdf(xml, { xmp: ambiguous }));
    assert.equal(duplicate.metadata.part, '');
    assert.ok(duplicate.pdfA.rules.some(r => r.id === '6.6.2.1-4' && r.status === 'fail'));
    expectRule(duplicate, 'BR-HYBRID-02', 'fail', 'fail');

    const missing = await inspect(makePdf(xml, { xmp: xmpFor().replace('pdfaid:part="3"', '') }));
    assert.equal(missing.metadata.part, '');
    assert.equal(missing.pdfA.status, 'partial');
    expectRule(missing, 'BR-HYBRID-02', 'unknown', 'unknown');
    assert.equal(missing.status, 'invalid'); // Independent metadata defect.
});

test('BR-HYBRID-01 describes the envelope without certifying legibility or comparing the contents', async () => {
    for (const mode of ['visible', 'scan', 'blank']) {
        const report = await inspect(makeTextPdf(xml, mode));
        expectRule(report, 'BR-HYBRID-01', 'info', 'info');
        assert.ok(!report.issues.some(i => i.rule === 'BR-HYBRID-01'));
        const result = display(xml, report);
        const detail = result.checks.find(c => c.id === 'hybrid').detail;
        assert.match(detail, /BR-HYBRID-01.*Hinweis/);
        assert.match(detail, /Lesbarkeit/);
        assert.match(detail, /BR-HYBRID-17.*manuell/);
        assert.doesNotMatch(detail, /undefined/);
    }
});

test('Both rule inventories retain the original severity and distinguish manual and inapplicable rules', async () => {
    for (const source of [xml, changeCountry('Buyer', frenchCountry)]) {
        const report = await inspect(makePdf(source), { germanApplication: true });
        for (const { release, rules } of Object.values(report.hybrid.versions)) {
            const modern = release === '2.6.0';
            const numbers = Array.from({ length: modern ? 22 : 15 }, (_, i) => String(i + 1).padStart(2, '0'));
            assert.deepEqual(rules.map(r => r.id), [...numbers, 'DE-01', 'DE-02', 'FR-01'].map(n => 'BR-HYBRID-' + n));
            const find = id => rules.find(r => r.id === 'BR-HYBRID-' + id);
            assert.equal(find('01').severity, 'info');
            assert.equal(find('02').severity, 'fatal');
            assert.equal(find('02').effectiveSeverity, 'fatal');
            assert.equal(find('11').severity, modern ? 'fatal' : 'warning');
            assert.equal(find('FR-01').status, 'not-applicable');
            if (!modern) continue;
            for (const id of ['17', '18']) {
                assert.equal(find(id).status, 'manual');
                assert.equal(find(id).severity, 'fatal');
                assert.equal(find(id).effectiveSeverity, source === xml && id === '17' ? 'warning' : 'fatal');
            }
        }
    }
    const xr = await inspect(makeXRechnungPdf(frenchXR));
    expectRule(xr, 'BR-HYBRID-10', 'not-applicable', 'not-applicable');
    const missing = await inspect(makePdf(xml, { missingXMP: true }));
    expectRule(missing, 'BR-HYBRID-15', 'unknown', 'unknown');
});

test('National profile exclusions are fatal for DE/DE, independently of embedding, XML support and BT-3', async () => {
    for (const [id, profile, level] of [['DE-01', 'minimum', 'MINIMUM'], ['DE-02', 'basicwl', 'BASIC WL']]) {
        const source = xml.replace(guideline, 'urn:factur-x.eu:1p0:' + profile).replace('>380<', '>751<');
        const report = await inspect(makePdf(source, { relationship: 'Data', xmp: xmpFor(level) }));
        expectRule(report, 'BR-HYBRID-' + id, 'fail', 'fail');
        expectRule(report, 'BR-HYBRID-11', 'pass', 'pass');
        assert.equal(report.status, 'invalid');
        assert.equal(report.checks.find(c => c.id === 'embedding').status, 'pass');
        assert.equal(report.issues.filter(i => i.stage === 'national' && i.severity === 'error').length, 2);
        const result = display(source, report);
        assert.equal(result.checks.find(c => c.id === 'national').status, 'fail');
        assert.equal(V.summary(result).status, 'fail');
        assert.match(V.summary(result).label, /Nationale Profilregel/);
    }
});

test('Only 2.6.0 uses the chosen German application for cross-border or incomplete country information', async () => {
    for (const replacement of ['', country + country, '<ram:CountryID>AT</ram:CountryID>']) {
        const source = changeCountry('Buyer', replacement).replace(guideline, 'urn:factur-x.eu:1p0:minimum');
        const input = makePdf(source, { relationship: 'Data', xmp: xmpFor('MINIMUM') });
        const auto = await inspect(input);
        const forced = await inspect(input, { germanApplication: true });
        for (const report of [auto, forced]) {
            assert.deepEqual(nationalRules(report, '2.5.2').map(r => r.status), replacement.includes('AT') ? [] : ['unknown']);
            assert.equal(report.hybrid.domesticDE, false);
            assert.equal(V.summary(display(source, report)).status, 'unknown');
        }
        assert.deepEqual(nationalRules(auto, '2.6.0').map(r => r.status), ['unknown']);
        assert.match(nationalRules(auto, '2.6.0')[0].message, /deutsche Umsatzsteuerzwecke/);
        assert.equal(nationalRules(forced, '2.6.0').find(r => r.id === 'BR-HYBRID-DE-01').status, 'fail');
        assert.deepEqual(forced.issues.filter(i => i.stage === 'national').map(i => i.release), ['2.6.0']);
        assert.equal(forced.status, 'partial');
    }
});

test('FR/FR excludes XRechnung even under a manual German application, including historical BT-24', async () => {
    for (const id of ['xeinkauf.de:kosit:xrechnung_3.0', 'xeinkauf.de:kosit:xrechnung_2.3', 'xoev-de:kosit:standard:xrechnung_2.1']) {
        const source = frenchXR.replace('xeinkauf.de:kosit:xrechnung_3.0', id);
        for (const germanApplication of [false, true]) {
            const report = await inspect(makeXRechnungPdf(source), { germanApplication });
            expectRule(report, 'BR-HYBRID-FR-01', 'fail', 'fail');
            assert.equal(report.status, 'invalid');
            assert.equal(report.hybrid.domesticDE, false);
            assert.deepEqual(report.issues.filter(i => i.stage === 'national').map(i => i.severity), ['error', 'error']);
            assert.equal(V.summary(display(source, report)).status, 'fail');
        }
    }
});

test('An ambiguous BT-24, XMP alone or a partial country pair cannot prove a national violation', async () => {
    const id = guideline + '#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
    for (const source of [frenchXR.replace(id, id + '-fake'), frenchXR.replace(id, id + '</ram:ID><ram:ID>' + id),
        frenchXR.replace(frenchCountry, ''), frenchXR.replace(frenchCountry, frenchCountry + frenchCountry)]) {
        const report = await inspect(makeXRechnungPdf(source));
        expectRule(report, 'BR-HYBRID-FR-01', 'unknown', 'unknown');
        assert.ok(!report.issues.some(i => i.stage === 'national'));
    }
    for (const source of [frenchXR.replace(frenchCountry, country), frenchXR.replaceAll(frenchCountry, country)]) {
        const report = await inspect(makeXRechnungPdf(source));
        expectRule(report, 'BR-HYBRID-FR-01', 'not-applicable', 'not-applicable');
    }
    const french = xml.replaceAll(country, frenchCountry);
    const mismatched = await inspect(makeXRechnungPdf(french));
    expectRule(mismatched, 'BR-HYBRID-FR-01', 'pass', 'pass');
    for (const [profile, level] of [['minimum', 'MINIMUM'], ['basicwl', 'BASIC WL']]) {
        const source = french.replace(guideline, 'urn:factur-x.eu:1p0:' + profile);
        const report = await inspect(makePdf(source, { relationship: 'Data', xmp: xmpFor(level) }));
        expectRule(report, 'BR-HYBRID-FR-01', 'pass', 'pass');
        assert.ok(!report.issues.some(i => i.stage === 'national'));
        assert.equal(V.summary(display(source, report)).status, 'unknown');
    }
});

test('DE/DE never relaxes the primary AFRelationship, including with another /Supplement attachment', async () => {
    for (const relationship of ['Alternative', 'Data', 'Source']) {
        const report = await inspect(makePdf(xml, { relationship, extraMime: 'text#2fplain' }));
        assert.equal(report.hybrid.sellerCountry, 'DE');
        assert.equal(report.hybrid.buyerCountry, 'DE');
        assert.equal(report.hybrid.application, 'DE');
        if (relationship === 'Alternative') expectRule(report, 'BR-HYBRID-11', 'pass', 'pass');
        else expectRule(report, 'BR-HYBRID-11', 'warning', 'fail');
        for (const id of ['BR-HYBRID-08', 'BR-HYBRID-13', 'BR-HYBRID-14']) expectRule(report, id, 'pass', 'pass');
    }
});

test('DE/DE relaxation applies to XMP name and match independently of the actual file name', async t => {
    for (const name of ['other.xml', 'Factur-X.xml', 'factur-x.xml ', ' factur-x.xml']) {
        await t.test(JSON.stringify(name), async () => {
            const report = await inspect(makePdf(xml, { xmp: xmpName(name) }));
            expectRule(report, 'BR-HYBRID-08', 'fail', 'warning');
            expectRule(report, 'BR-HYBRID-13', 'pass', 'pass');
            expectRule(report, 'BR-HYBRID-14', 'warning', 'warning');
            assert.equal(report.hybrid.versions['2.5.2'].status, 'fail');
            assert.equal(report.hybrid.versions['2.6.0'].status, 'unknown'); // Empty page, BR-HYBRID-21 open.
        });
    }
    const element = xmpFor().replace(filename, '').replace('/></rdf:RDF>',
        '><fx:DocumentFileName> factur-x.xml</fx:DocumentFileName></rdf:Description></rdf:RDF>');
    expectRule(await inspect(makePdf(xml, { xmp: element })), 'BR-HYBRID-14', 'warning', 'warning');
    const actual = await inspect(renamedAttachment('Factur-X.xml'));
    expectRule(actual, 'BR-HYBRID-08', 'pass', 'pass');
    expectRule(actual, 'BR-HYBRID-13', 'fail', 'fail');
    expectRule(actual, 'BR-HYBRID-14', 'warning', 'warning');
    const both = await inspect(renamedAttachment('other.xml', 'other.xml', xmpName('other.xml')));
    expectRule(both, 'BR-HYBRID-08', 'fail', 'warning');
    expectRule(both, 'BR-HYBRID-13', 'fail', 'fail');
    expectRule(both, 'BR-HYBRID-14', 'pass', 'pass');
});

test('BR-HYBRID-14 needs one XMP property and an unambiguous name in the current Filespec', async () => {
    const absent = xmpFor().replace(filename, '');
    const duplicate = xmpFor().replace('/></rdf:RDF>',
        '><fx:DocumentFileName>factur-x.xml</fx:DocumentFileName></rdf:Description></rdf:RDF>');
    for (const options of [{ xmp: absent }, { xmp: duplicate }, { missingXMP: true }]) {
        expectRule(await inspect(makePdf(xml, options)), 'BR-HYBRID-14', 'unknown', 'unknown');
    }
    const conflict = await inspect(renamedAttachment('other.xml', 'factur-x.xml'));
    expectRule(conflict, 'BR-HYBRID-13', 'fail', 'fail');
    expectRule(conflict, 'BR-HYBRID-14', 'warning', 'warning');
    assert.ok(conflict.issues.some(i => i.rule === 'PDF-FILENAME' && i.severity === 'error'));
    assert.equal(conflict.status, 'invalid');
});

test('BR-HYBRID-13 checks the Filespec independently of missing XMP and incomplete profiles', async () => {
    const absent = makePdf(xml, { missingXMP: true });
    expectRule(await inspect(absent), 'BR-HYBRID-13', 'pass', 'pass');
    const bad = appendPdfRevision(absent, new Map([
        [4, '<< /Type /Filespec /F (wrong.xml) /UF (wrong.xml) /AFRelationship /Alternative /EF << /F 5 0 R >> >>'],
    ]));
    expectRule(await inspect(bad), 'BR-HYBRID-13', 'fail', 'fail');
    const unknown = xml.replace(guideline, 'urn:other');
    const wrong = appendPdfRevision(makePdf(unknown), new Map([
        [4, '<< /Type /Filespec /F (not-allowed.xml) /UF (not-allowed.xml) /AFRelationship /Alternative /EF << /F 5 0 R >> >>'],
    ]));
    expectRule(await inspect(wrong), 'BR-HYBRID-13', 'fail', 'fail');
    expectRule(await inspect(makePdf(unknown)), 'BR-HYBRID-13', 'unknown', 'unknown');
    const missingUF = await inspect(makePdf(xml, { missingUF: true }));
    expectRule(missingUF, 'BR-HYBRID-12', 'fail', 'fail');
    expectRule(missingUF, 'BR-HYBRID-14', 'pass', 'pass');
    const noF = await inspect(revisionWithoutF());
    expectRule(noF, 'BR-HYBRID-12', 'fail', 'fail');
    expectRule(noF, 'BR-HYBRID-14', 'unknown', 'unknown');
    function revisionWithoutF() {
        return appendPdfRevision(makePdf(xml), [[4, '<< /Type /Filespec /UF (factur-x.xml) /AFRelationship /Alternative /EF << /F 5 0 R >> >>']]);
    }
});

test('The legacy ZUGFeRD filename is checked independently of its declared counterpart', async () => {
    for (const version of ['1p0', '2p0']) {
        const xmp = xmpFor().replaceAll('urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#',
            'urn:zugferd:pdfa:CrossIndustryDocument:invoice:' + version + '#').replace('fx:Version="1.0"', 'fx:Version="2p0"')
            .replace('factur-x.xml', 'zugferd-invoice.xml');
        const legacy = name => renamedAttachment(name, name, xmp);
        const correct = await inspect(legacy('zugferd-invoice.xml'));
        expectRule(correct, 'BR-HYBRID-13', 'pass', 'pass');
        expectRule(correct, 'BR-HYBRID-14', 'pass', 'pass');
        const wrong = await inspect(legacy('factur-x.xml'));
        expectRule(wrong, 'BR-HYBRID-13', 'fail', 'fail');
        expectRule(wrong, 'BR-HYBRID-14', 'warning', 'warning');
        const matching = await inspect(renamedAttachment('wrong.xml', 'wrong.xml', xmp.replace('zugferd-invoice.xml', 'wrong.xml')));
        expectRule(matching, 'BR-HYBRID-13', 'fail', 'fail');
        expectRule(matching, 'BR-HYBRID-14', 'pass', 'pass');
    }
});

test('§7.7 uses the exact XRechnung family in BT-24 without claiming XML support for other scenarios', async () => {
    for (const id of ['xoev-de:kosit:standard:xrechnung_2.1', 'xeinkauf.de:kosit:xrechnung_2.3',
        'xeinkauf.de:kosit:xrechnung_3.0#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0',
        'xeinkauf.de:kosit:xrechnung_3.0#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9']) {
        const source = frenchXR.replace('xeinkauf.de:kosit:xrechnung_3.0', id);
        const report = await inspect(makeXRechnungPdf(source));
        expectRule(report, 'BR-HYBRID-13', 'pass', 'pass');
        expectRule(report, 'BR-HYBRID-14', 'pass', 'pass');
        expectRule(report, 'BR-HYBRID-FR-01', 'fail', 'fail');
        expectRule(await inspect(makePdf(source)), 'BR-HYBRID-13', 'fail', 'fail');
        assert.notEqual(report.profile, 'XRechnung 3.0 (CII)');
    }
    const fake = frenchXR.replace('xrechnung_3.0', 'xrechnung_3.0#conformant#urn:example');
    expectRule(await inspect(makeXRechnungPdf(fake)), 'BR-HYBRID-13', 'unknown', 'unknown');
});

test('German application and the domestic exemption are distinct decisions', async t => {
    for (const party of ['Seller', 'Buyer']) {
        for (const [scenario, replacement] of [
            ['foreign', '<ram:CountryID>AT</ram:CountryID>'],
            ['missing', ''],
            ['lowercase', '<ram:CountryID>de</ram:CountryID>'],
            ['wrong namespace', '<other:CountryID xmlns:other="urn:other">DE</other:CountryID>'],
            ['wrong path', `<ram:Other>${country}</ram:Other>`],
            ['duplicate', country + country],
            ['conflicting', country + '<ram:CountryID>AT</ram:CountryID>'],
        ]) {
            await t.test(`${party} ${scenario}`, async () => {
                const source = changeCountry(party, replacement);
                const relationship = party === 'Seller' ? 'Data' : 'Source';
                const pdf = makePdf(source, { relationship, xmp: xmpName('other.xml') });
                const inferred = await inspect(pdf);
                assert.equal(inferred.hybrid.application, null);
                expectRule(inferred, 'BR-HYBRID-11', 'unknown', 'unknown');
                const explicit = await inspect(pdf, { germanApplication: true });
                assert.equal(explicit.hybrid.application, 'DE');
                expectRule(explicit, 'BR-HYBRID-11', 'warning', 'fail');
                for (const report of [inferred, explicit]) {
                    if (scenario === 'foreign') {
                        assert.equal(report.hybrid.sellerCountry, party === 'Seller' ? 'AT' : 'DE');
                        assert.equal(report.hybrid.buyerCountry, party === 'Buyer' ? 'AT' : 'DE');
                    }
                    expectRule(report, 'BR-HYBRID-08', 'fail', 'fail');
                    expectRule(report, 'BR-HYBRID-14', 'warning', 'fail');
                }
            });
        }
    }
});

test('A DE/DE mismatch warning cannot conceal independent document association or MIME violations', async () => {
    const report = await inspect(makePdf(xml, { xmp: xmpName('other.xml'), missingAF: true, mime: 'text#2fplain' }));
    expectRule(report, 'BR-HYBRID-14', 'warning', 'warning');
    for (const rule of ['PDF-AF', 'PDF-MIME']) {
        assert.ok(report.issues.some(issue => issue.rule === rule && issue.severity === 'error'), rule);
    }
    assert.equal(report.checks.find(c => c.id === 'embedding').status, 'fail');
    assert.equal(report.status, 'invalid');
});

test('A missing or mistyped relationship is also a structural error in both releases', async () => {
    for (const relationship of [null, 'alternative']) {
        const report = await inspect(makePdf(xml, { relationship }));
        expectRule(report, 'BR-HYBRID-11', 'warning', 'fail');
        assert.ok(report.issues.some(i => i.rule === 'PDF-RELATIONSHIP' && i.severity === 'error'));
        assert.equal(report.status, 'invalid');
    }
});

test('French application needs generation evidence for Data or Source and never gets the German exemption', async () => {
    const french = xml.replaceAll(country, '<ram:CountryID>FR</ram:CountryID>');
    for (const relationship of ['Data', 'Source', 'Alternative', 'Supplement']) {
        const report = await inspect(makePdf(french, { relationship, xmp: xmpName('other.xml') }));
        assert.equal(report.hybrid.application, 'FR');
        if (relationship === 'Alternative') expectRule(report, 'BR-HYBRID-11', 'pass', 'pass');
        else if (relationship === 'Supplement') expectRule(report, 'BR-HYBRID-11', 'warning', 'fail');
        else expectRule(report, 'BR-HYBRID-11', 'unknown', 'unknown');
        expectRule(report, 'BR-HYBRID-14', 'warning', 'fail');
    }
});

test('XML and embedding cannot be combined across different successful releases', async t => {
    const harness = await createHarness(t);
    for (const [source, options, validXml, validHybrid] of [
        [xml.replace(/<ram:ApplicableHeaderTradeDelivery>.*?<\/ram:ApplicableHeaderTradeDelivery>/s, ''),
            { relationship: 'Data' }, '2.6.0', '2.5.2'],
        [xml.replace('unitCode="C62"', 'unitCode=""'), { xmp: xmpName('other.xml') }, '2.5.2', '2.6.0']
    ]) {
        const { pdfReport, xmlReport, summary } = await harness.inspectPdf(makePdf(source, options), { release: 'both' });
        assert.equal(xmlReport.versions[validXml].status, 'valid');
        assert.equal(xmlReport.versions[validHybrid].status, 'invalid');
        assert.equal(pdfReport.hybrid.versions[validXml].status, 'fail');
        const edition = pdfReport.hybrid.versions[validHybrid];
        assert.equal(edition.status, 'unknown');
        assert.equal(edition.rules.find(r => r.id === 'BR-HYBRID-02').status, 'unknown');
        assert.ok(edition.rules.some(r => r.status === 'warning'));
        assert.equal(summary.status, 'fail');
        assert.match(summary.label, /Kein Regelstand/);
    }
});

test('BR-HYBRID-11 applies §7.7 independently of the XRechnung XML version and French profile exclusion', async () => {
    for (const id of ['xeinkauf.de:kosit:xrechnung_3.0', 'xeinkauf.de:kosit:xrechnung_2.3', 'xoev-de:kosit:standard:xrechnung_2.1']) {
        const source = frenchXR.replace('xeinkauf.de:kosit:xrechnung_3.0', id);
        const base = makeXRechnungPdf(source);
        const correct = await inspect(base);
        expectRule(correct, 'BR-HYBRID-11', 'pass', 'pass');
        expectRule(correct, 'BR-HYBRID-FR-01', 'fail', 'fail');
        for (const relationship of ['Source', 'Data']) {
            const input = appendPdfRevision(base, new Map([
                [4, `<< /Type /Filespec /F (xrechnung.xml) /UF (xrechnung.xml) /AFRelationship /${relationship} /EF << /F 5 0 R /UF 5 0 R >> >>`],
            ]));
            const wrong = await inspect(input);
            expectRule(wrong, 'BR-HYBRID-11', 'warning', 'fail');
            expectRule(wrong, 'BR-HYBRID-FR-01', 'fail', 'fail');
            const compatible = await inspect(input, { germanApplication: true, compatibilityMode: true });
            expectRule(compatible, 'BR-HYBRID-11', 'warning', 'fail');
            expectRule(compatible, 'BR-HYBRID-FR-01', 'fail', 'fail');
        }
    }
});

test('BR-HYBRID-11 rejects values prohibited by every profile even when BT-24 is ambiguous', async () => {
    const source = xml.replace(guideline, guideline + '</ram:ID><ram:ID>' + guideline);
    for (const relationship of ['Supplement', 'Unspecified', 'alternative', 'Data', 'Source', 'Alternative']) {
        const report = await inspect(makePdf(source, { relationship }));
        assert.equal(report.hybrid.profileId, '');
        if (['Data', 'Alternative'].includes(relationship)) {
            expectRule(report, 'BR-HYBRID-11', 'unknown', 'unknown');
        } else {
            expectRule(report, 'BR-HYBRID-11', 'warning', 'fail');
        }
    }
    const french = source.replaceAll(country, frenchCountry);
    const input = makePdf(french, { relationship: 'Source' });
    expectRule(await inspect(input), 'BR-HYBRID-11', 'unknown', 'unknown');
    expectRule(await inspect(input, { germanApplication: true }), 'BR-HYBRID-11', 'warning', 'fail');
});

test('BR-HYBRID-11 identifies the missing source or content evidence in the French application', async () => {
    const source = xml.replaceAll(country, frenchCountry);
    for (const [relationship, evidence] of [['Source', /aus der XML/], ['Data', /mehr Rechnungsdaten/], ['Alternative', /inhaltlich/]]) {
        const report = await inspect(makePdf(source, { relationship }));
        const expected = relationship === 'Alternative' ? 'pass' : 'unknown';
        expectRule(report, 'BR-HYBRID-11', expected, expected);
        for (const { rules } of Object.values(report.hybrid.versions)) {
            assert.match(rules.find(r => r.id === 'BR-HYBRID-11').message, evidence);
        }
    }
});
