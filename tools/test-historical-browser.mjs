// Exercise a static HTTPS deployment under a subpath. Chromium gets only
// in-memory responses from this checkout, with no server or external traffic.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { assessPlausibility, createValidator, PROFILE_ID } from '../src/xml-validator/node.mjs';
import { EN_ASSET_PATHS } from '../src/xml-validator/en16931.mjs';
import { assetHashes, cenAsset, historicalArchives, historicalAssets, planAsset } from '../src/xml-validator/historical-profiles.mjs';
import { XR_ARCHIVES, XR_ASSET_PATHS, XR_PACKS } from '../src/xml-validator/xrechnung-archives.mjs';
import { UBL_ASSETS, UBL_PACKS, UBL_PROFILE } from '../src/xml-validator/ubl-profiles.mjs';
import { sublineControls } from '../tests/kosit-variant-samples.mjs';
import { CVD_ID, cvdFixture } from '../tests/xrechnung-cvd-cases.mjs';
import { uploadInvoiceXml, uploadXRechnung } from '../tests/ubl-browser-cases.mjs';
import { PROFILE_PACKS, RELEASES, ruleAssets } from '../src/xml-validator/profiles.mjs';
import { cenAmountCases } from '../tests/cen-amount-cases.mjs';
import { cenCodeCases } from '../tests/cen-code-cases.mjs';
import { readViewerReport } from '../tests/viewer-browser-cases.mjs';
import { launchTestBrowser } from './launch-test-browser.mjs';

const [fork, executablePath = process.env.PDFJS_TEST_BROWSER] = process.argv.slice(2);
if (!fork || !executablePath) throw new Error('Usage: node tools/test-historical-browser.mjs PDFJS_CHECKOUT CHROME_EXECUTABLE');
const root = new URL('../', import.meta.url);
const base = 'https://viewer.invalid/invoices/viewer/';
const catalog = 'rules/historical/manifest.json';
const releases = Object.keys(historicalArchives);
const rules = new Set([
    ...EN_ASSET_PATHS.map(name => 'rules/' + name),
    ...XR_ASSET_PATHS.map(name => 'rules/' + name),
    ...ruleAssets(UBL_PACKS[0]).map(name => 'rules/' + UBL_ASSETS + '/' + name),
    ...Object.keys(assetHashes).map(name => 'rules/' + name),
    ...PROFILE_PACKS.flatMap(pack => ruleAssets(pack).map(name => 'rules/' + pack.key + '/' + name)),
]);
const fixture = await readFile(new URL('tests/fixtures/invoice.xml', root), 'utf8');
const xml = fixture.replaceAll('EUR', 'HRK');
const validator = await createValidator();
const expected = {};
let automatic;
try {
    for (const release of releases) {
        expected[release] = await validator.validateXml(xml, { release });
        assert.ok(['valid', 'invalid'].includes(expected[release].status), 'Build historical rules for ' + release + ' first');
    }
    automatic = await validator.validateInvoice(xml);
    assert.equal(automatic.assessment.history.mode, 'auto');
    assert.equal(automatic.assessment.status, 'unknown');
    assert.deepEqual(comparable(automatic.historicalXml), comparable(expected));
} finally { validator.dispose(); }

// Compare all findings, stages, counters and fingerprints. The execution time
// and processor-specific serialized SVRL are not part of this comparison.
function comparable(report) {
    return JSON.parse(JSON.stringify(report, (key, value) => ['checkedAt', 'svrl'].includes(key) ? undefined : value));
}

