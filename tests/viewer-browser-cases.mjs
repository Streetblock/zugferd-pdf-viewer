import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { makeHybridPdf } from './pdf-fixtures.mjs';
import { cenAmountCases } from './cen-amount-cases.mjs';
import { groupedInvoice, historicalVectors, withZeroTotals } from './historical-vectors.mjs';
import { cenAsset, historicalArchives } from '../src/xml-validator/historical-profiles.mjs';

async function readViewerDownload(page, selector) {
    // A missed click must never reuse the previous report or XML.
    await page.evaluate(() => { delete window.testDownload; });
    await page.click(selector);
    return page.evaluate(async () => {
        if (!window.testDownload) throw new Error('Expected an in-memory viewer download');
        return (await window.testDownload).text();
    });
}

export async function readViewerReport(page) {
    const report = JSON.parse(await readViewerDownload(page, '#download-report'));
    const visible = await page.evaluate(() => {
        const summary = document.getElementById('validation-summary');
        const review = document.getElementById('visual-review');
        return {
            summary: { status: summary.dataset.status, label: summary.textContent },
            technical: [...document.querySelectorAll('#validation-technical span')].map(badge =>
                [badge.dataset.release, badge.dataset.status, badge.textContent, badge.checkVisibility()]),
            review: [review.dataset.status ?? null, review.checkVisibility()],
            hybrid: [...document.querySelectorAll('#validation-hybrid span')].map(badge => badge.dataset.status),
            details: document.getElementById('validation-checks').textContent,
        };
    });
    assert.deepEqual(report.summary, visible.summary, 'The downloaded verdict must match the displayed summary');
    if (report.profileId) assert.ok(visible.details.includes(report.profileId), 'The details must display the original BT-24');
    assert.deepEqual(Object.values(report.pdfValidation?.hybrid.versions || {}).map(v => v.status), visible.hybrid,
        'The downloaded hybrid verdicts must match the displayed badges');
    const { technical, visualReview } = report.assessment;
    assert.deepEqual(Object.keys(technical || {}), report.isPdf ? ['2.5.2', '2.6.0'] : []);
    const compatible = report.pdfValidation?.hybrid.compatibilityMode;
    const labels = { pass: 'Bestanden', fail: 'Fehler', warning: 'Warnung', unknown: 'Offen' };
    assert.deepEqual(visible.technical, Object.values(technical || {}).map(({ release, status, strictStatus }) => [
        release, status, `Technisches Gesamturteil ${release} · ` + (compatible
            ? `Kompatibilitätsmodus ${labels[status]} · Streng ${labels[strictStatus]}` : labels[status]), true,
    ]), 'Each technical verdict must show the selected mode and preserve the strict result');
    assert.equal(visualReview?.status, report.isPdf ? 'manual' : undefined);
    assert.deepEqual(visible.review, [visualReview?.status ?? null, !!report.isPdf],
        'The manual review remains visible separately from the technical verdicts on PDFs only');
    return report;
}

// No reliance on Tailwind or even the local CSS to hide a stale invoice.
export async function assertCleared(page, state) {
    const actual = await page.evaluate(() => {
        const get = id => document.getElementById(id);
        const visible = id => get(id).checkVisibility();
        const fields = document.querySelectorAll(
            '[id^="val-"], #validation-summary, #validation-technical, #validation-releases, #validation-hybrid, #validation-hash, #validation-counts, #validation-checks, #validation-issues, '
            + '#validation-layers, #german-vat-summary, #german-vat-scope, #german-vat-checks, '
            + '#plausibility-summary, #plausibility-scope, #plausibility-checks');
        return {
            invoice: visible('invoice-view'), loading: visible('loader'), drop: visible('drop-zone'),
            error: visible('error-box') && !!get('error-text').textContent,
            status: get('status-badge').dataset.status ?? null, summary: get('validation-summary').dataset.status ?? null,
            filled: [...fields].filter(el => el.textContent).map(el => el.id),
            disabled: get('download-report').disabled && get('download-xml').disabled,
            pdfRemoved: get('open-pdf').hidden && !get('open-pdf').hasAttribute('href'),
            reviewCleared: get('visual-review').hidden && !get('visual-review').hasAttribute('data-status'),
            details: get('validation-details').open, vatDetails: get('german-vat').open,
            vatStatus: get('german-vat-summary').dataset.status ?? null,
            plausibilityDetails: get('plausibility').open,
            plausibilityStatus: get('plausibility-summary').dataset.status ?? null,
        };
    });
    assert.deepEqual(actual, {
        invoice: false, loading: state === 'loading', drop: state !== 'loading',
        error: state === 'error', status: { error: 'fail', loading: 'unknown' }[state] ?? null, summary: null,
        filled: [], disabled: true, pdfRemoved: true, reviewCleared: true, details: false, vatDetails: false, vatStatus: null,
        plausibilityDetails: false, plausibilityStatus: null,
    }, state);
}

function uploadXml(page, data, name) {
    return page.evaluate(([data, name]) => {
        const input = document.getElementById('file-input');
        const transfer = new DataTransfer();
        transfer.items.add(new File([data], name, { type: 'application/xml' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, [data, name]);
}

export async function testSelectionChanges(page, xml) {
    const upload = (data, name) => uploadXml(page, data, name);
    const waitForPass = () => page.waitForFunction(() =>
        document.getElementById('validation-summary').dataset.status === 'pass'
        && !document.getElementById('download-report').disabled);
    const cancel = () => page.$eval('#file-input', el => el.dispatchEvent(new Event('cancel')));
    await assertCleared(page, 'initial');

    // A fake encoding declaration in a comment must not change the displayed ID.
    const prolog = xml.replace(/^<\?xml.*?\?>/, '<?xml version="1.0"?>\n<!-- <?xml version="1.0" encoding="ISO-8859-1"?> -->')
        .replace('TEST-2026-001', 'RE-Müller');
    await upload(prolog, 'comment.xml');
    await waitForPass();
    assert.equal(await page.$eval('#val-inv-number', el => el.innerText), 'RE-Müller');
    const report = await readViewerReport(page);
    assert.equal(report.xmlValidation.sourceSha256, createHash('sha256').update(prolog).digest('hex'));
    assert.equal(await readViewerDownload(page, '#download-xml'), prolog);

    await page.evaluate(() => {
        document.querySelector('#validation-details').open = true;
        document.querySelector('#german-vat').open = true;
        document.querySelector('#plausibility').open = true;
        for (const sheet of document.styleSheets) sheet.disabled = true;
    });
    await upload('<bad', 'broken.xml');
    await page.waitForFunction(() => !!document.getElementById('error-text').textContent);
    await assertCleared(page, 'error');
    await page.evaluate(() => { for (const sheet of document.styleSheets) sheet.disabled = false; });

    // Hold a real File read across a second selection. Late errors must not overwrite it.
    await page.evaluate(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = function () {
            File.prototype.arrayBuffer = read;
            return new Promise((resolve, reject) => {
                window.rejectOldRead = () => reject(new Error('Late read failure'));
            });
        };
    });
    await upload(xml, 'slow.xml');
    await assertCleared(page, 'loading');
    // Even if preliminary decoding disagrees, the final view must use the
    // validator's XML, not an earlier preview of the same bytes.
    await page.evaluate(() => {
        const validation = window.InvoiceValidation;
        const decode = validation.decode;
        validation.decode = bytes => {
            validation.decode = decode;
            return decode(bytes).replace('TEST-2026-001', 'WRONG-PREVIEW');
        };
    });
    await upload(xml, 'current.xml');
    await waitForPass();
    await page.evaluate(() => window.rejectOldRead());
    assert.equal(await page.$eval('#val-filename', el => el.innerText), 'current.xml');
    assert.equal(await page.$eval('#val-inv-number', el => el.innerText), 'TEST-2026-001');
    assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), 'pass');
    assert.equal(await page.$eval('#error-box', el => el.checkVisibility()), false);
    await cancel();
    await assertCleared(page, 'cancelled');
    console.log('PASS XML display, original download, failed file without CSS, stale read and cancellation.');
}

export async function testReleaseComparison(page, xml, xrechnung) {
    const checkLayers = async report => {
        await page.$eval('#validation-details', el => { el.open = true; });
        const rows = await page.$$eval('#validation-layers > div', items => items.map(row => [
            row.dataset.layerId, row.dataset.status, row.firstElementChild.textContent,
            row.children[1].textContent, row.children[2]?.textContent || '', row.checkVisibility()
        ]));
        const verdicts = { info: 'Keine Abweichung', pass: 'Bestanden', fail: 'Fehler', warning: 'Warnung', unknown: 'Offen',
            manual: 'Manuell prüfen', 'not-applicable': 'Nicht anwendbar' };
        assert.deepEqual(rows, report.assessment.layers.map(layer =>
            [layer.id, layer.status, layer.label, layer.status === 'warning' && ['plausibility', 'german-vat'].includes(layer.id)
                ? 'Hinweis' : verdicts[layer.status], layer.detail || '', true]));
        return Object.fromEntries(rows.map(([id, status]) => [id, status]));
    };
    const show = async (data, name, overall, expected) => {
        await uploadXml(page, data, name);
        await page.waitForFunction(name => document.querySelector('#val-filename').textContent === name
            && !document.querySelector('#download-report').disabled, {}, name);
        const badges = await page.$$eval('#validation-releases span', items =>
            items.map(el => [el.textContent, el.dataset.status, el.checkVisibility()]));
        assert.deepEqual(badges.map(([, status]) => status), expected);
        assert.ok(badges.every(([, , visible]) => visible), 'Release verdicts visible with details collapsed');
        assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), overall);
        const report = await readViewerReport(page);
        if (expected.length) {
            assert.match(badges[0][0], /2\.5\.2/);
            assert.match(badges[1][0], /2\.6\.0/);
            for (const version of ['2.5.2', '2.6.0']) {
                assert.equal(report.xmlValidation.versions[version].sourceSha256, createHash('sha256').update(data).digest('hex'));
            }
        } else assert.equal(report.xmlValidation.versions, undefined);
        return report;
    };
    const strict = await show(xml.replace('unitCode="C62"', 'unitCode=""'), 'empty-unit.xml', 'fail', ['pass', 'fail']);
    assert.equal(strict.xmlValidation.status, 'different');
    assert.ok(strict.xmlValidation.en16931.issues.some(i => i.rule === 'BR-CL-23' && i.severity === 'error'));
    assert.match(await page.$eval('#validation-issues', el => el.textContent), /2\.6\.0 .*XSD/);
    const delivery = await show(xml.replace(/<ram:ApplicableHeaderTradeDelivery>.*?<\/ram:ApplicableHeaderTradeDelivery>/s, ''),
        'no-delivery.xml', 'fail', ['fail', 'pass']);
    assert.equal(delivery.xmlValidation.en16931.xsd.status, 'invalid');
    await show(xml.replace(/<ram:SpecifiedTradePaymentTerms>.*?<\/ram:SpecifiedTradePaymentTerms>/s, ''),
        'terms.xml', 'pass', ['pass', 'pass']);
    assert.match(await page.$eval('#validation-issues', el => el.textContent), /2\.6\.0 .*BR-CO-25/);
    // The D16B reference is allowed by EN 16931 but rejected by both FeRD
    // versions. The same bytes must receive different *primary* verdicts.
    const line = xml.replace('</ram:SpecifiedLineTradeSettlement>',
        '<ram:AdditionalReferencedDocument><ram:IssuerAssignedID>TEST</ram:IssuerAssignedID></ram:AdditionalReferencedDocument>$&');
    const standalone = await show(line, 'line-reference.xml', 'pass', ['fail', 'fail']);
    assert.equal(standalone.xmlValidation.en16931.status, 'valid');
    assert.equal(standalone.xmlValidation.status, 'invalid');
    assert.equal(standalone.xmlAssessment.status, 'fail');
    assert.equal(standalone.en16931Assessment.primary, true);
    assert.equal(standalone.checks.find(c => c.id === 'ferd-comparison').status, 'info');
    const layers = await checkLayers(standalone);
    assert.equal(layers.syntax, 'pass');
    assert.equal(layers.en16931, 'pass');
    assert.equal(layers['zugferd-2.5.2'], 'fail');
    assert.equal(layers['zugferd-2.6.0'], 'fail');
    assert.ok(layers['german-vat']);
    assert.equal(layers.plausibility, 'info');
    const pdf = makeHybridPdf(line);
    await uploadPdf(page, pdf, 'line-reference.pdf');
    await page.waitForFunction(digest => document.querySelector('#validation-hash').textContent.includes(digest)
        && !document.querySelector('#download-report').disabled, {}, createHash('sha256').update(pdf).digest('hex'));
    const embedded = await readViewerReport(page);
    assert.equal(embedded.xmlSha256, standalone.xmlSha256);
    assert.deepEqual(embedded.xmlAssessment, standalone.xmlAssessment);
    assert.deepEqual(embedded.plausibility, standalone.plausibility);
    assert.equal(embedded.plausibility.sourceSha256, embedded.xmlSha256);
    assert.notEqual(embedded.plausibility.sourceSha256, embedded.sourceSha256);
    assert.equal(embedded.en16931Assessment.primary, false);
    assert.equal(embedded.en16931Assessment.status, 'pass');
    assert.equal(embedded.checks.find(c => c.id === 'en16931').status, 'info');
    assert.equal(embedded.checks.find(c => c.id === 'xml').status, 'fail');
    assert.equal(embedded.summary.status, 'fail');
    const pdfLayers = await checkLayers(embedded);
    assert.ok(pdfLayers.pdfa);
    assert.equal(pdfLayers['technical-2.5.2'], 'fail');
    assert.equal(pdfLayers['technical-2.6.0'], 'fail');
    assert.equal(pdfLayers['visual-review'], 'manual');
    assert.match(await page.$eval('#visual-review', el => el.innerText), /Manuelle Sichtprüfung[\s\S]*Original-PDF[\s\S]*XML/);
    const xr = await show(xrechnung, 'xrechnung.xml', 'pass', []);
    assert.equal((await checkLayers(xr)).xrechnung, 'pass');
    console.log('PASS release-specific XML verdicts, attribution, warnings and KoSIT isolation.');

    // BR-S-09 permits this difference. The advisory panel must show it even
    // with the technical checks collapsed, without changing their verdict.
    const amounts = cenAmountCases(xml);
    const probe = id => show(amounts.find(c => c.id === id).xml, id + '.xml', 'pass', ['pass', 'pass']);
    const tolerance = await probe('vat-inside-tolerance');
    const { plausibility } = tolerance;
    assert.equal(plausibility.sourceSha256, tolerance.xmlSha256);
    assert.equal(plausibility.status, 'review');
    assert.equal(plausibility.findings.length, 1);
    const [finding] = plausibility.findings;
    assert.equal(await page.$eval('#plausibility-summary', el => el.checkVisibility() && el.dataset.status), 'review');
    assert.match(await page.$eval('#plausibility-summary', el => el.textContent), /1 Hinweis/);
    await page.click('#plausibility > summary');
    assert.equal(await page.$eval('#validation-details', el => el.open), false);
    assert.equal(await page.$eval('#plausibility-scope', el => el.textContent), plausibility.scopeDetail);
    const row = await page.$eval('#plausibility-checks > [data-check-id]', el => ({
        id: el.dataset.checkId, visible: el.checkVisibility(), text: el.textContent,
        values: [...el.querySelectorAll('dd')].map(dd => dd.textContent),
    }));
    assert.equal(row.id, finding.id);
    assert.ok(row.visible);
    for (const text of [finding.title, finding.location, finding.detail]) assert.ok(row.text.includes(text), text);
    assert.deepEqual(row.values, ['20,09 EUR', '19,10 EUR', '+0,99 EUR']);
    assert.equal((await checkLayers(tolerance)).plausibility, 'warning');
    const rounded = await probe('vat-half-cent');
    assert.equal(rounded.plausibility.status, 'consistent');
    assert.equal(await page.$eval('#plausibility', el => el.open), false);
    assert.equal(await page.$eval('#plausibility-summary', el => el.dataset.status), 'consistent');
    assert.equal(await page.$eval('#plausibility-checks', el => el.textContent), '');
    console.log('PASS exact XML amounts, independent advisory findings, PDF binding and reset.');
}