async function compareEn16931(page, fixtures) {
    const node = await createValidator();
    const browser = await page.evaluateHandle(async () => {
        const module = await import(new URL('dist/xml-validator.mjs', document.baseURI).href);
        return module.createValidator();
    });
    try {
        for (const [syntax, source] of Object.entries(fixtures)) {
            // Remove the national profile and its mandatory buyer reference.
            // A plain EN document must not run XRechnung or its overrides.
            const xml = source.replace(UBL_PROFILE, PROFILE_ID).replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, '');
            for (const [input, status, rule] of [
                [xml, 'valid'],
                [xml.replace('unitCode="C62"', 'unitCode="ZZ9"'), 'invalid', 'BR-CL-23'],
                [xml.replace('>119.00<', '>abc<'), 'invalid', 'XSD']
            ]) {
                const report = await uploadInvoiceXml(page, input);
                const reference = await node.validateXml(input, { release: 'both', includeEn16931: true });
                assert.deepEqual(comparable(report.xmlValidation), comparable(reference), syntax);
                const eu = syntax === 'cii' ? report.xmlValidation.en16931 : report.xmlValidation;
                assert.equal(eu.cenVersion, '1.3.17');
                assert.equal(eu.syntax, syntax);
                assert.equal(eu.status, status);
                assert.equal(eu.sourceSha256, report.xmlSha256);
                assert.equal(report.summary.status, status === 'valid' ? 'pass' : 'fail');
                assert.equal(report.checks.find(c => c.id === 'xml').status, report.summary.status);
                if (rule) assert.ok(eu.issues.some(i => i.rule === rule && i.severity === 'error'), syntax + ' ' + rule);
                if (rule === 'XSD') assert.equal(eu.schematron.fired, 0);
                else assert.deepEqual(eu.schematron.stages.map(s => s.key), ['cen']);
                if (syntax === 'cii') assert.ok(report.checks.some(c => c.id === 'ferd-comparison'));
                else assert.equal(report.xmlReleases, undefined);
            }
            // Also use the independent public API, switching policies on one
            // validator to catch cache collisions between the two editions.
            for (const cenVersion of ['1.3.17', '1.3.16', '1.3.17']) {
                const reference = await node.validateEn16931(xml, { cenVersion });
                const actual = await browser.evaluate((v, data, version) =>
                    v.validateEn16931(data, { cenVersion: version }), xml, cenVersion);
                assert.equal(actual.status, 'valid');
                assert.equal(actual.cenVersion, cenVersion);
                assert.deepEqual(comparable(actual), comparable(reference), syntax + ' ' + cenVersion);
            }
        }
        console.log('PASS EN 16931 in CII, UBL Invoice and CreditNote, both CEN editions, XSD and severity isolation.');
    } finally {
        node.dispose();
        await browser.evaluate(validator => validator.dispose());
        await browser.dispose();
    }
}

async function compareXr(page, validator, xml, status, historical = false) {
    const report = await uploadXRechnung(page, xml);
    const reference = await validator.validateXml(xml, { release: 'both' });
    assert.deepEqual(comparable(report.xmlValidation), comparable(reference), reference.profileId);
    assert.equal(report.xmlValidation.status, status, reference.profileId);
    const verdict = { valid: 'pass', invalid: 'fail', unsupported: 'unknown' }[status];
    assert.equal(report.summary.status, historical && status === 'valid' ? 'unknown' : verdict, reference.profileId);
    if (status !== 'unsupported') {
        assert.equal(report.checks.find(c => c.id === 'xml').status, verdict);
        assert.ok(report.summary.label.includes(reference.profile), report.summary.label);
    }
    return report.xmlValidation;
}

async function compareExtension(page, validator, fixtures) {
    const current = UBL_PROFILE + '#conformant#urn:xeinkauf.de:kosit:extension:xrechnung_3.0';
    for (const version of ['2.0', '2.1', '2.2', '2.3', '3.0']) {
        const historical = version !== '3.0';
        const id = historical ? XR_ARCHIVES[version].profileId + '#conformant#urn:xoev-de:kosit:extension:xrechnung_' + version : current;
        for (const [syntax, fixture] of Object.entries(fixtures)) {
            const xml = fixture.replace(UBL_PROFILE, id);
            if (syntax === 'ubl-creditnote' || (syntax === 'cii' && ['2.0', '2.1'].includes(version))) {
                await compareXr(page, validator, xml, 'unsupported');
                continue;
            }
            const result = await compareXr(page, validator, xml, 'valid', historical);
            assert.equal(result.xrechnungVariant, 'extension');
            assert.equal(result.xrechnungVersion, version);
            assert.ok(result.profile.includes('Extension'));
            const broken = xml.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, '');
            const failed = await compareXr(page, validator, broken, 'invalid', historical);
            assert.ok(failed.issues.some(i => i.rule === 'BR-DE-15' && i.severity === 'error'));
        }
    }
    // Switch scenarios while sharing the same UBL stylesheets. A tax category
    // on the subline satisfies BR-DEX-03 only in the second Extension case.
    const invoice = fixtures['ubl-invoice'];
    const { subline, taxed } = sublineControls(invoice);
    const broken = await compareXr(page, validator, subline.replace(UBL_PROFILE, current), 'invalid');
    assert.ok(broken.issues.some(i => i.rule === 'BR-DEX-03' && i.severity === 'error'));
    for (const extension of [false, true, false]) {
        const result = await compareXr(page, validator, extension ? taxed.replace(UBL_PROFILE, current) : taxed,
            extension ? 'valid' : 'invalid');
        assert.equal(result.issues.find(i => i.rule === 'UBL-CR-646').severity, extension ? 'info' : 'error');
    }
    console.log('PASS XRechnung Extension, 8 scenarios, unsupported combinations, BR-DEX-03 and CIUS severity isolation.');
}

async function compareCvd(page, validator, fixtures) {
    for (const [syntax, cius] of Object.entries(fixtures)) {
        const xml = cvdFixture(syntax);
        const valid = await compareXr(page, validator, xml, 'valid');
        assert.equal(valid.xrechnungVariant, 'cvd');
        assert.equal(valid.xrechnungVersion, '3.0');
        assert.ok(valid.profile.includes('CVD 0.9'));
        assert.equal(valid.issues.find(i => i.rule === 'BR-CL-13').severity, 'info');
        // Keep the vehicle data and change only BT-24. Sharing the XSLTs
        // must never extend the CVD code-list exception to the CIUS.
        const ordinary = await compareXr(page, validator, xml.replace(CVD_ID, UBL_PROFILE), 'invalid');
        assert.equal(ordinary.issues.find(i => i.rule === 'BR-CL-13').severity, 'error');
        const category = await compareXr(page, validator, xml.replace('>M2<', '>INVALID<'), 'invalid');
        assert.ok(category.issues.some(i => i.rule === 'BR-DE-CVD-04' && i.severity === 'error'));
        const missing = await compareXr(page, validator, cius.replace(UBL_PROFILE, CVD_ID), 'invalid');
        for (const rule of ['BR-DE-CVD-01', 'BR-DE-CVD-02', 'BR-DE-CVD-03']) {
            assert.ok(missing.issues.some(i => i.rule === rule && i.severity === 'error'), syntax + ' ' + rule);
        }
        await compareXr(page, validator, xml.replace('cvd_0.9', 'cvd_1.0'), 'unsupported');
    }
    console.log('PASS XRechnung CVD 0.9, all 3 scenarios, vehicle classification, missing data and CIUS severity isolation.');
}

// This function runs unchanged in both engines. Project each result before
// returning it across the browser connection so no SVRL documents accumulate.
async function cenResults(validator, release, cases) {
    const results = [];
    for (const { id, xml } of cases) {
        const report = await validator.validateXml(xml, { release });
        if (!['valid', 'invalid'].includes(report.status) || report.release !== release ||
            !(report.xsd.status === 'invalid' && report.status === 'invalid' ||
              report.xsd.status === 'valid' && report.schematron.status === report.status && report.schematron.fired > 0)) {
            throw new Error(`Incomplete EN16931 validation for ${release} / ${id}: ${report.status}`);
        }
        const { status, sourceSha256, rulesetSha256, schemaSha256, codeListSha256, xsd, schematron, issues } = report;
        results.push({
            id, status, sourceSha256, rulesetSha256, schemaSha256, codeListSha256,
            xsd: xsd.status, schematron: schematron.status, fired: schematron.fired,
            stages: (schematron.stages || []).map(s => [s.key, s.status, s.fired]),
            issues: issues.map(i => [i.stage, i.layer ?? null, i.rule, i.severity, i.location, i.originalFlag ?? null]),
        });
    }
    return results;
}