export async function testHybridApplication(page, pdf, hash) {
    await (await page.$('#file-input')).uploadFile(pdf);
    const read = async statuses => {
        await page.waitForFunction(([hash, expected]) => {
            const shown = [...document.querySelectorAll('#validation-hybrid span')].map(e => e.dataset.status);
            return shown.join() === expected.join() && document.querySelector('#validation-hash').textContent.includes(hash)
                && !document.querySelector('#download-report').disabled;
        }, {}, [hash, statuses]);
        const report = await readViewerReport(page);
        const { hybrid } = report.pdfValidation;
        assert.equal(hybrid.domesticDE, false);
        assert.equal(hybrid.sellerCountry, 'AT');
        assert.equal(hybrid.buyerCountry, 'DE');
        assert.equal(report.pdfValidation.xmlSha256, report.xmlSha256);
        return hybrid;
    };
    const national = hybrid => Object.values(hybrid.versions).map(v =>
        v.rules.filter(r => r.stage === 'national' && r.status !== 'not-applicable').map(r => [r.id, r.status]));
    const relationship = hybrid => Object.values(hybrid.versions).map(v =>
        v.rules.find(r => r.id === 'BR-HYBRID-11').status);
    const inferred = await read(['unknown', 'unknown']);
    assert.equal(inferred.application, null);
    assert.deepEqual(relationship(inferred), ['unknown', 'unknown']);
    assert.deepEqual(national(inferred), [[], []]);
    await page.click('#german-application');
    const explicit = await read(['unknown', 'fail']);
    assert.deepEqual(relationship(explicit), ['warning', 'fail']);
    assert.equal(explicit.application, 'DE');
    assert.equal(explicit.applicationSource, 'user');
    assert.deepEqual(national(explicit), [[], [['BR-HYBRID-DE-01', 'pass'], ['BR-HYBRID-DE-02', 'pass']]]);
    assert.ok(explicit.versions['2.6.0'].rules.every(rule => !rule.exception));
    await page.click('#german-application');
    const reset = await read(['unknown', 'unknown']);
    assert.equal(reset.application, null);
    assert.deepEqual(relationship(reset), ['unknown', 'unknown']);
    assert.deepEqual(national(reset), [[], []]);
    assert.doesNotMatch(await page.$eval('#validation-checks', el => el.textContent), /Nationale Profilregeln/);
    console.log('PASS cross-border relationship, explicit German application and reset.');
}

function uploadPdf(page, bytes, name) {
    return page.evaluate(([data, name]) => {
        const input = document.getElementById('file-input'), transfer = new DataTransfer();
        const body = Uint8Array.from(atob(data), c => c.charCodeAt(0));
        transfer.items.add(new File([body], name, { type: 'application/pdf' }));
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }, [Buffer.from(bytes).toString('base64'), name]);
}

export async function testGermanVat(page, xml) {
    const { assessGermanVat } = await import('../src/xml-validator/node.mjs');
    const hash = data => createHash('sha256').update(data).digest('hex');
    const read = async (input, scope, source = input) => {
        await page.waitForFunction(digest => document.querySelector('#validation-hash').textContent.includes(digest)
            && !document.querySelector('#download-report').disabled, {}, hash(source));
        const report = await readViewerReport(page);
        const vat = report.germanVat;
        assert.equal(report.sourceSha256, hash(source));
        assert.equal(vat.sourceSha256, hash(input));
        assert.equal(vat.sourceSha256, report.xmlSha256);
        assert.equal(vat.scope, scope);
        const expected = await assessGermanVat(Buffer.from(input), { germanApplication: scope === 'selected' });
        assert.equal(vat.status, expected.status);
        assert.deepEqual(vat.checks, JSON.parse(JSON.stringify(expected.checks)));
        const shown = await page.evaluate(() => ({
            visible: document.querySelector('#german-vat-summary').checkVisibility(),
            status: document.querySelector('#german-vat-summary').dataset.status,
            scope: document.querySelector('#german-vat-scope').textContent,
            rows: [...document.querySelectorAll('#german-vat-checks > [data-check-id]')].map(row =>
                ({ id: row.dataset.checkId, status: row.dataset.status, text: row.textContent })),
        }));
        assert.ok(shown.visible, 'VAT assessment remains visible with technical details collapsed');
        assert.equal(shown.status, vat.status);
        assert.ok(shown.scope.includes(vat.scopeDetail));
        assert.equal(shown.rows.length, vat.checks.length);
        for (const check of vat.checks) {
            const row = shown.rows.find(row => row.id === check.id);
            assert.equal(row?.status, check.status, check.id);
            for (const text of [check.title, check.fields, check.legalBasis, check.detail]) {
                if (text) assert.ok(row.text.includes(text), check.id + ' / ' + text);
            }
        }
        return report;
    };
    await uploadXml(page, xml, 'vat.xml');
    const original = await read(xml, 'domestic');
    assert.equal(original.germanVat.status, 'review');
    assert.equal(original.summary.status, 'pass');
    // A public-sector routing requirement can fail independently of VAT.
    await page.click('#b2g-context');
    const b2g = await read(xml, 'domestic');
    assert.equal(b2g.summary.status, 'fail');
    assert.equal(b2g.checks.find(c => c.id === 'reference').status, 'fail');
    assert.deepEqual(b2g.germanVat.checks, original.germanVat.checks);
    await page.click('#b2g-context');
    assert.equal((await read(xml, 'domestic')).summary.status, 'pass');

    // Keep BG-13 for the older XSD but omit the optional event. Gross is
    // EUR 1190, above the possible small-invoice threshold.
    const missing = xml.replaceAll('>100.00<', '>1000.00<').replaceAll('>19.00<', '>190.00<')
        .replaceAll('>119.00<', '>1190.00<')
        .replace(/<ram:ActualDeliverySupplyChainEvent>.*?<\/ram:ActualDeliverySupplyChainEvent>/s, '');
    await uploadXml(page, missing, 'missing-supply-date.xml');
    const standalone = await read(missing, 'domestic');
    assert.equal(standalone.xmlValidation.status, 'valid');
    assert.equal(standalone.summary.status, 'pass');
    assert.equal(standalone.germanVat.status, 'missing');
    assert.equal(standalone.germanVat.checks.find(c => c.id === 'supply-date').status, 'missing');
    await page.click('#german-vat > summary');
    assert.ok(await page.$eval('#german-vat-checks > [data-check-id="supply-date"]', row => row.checkVisibility()));
    assert.equal(await page.$eval('#validation-details', el => el.open), false);
    const pdf = makeHybridPdf(missing);
    await uploadPdf(page, pdf, 'missing-supply-date.pdf');
    const embedded = await read(missing, 'domestic', pdf);
    assert.equal(await page.$eval('#german-vat', el => el.open), false);
    assert.deepEqual(embedded.germanVat.checks, standalone.germanVat.checks);
    assert.notEqual(embedded.germanVat.sourceSha256, embedded.sourceSha256);

    // Replacing a file or changing country selection must remove stale findings.
    const foreign = xml.replace('<ram:CountryID>DE<', '<ram:CountryID>AT<');
    await uploadXml(page, foreign, 'vat-austria.xml');
    const auto = await read(foreign, 'undetermined');
    assert.equal(auto.germanVat.status, 'not-assessed');
    await page.click('#german-application');
    const selected = await read(foreign, 'selected');
    assert.ok(selected.germanVat.checks.length > 0);
    assert.deepEqual(selected.summary, auto.summary);
    await page.click('#german-application');
    assert.deepEqual((await read(foreign, 'undetermined')).germanVat.checks, auto.germanVat.checks);
    console.log('PASS German VAT assessment, XML/PDF binding, independent technical and B2G results, scope and reset.');
}