async function compareCenCases(page) {
    const cases = [...cenAmountCases(fixture), ...cenCodeCases(fixture)];
    const editions = [...releases, ...RELEASES];
    assert.equal(cases.length, 36);
    assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
    assert.equal(editions.length, 12);
    const hashes = cases.map(c => createHash('sha256').update(c.xml).digest('hex'));
    const browserValidator = await page.evaluateHandle(async () => {
        const module = await import(new URL('dist/xml-validator.mjs', document.baseURI).href);
        return module.createValidator();
    });
    const nodeValidator = await createValidator();
    try {
        for (const release of editions) {
            const actual = await page.evaluate(cenResults, browserValidator, release, cases);
            const reference = await cenResults(nodeValidator, release, cases);
            assert.equal(actual.length, cases.length);
            for (const [i, result] of actual.entries()) {
                const label = release + ' / ' + cases[i].id;
                assert.equal(result.sourceSha256, hashes[i], label);
                assert.deepEqual(result, reference[i], label);
            }
        }
    } finally {
        nodeValidator.dispose();
        await browserValidator.evaluate(validator => validator.dispose());
        await browserValidator.dispose();
    }
    console.log(`PASS Browser and Node agree on ${cases.length} EN16931 cases across ${editions.length} releases.`);
}

const browser = await launchTestBrowser(fork, executablePath);
try {
    const page = await browser.newPage();
    const errors = [], requests = [];
    let hosted = true, missing;
    const plans = () => new Set(requests.filter(name => name.startsWith('rules/historical/') && name !== catalog));
    page.on('pageerror', error => errors.push(error.message));
    await page.setRequestInterception(true);
    page.on('request', async request => {
        const url = request.url();
        if (url.startsWith('blob:' + new URL(base).origin + '/')) return request.continue();
        const name = url.slice(base.length) || 'index.html';
        if (request.method() !== 'GET' || !url.startsWith(base) || !(
            ['index.html', 'app.js', 'style.css', 'vendor/SaxonJS2.rt.js', 'dist/xml-validator.mjs', catalog].includes(name)
            || /^src\/(?:xml-validator\/)?[a-z-]+\.m?js$/.test(name) || rules.has(name))) {
            errors.push(request.method() + ' ' + url);
            return request.abort();
        }
        requests.push(name);
        if ((!hosted && name === catalog) || name === missing) return request.respond({ status: 404 });
        const contentType = { gz: 'application/gzip', html: 'text/html', css: 'text/css', json: 'application/json', xml: 'application/xml' }[name.split('.').pop()] || 'text/javascript';
        try {
            await request.respond({ contentType, body: await readFile(new URL(name, root)) });
        } catch (error) {
            errors.push(error.message);
            if (!request.isInterceptResolutionHandled()) await request.abort();
        }
    });
    await page.evaluateOnNewDocument(() => {
        HTMLAnchorElement.prototype.click = function () {
            if (this.hasAttribute('download')) window.testDownload = fetch(this.href).then(response => response.blob());
        };
    });
    const load = async () => {
        requests.length = 0;
        await page.goto(base, { waitUntil: 'networkidle0' });
        assert.deepEqual(errors, []);
        assert.ok(requests.includes(catalog));
        assert.equal(plans().size, 0, 'Discovery must only load the catalogue');
        assert.deepEqual(await page.$eval('#historical-xml', input => [input.checked, input.disabled]), [hosted, !hosted]);
        if (hosted) assert.equal(await page.$eval('#historical-release', input => input.value), 'auto');
    };
    const invoice = () => page.$eval('#file-input', (input, content) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([content], 'currency-hrk.xml', { type: 'application/xml' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, xml);
    const report = async () => {
        // The invoice stays the same on source switches. Wait for a fresh
        // render instead of mistaking the previous report for the new one.
        await page.waitForFunction(() => {
            const node = document.querySelector('#validation-hash').firstChild;
            return node && node !== window.lastHash && !document.querySelector('#download-report').disabled;
        }, { timeout: 90000 });
        await page.evaluate(() => { window.lastHash = document.querySelector('#validation-hash').firstChild; });
        assert.deepEqual(errors, []);
        return readViewerReport(page);
    };

    await load();
    const standalone = cenAmountCases(fixture).map(c => c.xml);
    const before = requests.length;
    const amounts = await page.evaluate(async inputs => {
        const { assessPlausibility } = await import(new URL('dist/xml-validator.mjs', document.baseURI).href);
        return Promise.all(inputs.map(xml => assessPlausibility(xml)));
    }, standalone);
    assert.deepEqual(amounts, await Promise.all(standalone.map(xml => assessPlausibility(xml))));
    assert.deepEqual(requests.slice(before).filter(name => name.startsWith('rules/')), []);
    console.log('PASS independent browser and Node calculations on 24 controls without rule requests.');

    const credit = await readFile(new URL('tests/fixtures/creditnote-xrechnung-ubl.xml', root));
    missing = 'rules/xrechnung-ubl/xrechnung.sef.json';
    const unavailable = await uploadXRechnung(page, credit);
    assert.equal(unavailable.summary.status, 'unknown');
    assert.equal(unavailable.xmlValidation.status, 'not-checked');
    assert.equal(unavailable.assessment.layers.find(layer => layer.id === 'xrechnung').status, 'unknown');
    assert.equal(unavailable.germanVat.status, 'review');
    assert.equal(unavailable.plausibility.status, 'consistent');
    assert.deepEqual(unavailable.plausibility, await assessPlausibility(credit));
    missing = undefined;
    const retried = await uploadXRechnung(page, credit);
    assert.equal(retried.summary.status, 'pass');
    assert.deepEqual(retried.germanVat, unavailable.germanVat);
    assert.deepEqual(retried.plausibility, unavailable.plausibility);
    assert.equal(plans().size, 0, 'No historical rule loads for UBL');
    assert.equal(requests.filter(name => name === 'rules/xrechnung-ubl/xrechnung.sef.json').length, 2);
    console.log('PASS UBL under static HTTPS, missing KoSIT stage, isolated VAT assessment and retry.');

    const archived = () => requests.filter(name => name.startsWith('rules/xrechnung-historical/'));
    assert.equal(archived().length, 0, 'No historical KoSIT downloads for a current invoice');
    await load();
    const fixtures = {
        cii: await readFile(new URL('tests/fixtures/invoice-xrechnung.xml', root), 'utf8'),
        'ubl-invoice': await readFile(new URL('tests/fixtures/invoice-xrechnung-ubl.xml', root), 'utf8'),
        'ubl-creditnote': credit.toString('utf8')
    };
    // A successful FeRD comparison cannot replace an unavailable European
    // assessment. Retry each syntax without a page reload or fallback rules.
    for (const [kind, input] of [['cii', fixture], ['ubl', fixtures['ubl-invoice'].replace(UBL_PROFILE, PROFILE_ID)]]) {
        const stage = 'rules/en16931-eu/' + kind + '.sef.gz';
        missing = stage;
        const unavailable = await uploadInvoiceXml(page, input);
        assert.equal(unavailable.summary.status, 'unknown');
        const eu = report => kind === 'cii' ? report.xmlValidation.en16931 : report.xmlValidation;
        assert.equal(eu(unavailable).status, 'not-checked');
        if (kind === 'cii') assert.equal(unavailable.xmlValidation.status, 'valid');
        missing = undefined;
        const restored = await uploadInvoiceXml(page, input);
        assert.equal(eu(restored).status, 'valid');
        assert.equal(restored.summary.status, 'pass');
        assert.equal(requests.filter(path => path === stage).length, 2);
    }
    // The following tests isolate the current EN rules, including inputs
    // rejected by both FeRD editions. Check automatic comparison separately.
    await page.click('#historical-xml');
    await compareEn16931(page, fixtures);
    assert.deepEqual(errors, []);
    assert.equal(plans().size, 0);
    assert.ok(!requests.some(path => path.endsWith('/xrechnung.sef.json')), 'No national stage for EN documents');
    await load();
    const xr = await createValidator();
    try {
        for (const pack of XR_PACKS) {
            const original = fixtures[pack.syntax].replace(UBL_PROFILE, pack.archive.profileId);
            const broken = original.replace(/<(ram|cbc):BuyerReference>[^<]+<\/\1:BuyerReference>/, '');
            await compareXr(page, xr, original, 'valid', true);
            await compareXr(page, xr, broken, 'invalid', true);
        }
        await compareExtension(page, xr, fixtures);
        await compareCvd(page, xr, fixtures);
        assert.deepEqual(new Set(archived()), new Set(XR_ASSET_PATHS.map(n => 'rules/' + n)));
        assert.equal(plans().size, 0);
        const first = XR_PACKS[0];
        const xml = fixtures.cii.replace(UBL_PROFILE, first.archive.profileId);
        missing = 'rules/' + first.assetKey + '/' + first.stages[1].sef;
        const partial = await uploadXRechnung(page, xml);
        assert.equal(partial.xmlValidation.status, 'not-checked');
        assert.equal(partial.summary.status, 'unknown');
        missing = undefined;
        const restored = await uploadXRechnung(page, xml);
        assert.equal(restored.xmlValidation.status, 'valid');
        assert.deepEqual(restored.germanVat, partial.germanVat);
        assert.deepEqual(errors, []);
        console.log('PASS historical XRechnung, 18 scenarios with positive and negative controls, missing stage and retry.');
    } finally { xr.dispose(); }
    const required = selected => new Set(selected.flatMap(key => [planAsset(key, 'EN16931'), cenAsset(key)].filter(Boolean)).map(name => 'rules/' + name));
    await load();
    // An unavailable current FeRD stage must not cause a fallback to any
    // older rule set, even when both EN 16931 and the other edition fail.
    missing = 'rules/en16931-260/manifest.json';
    const incomplete = await uploadInvoiceXml(page, xml);
    assert.equal(incomplete.xmlValidation.versions['2.6.0'].status, 'not-checked');
    assert.equal(incomplete.xmlValidation.versions['2.5.2'].status, 'invalid');
    assert.equal(incomplete.xmlValidation.en16931.status, 'invalid');
    missing = undefined;
    const valid = await uploadInvoiceXml(page, fixture);
    assert.equal(valid.assessment.history.mode, 'auto');
    assert.equal(valid.assessment.status, 'pass');
    const differing = await uploadInvoiceXml(page, fixture.replace('unitCode="C62"', 'unitCode=""'));
    assert.equal(differing.xmlValidation.status, 'different');
    assert.equal(plans().size, 0, 'Automatic comparison requires conclusive current failures');
    const independentXml = fixture.replace('</ram:SpecifiedLineTradeSettlement>',
        '<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>TEST</ram:IssuerAssignedID></ram:AdditionalReferencedDocument>$&');
    await page.evaluate(content => {
        const input = document.querySelector('#file-input');
        const transfer = new DataTransfer();
        transfer.items.add(new File([content], 'line-reference.xml', { type: 'application/xml' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, independentXml);
    const independent = await report();
    assert.equal(independent.xmlValidation.status, 'invalid');
    assert.equal(independent.xmlValidation.en16931.status, 'valid');
    assert.equal(independent.assessment.status, 'pass');
    assert.deepEqual(plans(), required(releases));
    await invoice();
    const auto = await report();
    assert.deepEqual(comparable(auto.assessment), comparable(automatic.assessment));
    assert.deepEqual(auto.summary, automatic.summary);
    assert.deepEqual(comparable(auto.historicalXml), comparable(expected));
    assert.deepEqual(plans(), required(releases));
    await page.click('#b2g-context');
    const publicSector = await report();
    assert.equal(publicSector.checks.find(c => c.id === 'reference').status, 'fail');
    assert.equal(publicSector.assessment.status, 'fail');
    assert.deepEqual(publicSector.xmlAssessment, auto.xmlAssessment);
    assert.deepEqual(publicSector.germanVat, auto.germanVat);
    console.log('PASS automatic comparison on joint failure, Node parity, EN and B2G isolation.');

    await load();
    assert.equal(await page.$eval('#historical-releases', el => el.textContent), new Intl.ListFormat('de').format(releases));
    await page.select('#historical-release', '2.1');
    await page.click('#historical-xml');
    await invoice();
    const disabled = await report();
    assert.equal(disabled.historicalXml, undefined);
    assert.equal(disabled.assessment.history.mode, 'off');
    assert.equal(disabled.summary.status, 'fail');
    assert.equal(plans().size, 0);
    await page.click('#historical-xml');
    const selected = await report();
    assert.equal(selected.assessment.history.mode, 'manual');
    assert.deepEqual(comparable(selected.historicalXml), comparable({ '2.1': expected['2.1'] }));
    assert.deepEqual(plans(), required(['2.1']));
    await page.select('#historical-release', '');
    const all = await report();
    assert.deepEqual(comparable(all.historicalXml), comparable(expected));
    assert.deepEqual(all.xmlAssessment.historicalPasses, ['2.0.1', '2.1', '2.1.1', '2.2', '2.3']);
    assert.deepEqual(plans(), required(releases));
    console.log('PASS static HTTPS subpath, opt-out and manual selection, browser/Node parity for ' + releases.length + ' releases.');

    await load();
    await compareCenCases(page);
    assert.deepEqual(errors, []);
    assert.deepEqual(plans(), required(releases));

    // A catalogue can be newer than the files on a static host. Fail only
    // the affected edition and retry the missing CEN stage on the next run.
    missing = 'rules/' + cenAsset('2.2');
    await load();
    await invoice();
    const partial = await report();
    assert.equal(partial.historicalXml['2.2'].status, 'not-checked');
    assert.deepEqual(partial.xmlAssessment.historicalPasses, ['2.0.1', '2.1', '2.1.1', '2.3']);
    for (const release of releases.filter(key => key !== '2.2')) {
        assert.deepEqual(comparable(partial.historicalXml[release]), comparable(expected[release]));
    }
    missing = undefined;
    await page.select('#historical-release', '2.2');
    assert.deepEqual(comparable((await report()).historicalXml), comparable({ '2.2': expected['2.2'] }));
    assert.equal(requests.filter(name => name === 'rules/' + cenAsset('2.2')).length, 2);
    console.log('PASS stale catalogue, isolated missing CEN stage and successful retry without reloading.');

    hosted = false;
    await load();
    assert.equal(await page.$eval('#historical-xml', el => el.disabled), true);
    await page.click('#historical-setup > summary');
    const files = await page.$('#historical-files');
    await files.evaluate(input => input.addEventListener('change', () => {
        window.selectedFiles = [...input.files];
    }, { capture: true, once: true }));
    await files.uploadFile(...historicalAssets('2.1').map(name => fileURLToPath(new URL('rules/' + name, root))));
    await page.waitForSelector('#historical-xml:enabled', { visible: true });
    assert.equal(await page.$eval('#historical-xml', input => input.checked), true);
    assert.equal(await page.$eval('#historical-release', input => input.value), 'auto');
    await invoice();
    assert.deepEqual(comparable((await report()).historicalXml), comparable({ '2.1': expected['2.1'] }));
    const currentRequests = () => requests.filter(name => name.startsWith('rules/') && !name.startsWith('rules/historical/'));
    const loadedCurrent = currentRequests();
    assert.ok(loadedCurrent.length > 0);
    // A changed but syntactically valid package must not reuse a trusted
    // earlier result, nor silently download a replacement from the host.
    await files.evaluate(async input => {
        const transfer = new DataTransfer();
        for (const file of window.selectedFiles) {
            if (file.name !== 'EN16931-2.1.json') transfer.items.add(file);
            else {
                const plan = JSON.parse(await file.text());
                plan.patterns = [];
                transfer.items.add(new File([JSON.stringify(plan)], file.name, { type: 'application/json' }));
            }
        }
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const corrupt = await report();
    assert.equal(corrupt.historicalXml['2.1'].status, 'not-checked');
    assert.deepEqual(corrupt.xmlAssessment.historicalPasses, []);
    assert.equal(corrupt.xmlValidation.status, 'invalid');
    await page.click('#historical-clear');
    assert.equal((await report()).historicalXml, undefined);
    assert.deepEqual(await page.$eval('#historical-xml', el => [el.checked, el.disabled]), [false, true]);
    assert.equal(plans().size, 0, 'Manual imports must not fetch historical rules');
    assert.deepEqual(currentRequests(), loadedCurrent, 'Historical source changes must preserve the current rules cache');
    assert.deepEqual(errors, []);
    console.log('PASS missing catalog, manual import, hash mismatch after source change, reset, no API requests or uploads.');
} finally { await browser.close(); }