export async function testHistoricalXml(page, xml, xrechnung, releases) {
    // The test runner checks the actual network requests against this set of
    // input identifiers and the profiles supported by each installed archive.
    const testedIds = new Set();
    const selector = '#historical-xml';
    const available = releases.length > 0;
    const state = await page.$eval(selector, el => [el.checkVisibility(), el.disabled, el.checked]);
    assert.deepEqual(state, [available, !available, false], 'Historical comparison stays disabled after explicit opt-out');
    if (!available) {
        console.log('PASS historical XML option hidden without local packages.');
        return testedIds;
    }
    assert.equal(await page.$eval('#historical-releases', el => el.textContent), new Intl.ListFormat('de').format(releases));

    const en = 'urn:cen.eu:en16931:2017';
    const facturXReleases = releases.filter(release => historicalArchives[release].facturX);
    testedIds.add(en);
    const vector = historicalVectors.find(v => v.profile === 'EN16931' && v.name.startsWith('listed classification'));
    const classified = vector.edit(xml);
    assert.ok(classified.includes('<ram:ClassCode listID="TST">12345678</ram:ClassCode>'));
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    const reportFor = async data => {
        await page.waitForFunction(digest => document.querySelector('#validation-hash').textContent.includes(digest)
            && !document.querySelector('#download-report').disabled, {}, hash(data));
        const report = await readViewerReport(page);
        assert.equal(report.sourceSha256, hash(data));
        return report;
    };
    const check = async (data, enabled) => {
        const report = await reportFor(data);
        const details = await page.$eval('#validation-checks', el => el.textContent);
        assert.equal(report.xmlValidation.status, 'valid');
        assert.equal(details.includes('Historischer XML-Vergleich'), enabled);
        if (!enabled) {
            assert.equal(report.historicalXml, undefined);
            return report;
        }
        assert.equal(report.xmlSha256, hash(classified));
        assert.deepEqual(Object.keys(report.xmlValidation.versions), ['2.5.2', '2.6.0']);
        assert.deepEqual(Object.keys(report.historicalXml), releases);
        // Even when several 2.3.x packages share profile IDs and rule results,
        // the viewer must show each installed release exactly once, in report order.
        const rows = [...details.matchAll(/^ZUGFeRD ([\d.]+) · (?:bestanden|Fehler|offen|nicht unterstützt)/gm)];
        assert.deepEqual(rows.map(match => match[1]), releases);
        for (const release of releases) {
            const expected = vector.expected[release];
            const status = expected.length ? 'invalid' : 'valid';
            const part = report.historicalXml[release];
            assert.equal(part.sourceSha256, report.xmlSha256);
            assert.equal(part.sourceArchiveSha256, historicalArchives[release].hash);
            assert.match(part.codeListSha256, /^[0-9a-f]{64}$/);
            assert.equal(part.profileId, report.profileId);
            assert.equal(part.release, release);
            assert.equal(part.status, status);
            assert.equal(part.xsd.status, 'valid');
            const stages = [['ferd', status]];
            if (cenAsset(release)) stages.push(['cen', 'valid']);
            else {
                const line = details.split('\n').find(text => text.includes('ZUGFeRD ' + release + ' ·'));
                const source = historicalArchives[release].schematron ? 'FeRD-Schematron' : 'FeRD-XSLT';
                assert.ok(line?.includes(facturXReleases.includes(release)
                    ? source + ' ohne separate CEN-Stufe' : 'Originalpaket ohne zusätzliche CEN-Prüfung'));
                if (release === '2.5.1') {
                    assert.ok(details.includes('ZUGFeRD 2.5.1 (Factur-X 1.09.1) ist die Korrektur vom 11.06.2026 zu ZUGFeRD 2.5.'));
                }
            }
            assert.deepEqual(part.schematron.stages.map(s => [s.key, s.status]), stages);
            if (status === 'invalid') {
                const [issue] = part.issues;
                assert.match(issue.message, expected[0].message);
                if (release === '2.0.1') assert.equal(issue.rule, 'FeRD-P1461-1');
                assert.ok(details.includes(issue.rule));
                assert.ok(details.includes('ZUGFeRD ' + release + ' · Fehler · XSD bestanden · FeRD Fehler'));
                assert.ok(!report.issues.some(i => i.rule === issue.rule));
            } else {
                assert.ok(details.includes('ZUGFeRD ' + release + ' · bestanden · XSD bestanden · FeRD bestanden'));
                assert.equal(part.issues.length, 0);
            }
        }
        assert.deepEqual(await page.$$eval('#validation-releases span', items => items.map(el => el.dataset.status)), ['pass', 'pass']);
        return report;
    };
    await uploadXml(page, classified, 'class-code.xml');
    const current = await check(classified, false);
    assert.equal(current.assessment.history.mode, 'off');
    await page.click(selector);
    const automatic = await check(classified, false);
    assert.equal(automatic.assessment.history.mode, 'auto');
    assert.deepEqual(automatic.summary, current.summary);
    await page.select('#historical-release', releases.length === 1 ? releases[0] : '');
    const comparison = await check(classified, true);
    assert.equal(comparison.assessment.history.mode, 'manual');
    assert.deepEqual(comparison.summary, current.summary);
    assert.deepEqual(comparison.xmlReleases, current.xmlReleases);
    assert.deepEqual(comparison.germanVat, current.germanVat);
    await page.click(selector);
    assert.deepEqual((await check(classified, false)).summary, current.summary);

    // Re-enable on a PDF and require the embedded XML hash in both reports.
    const pdf = makeHybridPdf(classified);
    await uploadPdf(page, pdf, 'class-code.pdf');
    const original = await check(pdf, false);
    await page.click(selector);
    const hybrid = await check(pdf, true);
    assert.deepEqual(hybrid.summary, original.summary);
    assert.deepEqual(hybrid.germanVat, current.germanVat);
    assert.deepEqual(hybrid.pdfValidation.hybrid.versions, original.pdfValidation.hybrid.versions);
    // HRK was removed between 2.3 and 2.3.2. A partial installation may
    // contain only newer archives, in which case both rejections still stand.
    const kuna = xml.replaceAll('EUR', 'HRK');
    const passes = releases.filter(key => ['2.0.1', '2.1', '2.1.1', '2.2', '2.3'].includes(key));
    const checkKuna = async historicalPasses => {
        const report = await reportFor(kuna);
        const match = historicalPasses.length > 0;
        const status = match ? 'unknown' : 'fail';
        assert.equal(report.xmlValidation.status, 'invalid');
        assert.equal(report.xmlValidation.en16931.status, 'invalid');
        assert.equal(report.en16931Assessment.status, 'fail');
        assert.equal(report.en16931Assessment.primary, true);
        assert.deepEqual(report.xmlReleases.map(o => o.status), ['fail', 'fail']);
        assert.equal(report.xmlAssessment.currentStatus, 'fail');
        assert.deepEqual(report.xmlAssessment.historicalPasses, historicalPasses);
        assert.equal(report.xmlAssessment.reason, match ? 'historical-match' : 'current-fail');
        assert.equal(report.xmlAssessment.status, status);
        assert.equal(report.checks.find(c => c.id === 'xml').status, status);
        assert.equal(report.summary.status, status);
        const badges = await page.$$eval('#validation-releases span', items =>
            items.map(el => ({ status: el.dataset.status, text: el.textContent, visible: el.checkVisibility() })));
        assert.deepEqual(badges.map(b => b.status), match ? ['fail', 'fail', 'unknown'] : ['fail', 'fail']);
        assert.ok(badges.every(b => b.visible));
        if (match) {
            assert.equal(report.summary.label, 'XML nur nach älteren Regeln bestanden · ursprüngliche Version offen');
            assert.match(badges[2].text, /^XML bestanden nach /);
            assert.deepEqual(badges[2].text.match(/\d+(?:\.\d+)+/g), historicalPasses);
        }
        return report;
    };
    await uploadXml(page, kuna, 'currency-hrk.xml');
    const { historicalXml } = await checkKuna(passes);
    assert.deepEqual(Object.keys(historicalXml), releases);
    for (const release of releases.filter(key => ['2.3', '2.3.2', '2.3.3'].includes(key))) {
        const part = historicalXml[release];
        assert.equal(part.status, release === '2.3' ? 'valid' : 'invalid');
        assert.deepEqual(part.issues.map(issue => issue.rule), release === '2.3'
            ? [] : ['FX-SCH-A-000040', 'FX-SCH-A-000045']);
    }
    await page.click(selector);
    assert.equal((await checkKuna([])).historicalXml, undefined);
    await page.click(selector);
    const standalone = await checkKuna(passes);
    const kunaPdf = makeHybridPdf(kuna);
    await uploadPdf(page, kunaPdf, 'currency-hrk.pdf');
    const embedded = await reportFor(kunaPdf);
    assert.deepEqual(embedded.xmlAssessment, standalone.xmlAssessment);
    assert.equal(embedded.xmlSha256, hash(kuna));
    assert.equal(embedded.en16931Assessment.primary, false);
    assert.equal(embedded.en16931Assessment.status, 'fail');
    assert.deepEqual(embedded.summary, standalone.summary);

    // Both XSD gates fail before the validator can publish a normalized XML.
    // The profile detail must still acknowledge the requested comparison.
    const malformedAmount = xml.replace('<ram:ChargeAmount>100.00', '<ram:ChargeAmount>invalid');
    await uploadXml(page, malformedAmount, 'decimal.xml');
    const rejected = await reportFor(malformedAmount);
    assert.ok(Object.values(rejected.xmlValidation.versions).every(part => part.xsd.status === 'invalid'));
    assert.equal(rejected.summary.status, 'fail');
    assert.deepEqual(Object.keys(rejected.historicalXml), releases);
    assert.match(rejected.checks.find(c => c.id === 'profile').detail, /gewählten älteren Regelstände/);
    if (releases.includes('2.0.1')) {
        for (const [unit, status] of [['C62', 'valid'], ['43', 'invalid'], ['X43', 'valid']]) {
            const input = xml.replace('unitCode="C62"', 'unitCode="' + unit + '"');
            await uploadXml(page, input, 'unit-' + unit + '.xml');
            const report = await reportFor(input);
            const part = report.historicalXml['2.0.1'];
            assert.equal(part.sourceSha256, hash(input));
            assert.equal(part.status, status);
            assert.equal(part.xsd.status, 'valid');
            assert.deepEqual(part.schematron.stages.map(s => [s.key, s.status]), [['ferd', status]]);
            if (unit === '43') assert.ok(part.issues.some(issue => issue.rule === 'FeRD-P1251-1'));
        }
    }
    const totalsReleases = releases.filter(release => release === '2.2' || facturXReleases.includes(release));
    if (totalsReleases.length || releases.includes('2.0.1')) {
        // Compare the 2.2 XPath totals rule with later Factur-X packages.
        const fxId = en + '#conformant#urn:factur-x.eu:1p0:extended';
        const legacyId = en + '#conformant#urn:zugferd.de:2p0:extended';
        // Keep the arithmetic probes independent of the missing-total findings in 2.3.
        const extended = withZeroTotals(xml.replace(en, fxId));
        const mismatch = extended.replace('<ram:LineTotalAmount>100.00', '<ram:LineTotalAmount>103.00');
        assert.notEqual(extended, mismatch);
        const inputs = [[extended, fxId, 'valid']];
        if (totalsReleases.length) inputs.push([mismatch, fxId, 'invalid']);
        if (facturXReleases.length) inputs.push([extended.replace(fxId, legacyId), legacyId, 'valid']);
        for (const [input, id, status] of inputs) {
            testedIds.add(id);
            await uploadXml(page, input, 'extended-amount.xml');
            const report = await reportFor(input);
            assert.deepEqual(Object.keys(report.historicalXml), releases);
            assert.equal(report.profileId, id);
            for (const release of releases) {
                const part = report.historicalXml[release];
                assert.equal(part.sourceSha256, hash(input));
                assert.equal(part.profileId, report.profileId);
                if (!historicalArchives[release].profiles.EXTENDED.includes(id)) {
                    assert.equal(part.status, 'unsupported');
                    assert.equal(part.schematron.fired, 0);
                    assert.equal(part.xsd.status, 'not-checked');
                    continue;
                }
                if (!totalsReleases.includes(release)) continue;
                assert.equal(part.sourceArchiveSha256, historicalArchives[release].hash);
                assert.equal(part.profile, 'EXTENDED');
                assert.equal(part.xsd.status, 'valid');
                assert.deepEqual(part.schematron.stages.map(s => [s.key, s.status]), [['ferd', status]]);
                assert.equal(part.status, status);
                if (status === 'invalid' && release === '2.2') assert.ok(part.issues.some(issue => issue.rule === 'FeRD-P36-6'));
                if (status === 'invalid' && facturXReleases.includes(release)) {
                    assert.ok(part.issues.some(issue => /BR-FXEXT-CO-10.*BT-106.*BT-131/.test(issue.message)));
                }
            }
        }
        if (releases.includes('2.3')) {
            const absent = xml.replace(en, fxId);
            await uploadXml(page, absent, 'no-adjustments.xml');
            const { historicalXml, xmlValidation } = await reportFor(absent);
            assert.equal(xmlValidation.status, 'valid');
            assert.equal(historicalXml['2.3'].status, 'invalid');
            assert.deepEqual(historicalXml['2.3'].issues.map(i => i.rule), ['FX-SCH-A-000304', 'FX-SCH-A-000305']);
            const details = await page.$eval('#validation-checks', el => el.textContent);
            for (const issue of historicalXml['2.3'].issues) assert.ok(issue.note && details.includes(issue.note));
            if (releases.includes('2.3.2')) assert.equal(historicalXml['2.3.2'].status, 'valid');
        }
        const june = facturXReleases.filter(release => historicalArchives[release].schematron);
        if (june.length) {
            const grouped = groupedInvoice(extended);
            await uploadXml(page, grouped, 'grouped.xml');
            const { historicalXml, xmlValidation } = await reportFor(grouped);
            assert.equal(xmlValidation.status, 'valid');
            for (const release of june) {
                const part = historicalXml[release];
                assert.equal(part.status, release === '2.5' ? 'invalid' : 'valid');
                assert.deepEqual(part.issues.map(i => [i.rule, i.severity]), release === '2.5'
                    ? [['BR-FXEXT-S08b', 'error'], ['BR-FXEXT-S-08ini', 'warning'], ['BR-FXEXT-S-08rev', 'warning']] : []);
            }
        }
        if (facturXReleases.length) {
            // BT-131 differs by one cent, exactly the inclusive EXTENDED tolerance for one line.
            const edge = extended.replace('<ram:LineTotalAmount>100.00', '<ram:LineTotalAmount>100.01');
            await uploadXml(page, edge, 'extended-tolerance.xml');
            const { historicalXml } = await reportFor(edge);
            for (const release of facturXReleases) {
                assert.equal(historicalXml[release].status, 'valid');
                assert.equal(historicalXml[release].sourceSha256, hash(edge));
            }
            if (releases.includes('2.2')) assert.equal(historicalXml['2.2'].status, 'invalid');
        }
    }
    await uploadXml(page, xrechnung, 'historical-isolation.xml');
    const xr = await check(xrechnung, false);
    assert.equal(xr.profile, 'XRechnung 3.0 (CII)');
    assert.equal(await page.$eval(selector, el => el.checked), true);
    await page.click(selector);
    await check(xrechnung, false);
    console.log('PASS historical XML and PDF ClassCode comparison, export, reset and XRechnung isolation.');
    return testedIds;
}

export async function testHybridCompatibility(page, xml, pngPdf) {
    const selector = '#hybrid-compatibility';
    const checked = () => page.$eval(selector, el => el.checked);
    const hash = data => createHash('sha256').update(data).digest('hex');
    const profileId = 'urn:cen.eu:en16931:2017';
    const waitForReport = digest => page.waitForFunction(expected =>
        document.querySelector('#validation-hash').textContent.includes(expected)
        && !document.querySelector('#download-report').disabled, {}, digest);
    assert.equal(await checked(), false, 'Compatibility requires explicit opt-in');
    for (const [kind, id, bytes] of [
        ['PNG', 'BR-HYBRID-19', pngPdf],
        ['Data', 'BR-HYBRID-11', makeHybridPdf(xml, { relationship: 'Data' })],
    ]) {
        await uploadPdf(page, bytes, kind + '.pdf');
        const check = async enabled => {
            await waitForReport(hash(bytes));
            assert.equal(await checked(), enabled);
            const report = await readViewerReport(page);
            const { hybrid } = report.pdfValidation;
            assert.equal(report.sourceSha256, hash(bytes));
            assert.equal(report.xmlSha256, hash(xml));
            assert.equal(report.xmlValidation.status, 'valid');
            assert.equal(report.profileId, profileId);
            assert.equal(hybrid.compatibilityMode, enabled);
            assert.equal(report.summary.label.startsWith('Kompatibilitätsmodus · '), enabled);
            const modern = hybrid.versions['2.6.0'];
            const rule = modern.rules.find(r => r.id === id);
            assert.equal(modern.status, enabled ? 'unknown' : 'fail');
            assert.equal(rule.status, enabled ? 'warning' : 'fail');
            const issue = report.issues.find(i => i.release === '2.6.0' && i.rule === id);
            assert.equal(issue.severity, enabled ? 'warning' : 'error');
            const badges = await page.$$eval('#validation-hybrid span', items =>
                items.map(b => ({ text: b.textContent, visible: b.checkVisibility() })));
            assert.equal(badges.length, 2);
            assert.ok(badges.every(b => b.visible && b.text.includes('Kompatibilitätsmodus') === enabled));
            const issues = await page.$eval('#validation-issues', el => el.textContent);
            if (enabled) {
                assert.equal(modern.strictStatus, 'fail');
                assert.equal(rule.strictStatus, 'fail');
                assert.equal(rule.compatibility, kind);
                assert.equal(issue.compatibility, kind);
                assert.match(badges[1].text, /2\.6\.0 .*Kompatibilitätsmodus Offen .*Streng Fehler/);
                assert.ok(issues.includes('Kompatibilitätsausnahme · ' + (kind === 'Data' ? '/Data' : 'PNG')));
            } else {
                assert.equal(rule.compatibility, undefined);
                assert.equal(issue.compatibility, undefined);
                assert.doesNotMatch(issues, /Kompatibilitätsausnahme/);
            }
        };
        await check(false);
        await page.click(selector);
        await check(true);
        await page.click(selector);
        await check(false);
    }

    // XML-only input must be unaffected both on upload and when toggling.
    await uploadXml(page, xml, 'strict.xml');
    await waitForReport(hash(xml));
    const original = await readViewerReport(page);
    await page.click(selector);
    assert.deepEqual(await readViewerReport(page), original);
    await uploadXml(page, xml, 'compatible.xml');
    await waitForReport(hash(xml));
    const again = await readViewerReport(page);
    assert.equal(again.sourceFilename, 'compatible.xml');
    assert.equal(again.pdfValidation, undefined);
    assert.equal(again.summary.status, 'pass');
    assert.deepEqual(again.summary, original.summary);
    await page.click(selector);
    assert.deepEqual(await readViewerReport(page), again);
    console.log('PASS strict and compatible PNG and /Data verdicts, export, reset and XML isolation.');
}

export async function testFrenchXRechnung(page, pdf, hash) {
    await (await page.$('#file-input')).uploadFile(pdf);
    await page.waitForFunction(hash => document.querySelector('#validation-hash').textContent.includes(hash)
        && !document.querySelector('#download-report').disabled, {}, hash);
    const report = await readViewerReport(page);
    assert.equal(report.xmlValidation.status, 'valid');
    assert.equal(report.pdfValidation.hybrid.application, 'FR');
    for (const { rules } of Object.values(report.pdfValidation.hybrid.versions)) {
        assert.equal(rules.find(r => r.id === 'BR-HYBRID-10').status, 'not-applicable');
    }
    assert.deepEqual(report.issues.filter(i => i.stage === 'national').map(i => [i.release, i.rule, i.severity]),
        [['2.5.2', 'BR-HYBRID-FR-01', 'error'], ['2.6.0', 'BR-HYBRID-FR-01', 'error']]);
    assert.deepEqual(await page.$$eval('#validation-hybrid span', nodes => nodes.map(n => n.dataset.status)), ['fail', 'fail']);
    assert.match(await page.$eval('#validation-summary', el => el.textContent), /Nationale Profilregel verletzt/);
    assert.match(await page.$eval('#validation-checks', el => el.textContent), /BR-HYBRID-FR-01 · Fehler/);
    console.log('PASS valid XRechnung XML with FR/FR profile errors in both hybrid editions.');
}

export async function testInvoiceDisplay(page, xml) {
    const show = async (source, name) => {
        await uploadXml(page, source, name);
        await page.waitForFunction(name => document.querySelector('#val-filename').textContent === name
            && !document.querySelector('#download-report').disabled, {}, name);
    };
    const text = id => page.$eval('#val-' + id, el => el.innerText);
    const payable = '<ram:DuePayableAmount>119.00</ram:DuePayableAmount>';
    const gross = '<ram:GrandTotalAmount>119.00</ram:GrandTotalAmount>';
    const paid = xml.replace(gross, '<ram:RoundingAmount>-0.01</ram:RoundingAmount>' + gross)
        .replace(payable, '<ram:TotalPrepaidAmount>118.99</ram:TotalPrepaidAmount><ram:DuePayableAmount>0</ram:DuePayableAmount>');
    await show(paid, 'paid.xml');
    assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), 'pass');
    assert.equal(await text('gross'), '119,00 EUR');
    assert.equal(await text('prepaid'), '118,99 EUR');
    assert.equal(await text('rounding'), '-0,01 EUR');
    assert.equal(await text('payable'), '0,00 EUR');
    assert.equal(await text('payment-terms'), 'Zahlbar innerhalb von 30 Tagen');

    const overpaid = xml.replace('>380<', '>382<').replace(payable,
        '<ram:TotalPrepaidAmount>1200.00</ram:TotalPrepaidAmount><ram:DuePayableAmount>-1081.00</ram:DuePayableAmount>');
    await show(overpaid, 'overpaid.xml');
    assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), 'pass');
    assert.equal(await text('invoice-type'), 'Provisionsabrechnung (382)');
    assert.equal(await text('prepaid'), '1.200,00 EUR');
    assert.equal(await text('payable'), '-1.081,00 EUR');
    assert.equal(await text('rounding'), 'Nicht angegeben');

    const extended = xml.replace('urn:cen.eu:en16931:2017', 'urn:cen.eu:en16931:2017#conformant#urn:factur-x.eu:1p0:extended');
    const terms = '<ram:SpecifiedTradePaymentTerms><ram:Description>Skonto &lt;b&gt;früh&lt;/b&gt;</ram:Description>' +
        '<ram:ApplicableTradePaymentDiscountTerms><ram:CalculationPercent>2.5</ram:CalculationPercent></ram:ApplicableTradePaymentDiscountTerms>' +
        '</ram:SpecifiedTradePaymentTerms><ram:SpecifiedTradePaymentTerms><ram:Description>Ohne Abzug</ram:Description>' +
        '<ram:DueDateDateTime><udt:DateTimeString format="102">20261011</udt:DateTimeString></ram:DueDateDateTime>' +
        '<ram:PartialPaymentAmount>50</ram:PartialPaymentAmount></ram:SpecifiedTradePaymentTerms>' +
        '<ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">20261111</udt:DateTimeString>' +
        '</ram:DueDateDateTime><ram:PartialPaymentAmount>69</ram:PartialPaymentAmount></ram:SpecifiedTradePaymentTerms>';
    await show(extended.replace(/<ram:SpecifiedTradePaymentTerms>.*?<\/ram:SpecifiedTradePaymentTerms>/, terms), 'terms.xml');
    assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), 'pass');
    assert.deepEqual(await page.$$eval('#val-payment-terms > div', rows =>
        rows.map(row => Array.from(row.children, el => el.innerText))), [
        ['Skonto <b>früh</b>', '2,5 % Skonto'], ['Fällig am 11.10.2026 · Teilbetrag 50,00 EUR', 'Ohne Abzug'],
        ['Fällig am 11.11.2026 · Teilbetrag 69,00 EUR'],
    ]);
    assert.equal(await page.$('#val-payment-terms b'), null);
    const discount = extended.replace(/<ram:SpecifiedTradePaymentTerms>.*?<\/ram:SpecifiedTradePaymentTerms>/,
        '<ram:SpecifiedTradePaymentTerms><ram:Description>2 Prozent bis 11.09.2026, danach ohne Abzug</ram:Description>' +
        '<ram:DueDateDateTime><udt:DateTimeString format="102">20260930</udt:DateTimeString></ram:DueDateDateTime>' +
        '<ram:ApplicableTradePaymentDiscountTerms><ram:BasisDateTime><udt:DateTimeString format="102">20260901</udt:DateTimeString>' +
        '</ram:BasisDateTime><ram:BasisPeriodMeasure unitCode="DAY">10</ram:BasisPeriodMeasure><ram:CalculationPercent>2.00</ram:CalculationPercent>' +
        '</ram:ApplicableTradePaymentDiscountTerms></ram:SpecifiedTradePaymentTerms><ram:SpecifiedTradePaymentTerms>' +
        '<ram:ApplicableTradePaymentPenaltyTerms><ram:CalculationPercent>1.99</ram:CalculationPercent></ram:ApplicableTradePaymentPenaltyTerms>' +
        '</ram:SpecifiedTradePaymentTerms>');
    await show(discount, 'discount.xml');
    assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), 'pass');
    assert.deepEqual(await page.$$eval('#val-payment-terms > div', rows =>
        rows.map(row => Array.from(row.children, el => el.innerText))), [
        ['Fällig am 30.09.2026', '2 Prozent bis 11.09.2026, danach ohne Abzug',
            '2,00 % Skonto · Bezugsdatum 01.09.2026 · Frist 10 Tage'],
        ['1,99 % Verzugszuschlag'],
    ]);
    await show(discount.replace('20260930', '20260230'), 'bad-date.xml');
    assert.equal(await page.$eval('#val-payment-terms strong', el => el.innerText), 'Ungültiges Fälligkeitsdatum');
    await show(xml.replace('<ram:DuePayableAmount>', '<ram:DuePayableAmount currencyID="JPY">'), 'mismatch.xml');
    assert.equal(await text('payable'), 'Ungültiger Betrag');
    await show(xml.replace(payable, '').replace(gross, '<ram:GrandTotalAmount>9007199254740993.19</ram:GrandTotalAmount>'), 'missing.xml');
    assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), 'fail');
    assert.equal(await text('gross'), '9.007.199.254.740.993,19 EUR');
    assert.equal(await text('payable'), 'Nicht angegeben');
    assert.equal(await text('prepaid'), 'Nicht angegeben');
    await show(xml.replace(payable, '<ram:DuePayableAmount>1.23x</ram:DuePayableAmount>'), 'malformed-amount.xml');
    assert.equal(await text('payable'), 'Ungültiger Betrag');
    console.log('PASS Browser invoice totals, payment terms, document types, exact and absent values.');
}
