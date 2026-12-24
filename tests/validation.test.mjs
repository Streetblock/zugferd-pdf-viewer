import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { XmlDocument } from 'libxml2-wasm';
import { extractInvoice, sha256 } from '../src/pdf-validation.mjs';
import { createValidator } from '../src/xml-validator/node.mjs';
import { assessXmlReleases } from '../src/validation.js';
import { cenAsset, historicalArchives } from '../src/xml-validator/historical-profiles.mjs';
const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.TextEncoder = TextEncoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
dom.window.eval(await readFile(new URL('../src/lib.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const profile = 'urn:cen.eu:en16931:2017';
const report = (pdf = '', status = 'valid', fired = 104) => ({ engine: 'Test', attachments: [], report:
    `<validation>${pdf}<xml><info><profile>${profile}</profile><rules><fired>${fired}</fired></rules></info><summary status="${status}"/></xml><summary status="${status}"/></validation>` });

test('Browser checks never certify a well-formed but unvalidated invoice', () => {
    assert.equal(V.summary(V.preflight(xml)).status, 'unknown');
});
test('BT-24 is always visible without inferring an exact release from a shared identifier', () => {
    for (const id of [profile, profile + '#compliant#urn:factur-x.eu:1p0:basic',
        profile + '#conformant#urn:zugferd.de:2p0:extended', 'urn:factur-x.eu:1p0:minimum',
        profile + '#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0', 'urn:unknown']) {
        const result = V.preflight(xml.replace(profile, id));
        assert.equal(result.profileId, id);
        const detail = result.checks.find(c => c.id === 'profile').detail;
        assert.ok(detail.startsWith('BT-24 · ' + id + '\n'));
        if (['BASIC', 'EN 16931', 'EXTENDED'].includes(result.profile)) {
            assert.match(detail, /2\.5\.2 und 2\.6\.0/);
            assert.match(detail, /Ältere Regelstände .* offen/);
        }
    }
});

const historicalEditions = Object.keys(historicalArchives);
const facturXEditions = historicalEditions.filter(release => historicalArchives[release].facturX);
function historicalPart(release, id = profile) {
    const keys = id === profile && historicalArchives[release] && cenAsset(release) ? ['ferd', 'cen'] : ['ferd'];
    const stages = keys.map(key => ({ key, status: 'valid', fired: 10 }));
    return { release, profileId: id, status: 'valid', sourceSha256: 'xml-hash', issues: [], xsd: { status: 'valid' },
        schematron: { status: 'valid', fired: stages.length * 10, stages } };
}
function modernResult(id = profile, status = 'valid') {
    const result = { ...V.preflight(xml.replace(profile, id), { compareHistory: true }), xmlSha256: 'xml-hash' };
    const versions = status === 'unsupported' ? undefined : Object.fromEntries(['2.5.2', '2.6.0'].map(release =>
        [release, { ...historicalPart(release, id), status }]));
    return V.applyXmlReport(result, { ...historicalPart(undefined, id), status, versions });
}

test('Historical selection accepts complete local editions only, including single-edition installs', () => {
    const installed = health => Array.from(V.installedHistoricalReleases(health));
    assert.deepEqual(Array.from(V.historicalReleases), historicalEditions);
    assert.deepEqual(installed({ historicalXml: false, historicalReleases: ['2.2'] }), []);
    assert.deepEqual(installed({ historicalXml: true, historicalReleases: '2.2' }), []);
    assert.deepEqual(installed({ historicalXml: true, historicalReleases: [] }), []);
    assert.deepEqual(installed({ historicalXml: true }), ['2.1', '2.1.1']);
    const reports = Object.fromEntries(historicalEditions.map(release => [release, historicalPart(release)]));
    const combinations = historicalEditions.flatMap((release, index) =>
        [[release], ...historicalEditions.slice(index + 1).map(next => [release, next])]);
    for (const releases of combinations) {
        const selected = installed({ historicalXml: true,
            historicalReleases: [...releases, '2.5.0', '2.5.2', '2.6.0', 'unknown', releases[0]].reverse() });
        assert.deepEqual(selected, releases);
        const result = modernResult();
        const verdict = V.summary(result);
        V.applyHistoricalXmlReports(result, reports, selected);
        assert.deepEqual(Object.keys(result.historicalXml), releases);
        const details = result.checks.find(c => c.id === 'historical-xml').detail;
        const correction = 'ZUGFeRD 2.5.1 (Factur-X 1.09.1) ist die Korrektur vom 11.06.2026 zu ZUGFeRD 2.5.';
        assert.equal(details.includes(correction), releases.includes('2.5.1'));
        for (const release of Object.keys(reports)) {
            assert.equal(details.includes('ZUGFeRD ' + release + ' ·'), releases.includes(release));
        }
        assert.deepEqual(V.summary(result), verdict);
    }
});

test('2.3 and its maintenance releases cannot substitute for one another in the comparison', () => {
    const editions = ['2.3', '2.3.2', '2.3.3'];
    const selected = V.installedHistoricalReleases({ historicalXml: true,
        historicalReleases: ['2.3.0', '2.3.1', '2.3.10', '2.3.3', '2.3', '2.3.2'] });
    assert.deepEqual(Array.from(selected), editions);
    const result = modernResult();
    const current = V.summary(result);
    for (const [index, release] of editions.entries()) {
        const reports = Object.fromEntries(editions.map(key => [key, historicalPart(key)]));
        reports[release] = reports[editions[(index + 1) % editions.length]];
        V.applyHistoricalXmlReports(result, reports, selected);
        assert.deepEqual(Object.keys(result.historicalXml), editions);
        for (const key of editions) {
            assert.equal(result.historicalXml[key].status, key === release ? 'not-checked' : 'valid');
        }
        assert.deepEqual(V.summary(result), current);
    }
});

test('A standalone historical report cannot replace the main XML assessment', () => {
    const result = modernResult(profile, 'invalid');
    const original = result.xmlValidation;
    for (const release of historicalEditions) {
        assert.throws(() => V.applyXmlReport(result, historicalPart(release)), /Historische XML-Berichte/);
        assert.equal(result.xmlValidation, original);
        assert.equal(V.summary(result).status, 'fail');
    }
});

test('EN 16931 requires a separate CEN stage only in historical releases that supplied one', () => {
    const onlyFerd = historicalPart('2.0.1');
    const withCen = historicalPart('2.1');
    const result = modernResult();
    const current = V.summary(result);
    const compare = (release, part) => {
        V.applyHistoricalXmlReports(result, { [release]: part }, [release]);
        return result.historicalXml[release].status;
    };
    assert.equal(compare('2.0.1', onlyFerd), 'valid');
    const detail = result.checks.find(c => c.id === 'historical-xml').detail;
    assert.match(detail, /ZUGFeRD 2\.0\.1 · bestanden · XSD bestanden · FeRD bestanden .*Originalpaket ohne zusätzliche CEN-Prüfung/);
    assert.doesNotMatch(detail, /CEN bestanden/);
    assert.equal(compare('2.0.1', { ...withCen, release: '2.0.1' }), 'not-checked');
    const cenOnly = { ...onlyFerd, schematron: { ...onlyFerd.schematron, stages: [withCen.schematron.stages[1]] } };
    assert.equal(compare('2.0.1', cenOnly), 'not-checked');
    for (const release of facturXEditions) {
        assert.equal(compare(release, historicalPart(release)), 'valid');
        const detail = result.checks.find(c => c.id === 'historical-xml').detail;
        assert.ok(detail.includes('ZUGFeRD ' + release + ' · bestanden · XSD bestanden · FeRD bestanden'));
        const source = historicalArchives[release].schematron ? 'FeRD-Schematron' : 'FeRD-XSLT';
        assert.ok(detail.includes(source + ' ohne separate CEN-Stufe'));
        assert.doesNotMatch(detail, /CEN bestanden/);
        assert.equal(compare(release, { ...withCen, release }), 'not-checked');
        assert.equal(compare(release, { ...cenOnly, release }), 'not-checked');
    }
    for (const release of historicalEditions.filter(cenAsset)) {
        assert.equal(compare(release, { ...onlyFerd, release }), 'not-checked');
    }
    assert.deepEqual(V.summary(result), current);
});

test('2.0.1 distinguishes the original ZUGFeRD identifiers from later Factur-X profiles', () => {
    for (const [prefix, suffix] of [[profile + '#compliant#', 'basic'], [profile + '#conformant#', 'extended'],
        ['', 'minimum'], ['', 'basicwl']]) {
        const status = prefix ? 'valid' : 'unsupported';
        const original = prefix + 'urn:zugferd.de:2p0:' + suffix;
        const valid = modernResult(original, status);
        V.applyHistoricalXmlReports(valid, { '2.0.1': historicalPart('2.0.1', original) }, ['2.0.1']);
        assert.equal(valid.historicalXml['2.0.1'].status, 'valid');
        const fx = prefix + 'urn:factur-x.eu:1p0:' + suffix;
        const result = modernResult(fx, status);
        const part = historicalPart('2.0.1', fx);
        const unsupported = { ...part, status: 'unsupported', xsd: { status: 'not-checked' },
            schematron: { status: 'not-checked', fired: 0 } };
        V.applyHistoricalXmlReports(result, { '2.0.1': unsupported }, ['2.0.1']);
        assert.equal(result.historicalXml['2.0.1'].status, 'unsupported');
        assert.match(result.checks.find(c => c.id === 'historical-xml').detail, /2\.0\.1 · nicht unterstützt · Keine Prüfung/);
        V.applyHistoricalXmlReports(result, { '2.0.1': part }, ['2.0.1']);
        assert.equal(result.historicalXml['2.0.1'].status, 'not-checked');
    }
});

test('Historical Factur-X packages accept their profile IDs without upgrading restricted profiles', () => {
    for (const release of facturXEditions) {
        for (const [label, ids] of Object.entries(historicalArchives[release].profiles)) {
            const restricted = ['MINIMUM', 'BASIC-WL'].includes(label);
            for (const id of ids) {
                const result = modernResult(id, restricted ? 'unsupported' : 'valid');
                const current = V.summary(result);
                V.applyHistoricalXmlReports(result, { [release]: historicalPart(release, id) }, [release]);
                assert.equal(result.historicalXml[release].status, 'valid');
                assert.deepEqual(V.summary(result), current);
                if (restricted) assert.equal(current.status, 'fail');
            }
        }
    }
});

test('Historical passes leave the XML verdict open and preserve both current failures', () => {
    const result = modernResult(profile, 'invalid');
    const releases = result.xmlReleases;
    const reports = Object.fromEntries(historicalEditions.map(release => [release, historicalPart(release)]));
    V.applyHistoricalXmlReports(result, reports);
    assert.equal(result.xmlReleases, releases);
    assert.equal(result.xmlValidation.status, 'invalid');
    assert.equal(result.historicalXml['2.0.1'], reports['2.0.1']);
    assert.equal(result.historicalXml['2.1'], reports['2.1']);
    assert.equal(result.issues.length, 0);
    assert.equal(V.summary(result).status, 'unknown');
    assert.match(V.summary(result).label, /ursprüngliche Version offen/);
    const expected = { status: 'unknown', currentStatus: 'fail', reason: 'historical-match', historicalPasses: historicalEditions };
    assert.deepEqual(JSON.parse(JSON.stringify(result.xmlAssessment)), expected);
    assert.deepEqual(assessXmlReleases(result.xmlValidation, reports), expected);
    const xmlCheck = result.checks.find(c => c.id === 'xml');
    assert.equal(xmlCheck.status, 'unknown');
    assert.ok(xmlCheck.detail.includes('XML bestanden nach ZUGFeRD ' + historicalEditions.join(', ')));
    for (const { release } of releases) assert.ok(xmlCheck.detail.includes('ZUGFeRD ' + release + ' · Fehler'));
    const detail = result.checks.find(c => c.id === 'historical-xml').detail;
    assert.match(detail, /ZUGFeRD 2\.1 · bestanden · XSD bestanden · FeRD bestanden .* CEN bestanden/);
    assert.match(detail, /ZUGFeRD 2\.1\.1 · bestanden/);
    assert.match(detail, /ZUGFeRD 2\.2 · bestanden/);
    for (const release of facturXEditions) assert.ok(detail.includes('ZUGFeRD ' + release + ' · bestanden'));
    assert.doesNotMatch(result.checks.find(c => c.id === 'profile').detail, /Ältere Regelstände .* offen/);
});

test('Only complete, selected and matching historical reports can reopen an XML rejection', () => {
    const result = modernResult(profile, 'invalid');
    const current = result.xmlValidation;
    const original = historicalPart('2.1');
    const reports = { '2.1': original, '2.4': historicalPart('2.4') };
    original.issues.push({ severity: 'warning', rule: 'FeRD-P1181-1' });
    const check = () => result.checks.find(c => c.id === 'xml');
    const reject = () => {
        assert.equal(check().status, 'fail');
        assert.equal(V.summary(result).status, 'fail');
        assert.match(V.summary(result).label, /2\.5\.2 und 2\.6\.0/);
        assert.equal(result.xmlAssessment.reason, 'current-fail');
        assert.deepEqual(Array.from(result.xmlAssessment.historicalPasses), []);
        assert.doesNotMatch(check().detail, /XML bestanden nach/);
    };
    for (const broken of [
        null, { status: 'unsupported' }, { status: 'not-checked' }, { sourceSha256: 'wrong' },
        { release: '2.1.1' }, { profileId: 'other' }, { xsd: { status: 'invalid' } },
        { schematron: historicalPart('2.4').schematron }, { issues: [{ severity: 'fatal' }] },
        { issues: [{ severity: 'error' }] }, { schematron: { ...original.schematron, fired: 1 } },
    ]) {
        V.applyHistoricalXmlReports(result, reports, ['2.1']);
        assert.deepEqual(Array.from(result.xmlAssessment.historicalPasses), ['2.1']);
        assert.equal(V.summary(result).status, 'unknown');
        V.applyHistoricalXmlReports(result, { ...reports, '2.1': broken && { ...original, ...broken } }, ['2.1']);
        reject();
    }
    V.applyHistoricalXmlReports(result, reports, ['2.4', '2.4', '2.3.1']);
    assert.deepEqual(Array.from(result.xmlAssessment.historicalPasses), ['2.4']);
    assert.equal(result.checks.filter(c => c.id === 'historical-xml').length, 1);
    V.applyHistoricalXmlReports(result, reports, []);
    reject();
    assert.equal(result.historicalXml, undefined);
    V.applyHistoricalXmlReports(result, reports);
    V.applyXmlReport(result, current);
    reject();
    assert.equal(result.historicalXml, undefined);
    assert.ok(!result.checks.some(c => c.id === 'historical-xml'));
});

test('Profile aliases excluded by a historical edition never create a match', () => {
    for (const [release, prefix] of [['2.0.1', 'factur-x.eu:1p0'], ['2.2', 'zugferd.de:2p0'], ['2.3', 'zugferd.de:2p0']]) {
        const id = profile + '#compliant#urn:' + prefix + ':basic';
        const result = modernResult(id, 'invalid');
        V.applyHistoricalXmlReports(result, { [release]: historicalPart(release, id) }, [release]);
        assert.equal(result.historicalXml[release].status, 'not-checked');
        assert.equal(result.xmlAssessment.status, 'fail');
    }
});

test('Historical XML cannot certify PDFs or cancel independent PDF, national and B2G errors', () => {
    const result = modernResult(profile, 'invalid');
    result.isPdf = true;
    const versions = Object.fromEntries(result.xmlReleases.map(({ release }) => [release, { release, status: 'pass', rules: [] }]));
    result.pdfValidation = { status: 'valid', pdfA: { status: 'valid' }, hybrid: { versions } };
    V.applyHistoricalXmlReports(result, { '2.1': historicalPart('2.1') }, ['2.1']);
    assert.equal(V.summary(result).status, 'unknown');
    const fails = changes => assert.equal(V.summary({ ...result, ...changes }).status, 'fail');
    for (const id of ['national', 'embedding', 'reference']) {
        fails({ checks: [...result.checks, { id, status: 'fail' }] });
    }
    fails({ pdfValidation: { ...result.pdfValidation, pdfA: { status: 'invalid' } } });
    fails({ pdfValidation: { ...result.pdfValidation, status: 'invalid' } });
    versions['2.6.0'].status = 'fail';
    assert.equal(V.summary(result).status, 'unknown');
    versions['2.5.2'].status = 'fail';
    assert.equal(V.summary(result).status, 'fail');
    assert.equal(result.xmlAssessment.status, 'unknown');
});

test('The reference engine compares against the current XML result, independently of historical matches', () => {
    const result = modernResult(profile, 'invalid');
    V.applyHistoricalXmlReports(result, { '2.1': historicalPart('2.1') }, ['2.1']);
    V.applyReferenceComparison(result, report('', 'invalid'));
    assert.equal(result.checks.find(c => c.id === 'reference-engine').status, 'info');
    assert.equal(V.summary(result).status, 'unknown');
});

test('Price allowance warnings remain visible on passing historical releases only', () => {
    const result = modernResult();
    const verdict = V.summary(result);
    const reports = { '2.1': historicalPart('2.1'), '2.1.1': historicalPart('2.1.1'), '2.2': historicalPart('2.2') };
    for (const release of ['2.1', '2.1.1']) {
        reports[release].issues.push({ rule: 'FeRD-P1181-1', severity: 'warning', message: 'Preisabschlag',
            note: 'Widerspruch zum technischen Anhang.' });
    }
    V.applyHistoricalXmlReports(result, reports);
    const detail = result.checks.find(c => c.id === 'historical-xml').detail;
    for (const release of ['2.1', '2.1.1']) {
        assert.ok(detail.includes('ZUGFeRD ' + release + ' · bestanden mit Warnung · XSD bestanden'));
        assert.equal(result.historicalXml[release].status, 'valid');
    }
    assert.ok(detail.includes('ZUGFeRD 2.2 · bestanden · XSD bestanden'));
    assert.ok(detail.includes('Warnung · FeRD-P1181-1 · Preisabschlag'));
    assert.ok(detail.includes('Widerspruch zum technischen Anhang.'));
    assert.deepEqual(V.summary(result), verdict);
    assert.equal(result.issues.length, 0);
    assert.equal(result.xmlValidation.issues.length, 0);
});

test('Historical XML failures remain separate, including XSD rejection and CEN errors', () => {
    const result = modernResult();
    const verdict = V.summary(result);
    const invalid = historicalPart('2.1');
    invalid.status = invalid.schematron.status = invalid.schematron.stages[1].status = 'invalid';
    for (let n = 0; n < 6; n++) invalid.issues.push({ rule: 'WARN-' + n, severity: 'warning', message: 'Hinweis' });
    invalid.issues.push({ rule: 'BR-CO-15', severity: 'error', message: 'Abweichende Summe' });
    const xsd = { ...historicalPart('2.1.1'), status: 'invalid', xsd: { status: 'invalid' },
        schematron: { status: 'not-checked', fired: 0 }, issues: [{ rule: 'XSD', severity: 'error', message: 'Feld fehlt' }] };
    V.applyHistoricalXmlReports(result, { '2.1': invalid, '2.1.1': xsd });
    assert.deepEqual(V.summary(result), verdict);
    assert.equal(result.issues.length, 0);
    const detail = result.checks.find(c => c.id === 'historical-xml').detail;
    assert.match(detail, /ZUGFeRD 2\.1 · Fehler .*CEN Fehler/);
    assert.match(detail, /BR-CO-15 · Abweichende Summe/);
    assert.match(detail, /2 weitere Befunde im JSON-Bericht/);
    assert.equal(result.historicalXml['2.1'].issues[0].rule, 'WARN-0');
    assert.match(detail, /ZUGFeRD 2\.1\.1 · Fehler · XSD Fehler · Schematron entfällt/);
    assert.equal(result.historicalXml['2.2'].status, 'not-checked');
    assert.match(detail, /ZUGFeRD 2\.2 · offen/);
    assert.match(detail, /XSD · Feld fehlt/);
});

test('Unbound, failed or incomplete historical reports stay open only in the affected release', () => {
    const part = historicalPart('2.1');
    const [ferd, cen] = part.schematron.stages;
    const stages = (...items) => ({ ...part, schematron: { ...part.schematron, stages: items } });
    for (const broken of [
        null, { ...part, status: 'not-checked' }, { ...part, sourceSha256: 'different' },
        { ...part, profileId: 'other' }, { ...part, release: '2.1.1' }, { ...part, issues: null },
        { ...part, xsd: undefined }, { ...part, issues: [{ severity: 'error' }] },
        stages(ferd), stages(ferd, ferd), stages(ferd, { ...cen, fired: 0 }),
        stages(ferd, { ...cen, fired: 11 }), stages(ferd, { ...cen, status: 'invalid' }),
    ]) {
        const result = modernResult();
        V.applyHistoricalXmlReports(result, { '2.1': broken, '2.1.1': historicalPart('2.1.1') });
        assert.equal(result.historicalXml['2.1'].status, 'not-checked');
        assert.equal(result.historicalXml['2.1.1'].status, 'valid');
        assert.equal(V.summary(result).status, 'pass');
        assert.match(result.checks.find(c => c.id === 'historical-xml').detail, /ZUGFeRD 2\.1 · offen/);
    }
});

test('Only supported profiles participate and historical MINIMUM or BASIC-WL never pass the German B2B check', () => {
    for (const suffix of ['minimum', 'basicwl']) {
        const id = 'urn:factur-x.eu:1p0:' + suffix;
        const result = modernResult(id, 'unsupported');
        V.applyHistoricalXmlReports(result, { '2.1': historicalPart('2.1', id), '2.1.1': historicalPart('2.1.1', id) });
        assert.equal(result.historicalXml['2.1'].status, 'valid');
        assert.equal(result.xmlValidation.status, 'unsupported');
        assert.equal(V.summary(result).status, 'fail');
        assert.match(result.checks.find(c => c.id === 'historical-xml').detail, /B2B-E-Rechnung ausgeschlossen/);
        assert.equal(V.supportsHistoricalXml({ profileId: id + '-fake' }), false);
        assert.equal(V.supportsHistoricalXml({ profileId: 'urn:zugferd.de:2p0:' + suffix }), true);
    }
    for (const id of [profile + '#compliant#urn:factur-x.eu:1p0:basic', profile + '#conformant#urn:factur-x.eu:1p0:extended']) {
        const result = modernResult(id);
        V.applyHistoricalXmlReports(result, { '2.1': historicalPart('2.1', id), '2.1.1': historicalPart('2.1.1', id) });
        assert.equal(result.historicalXml['2.1'].status, 'valid');
        assert.doesNotMatch(result.checks.find(c => c.id === 'historical-xml').detail, /CEN/);
    }
    assert.equal(V.supportsHistoricalXml({ profileId: profile }), false);
    assert.equal(V.supportsHistoricalXml(null), false);
    assert.equal(V.supportsHistoricalXml({ profileId: profile + '#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0', versions: {} }), false);
});

test('JS reports bind exact XML bytes and keep incomplete stages open', () => {
    const make = () => ({ ...V.preflight(xml), xmlSha256: 'xml-hash' });
    const valid = { sourceSha256: 'xml-hash', profileId: profile, status: 'valid', xsd: { status: 'valid' }, schematron: { status: 'valid', fired: 61 }, issues: [] };
    assert.equal(V.summary(V.applyXmlReport(make(), valid)).status, 'pass');
    assert.throws(() => V.applyXmlReport(make(), { ...valid, sourceSha256: 'other-hash' }), /Prüfsumme/);
    assert.equal(V.summary(V.applyXmlReport(make(), { ...valid, schematron: { status: 'valid', fired: 0 } })).status, 'unknown');
    const pdf = { ...V.preflight(xml, { isPdf: true }), xmlSha256: 'xml-hash' };
    assert.equal(V.summary(V.applyXmlReport(pdf, valid)).label, 'XML bestanden · PDF/A-Prüfung offen');
    const failed = V.applyXmlReport(make(), { ...valid, status: 'invalid' });
    V.applyReferenceComparison(failed, report());
    assert.equal(V.summary(failed).status, 'fail');
    assert.equal(failed.xmlValidation.status, 'invalid');
    assert.equal(failed.referenceValidation.checks.find(c => c.id === 'xml').status, 'pass');
});
test('A successful XML and green basis checks cannot replace missing or incomplete hybrid results', () => {
    const pdf = { ...V.preflight(xml, { isPdf: true }), xmlSha256: 'xml-hash' };
    V.applyXmlReport(pdf, { sourceSha256: pdf.xmlSha256, profileId: profile, status: 'valid',
        xsd: { status: 'valid' }, schematron: { status: 'valid', fired: 61 }, issues: [] });
    for (const check of pdf.checks) if (['embedding', 'metadata', 'pdf'].includes(check.id)) check.status = 'pass';
    assert.equal(V.summary(pdf).status, 'unknown');
    const versions = { '2.5.2': { status: 'pass', rules: [] }, '2.6.0': { status: 'unknown', rules: [] } };
    pdf.pdfValidation = { status: 'valid', pdfA: { status: 'valid' }, hybrid: { versions } };
    assert.equal(V.summary(pdf).status, 'unknown');
    delete versions['2.6.0'];
    assert.equal(V.summary(pdf).status, 'unknown');
    versions['2.6.0'] = { status: 'pass', rules: [] };
    pdf.pdfValidation.pdfA.status = 'partial';
    assert.equal(V.summary(pdf).status, 'unknown');
    delete pdf.pdfValidation.pdfA;
    assert.equal(V.summary(pdf).status, 'unknown');
    pdf.pdfValidation.status = 'invalid';
    assert.equal(V.summary(pdf).status, 'fail');
});
test('The viewer never certifies a partial or inconsistent XML comparison', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const report = await validator.validateXml(xml, { release: 'both' });
    const apply = data => V.applyXmlReport({ ...V.preflight(xml), xmlSha256: report.sourceSha256 }, data);
    assert.equal(V.summary(apply(report)).status, 'pass');
    for (const release of ['2.5.2', '2.6.0']) {
        const update = changes => ({ ...report, versions: { ...report.versions, [release]: { ...report.versions[release], ...changes } } });
        assert.throws(() => apply(update({ sourceSha256: 'wrong' })), /Prüfsumme/);
        assert.throws(() => apply(update({ release: 'other' })), /Versionsvergleich/);
        assert.throws(() => apply(update({ profileId: 'other' })), /Versionsvergleich/);
        const { schematron } = report.versions[release];
        for (const broken of [
            update({ issues: [{ severity: 'error' }] }),
            { ...report, issues: [{ severity: 'error' }] },
            update({ schematron: { status: 'valid', fired: 0 } }),
            update({ schematron: { ...schematron, stages: [] } }),
            update({ schematron: { ...schematron, fired: schematron.fired + 1 } }),
            update({ schematron: { ...schematron, stages: [{ ...schematron.stages[0], status: 'invalid' }] } }),
        ]) {
            assert.equal(V.summary(apply(broken)).status, 'unknown');
            assert.equal(assessXmlReleases(broken).reason, 'incomplete');
        }
        const partial = apply({ ...update({ status: 'not-checked' }), status: 'not-checked' });
        assert.equal(V.summary(partial).status, 'unknown');
        V.applyHistoricalXmlReports(partial, { '2.1': { ...historicalPart('2.1'), sourceSha256: report.sourceSha256 } }, ['2.1']);
        assert.equal(partial.xmlAssessment.reason, 'incomplete');
        assert.equal(partial.xmlAssessment.status, 'unknown');
        assert.match(V.summary(partial).label, /unvollständig/);
    }
    assert.throws(() => assessXmlReleases({ ...report, profileId: 'urn:factur-x.eu:1p0:basic' }), /XML-Profil/);
    const conflict = await validator.validateXml(xml.replace('unitCode="C62"', 'unitCode=""'), { release: 'both' });
    const result = V.applyXmlReport({ ...V.preflight(xml), xmlSha256: conflict.sourceSha256 }, conflict);
    assert.equal(V.summary(result).status, 'unknown');
    V.applyReferenceComparison(result, { report: `<validation><xml><info><profile>${profile}</profile><rules><fired>1</fired></rules></info><summary status="valid"/></xml></validation>` });
    assert.equal(V.summary(result).status, 'unknown');
    assert.equal(result.xmlValidation.status, 'different');
    V.applyHistoricalXmlReports(result, { '2.1': { ...historicalPart('2.1'), sourceSha256: conflict.sourceSha256 } }, ['2.1']);
    assert.equal(result.xmlAssessment.reason, 'current-different');
    assert.equal(V.summary(result).status, 'unknown');
});

test('BASIC is allowed; MINIMUM and BASIC-WL are excluded; unknown lookalikes stay unknown', () => {
    for (const name of ['minimum', 'basicwl', 'basic']) {
        const result = V.preflight(xml.replace(profile, `urn:factur-x.eu:1p0:${name}`));
        assert.equal(result.checks.find(c => c.id === 'profile').status, name === 'basic' ? 'info' : 'fail');
    }
    assert.equal(V.profile('fake:en16931:extended'), 'Unbekannt');
});
test('Profile-specific success, unsupported and broken engines remain distinct', () => {
    for (const name of ['basic', 'extended']) {
        const id = profile + (name === 'basic' ? '#compliant#' : '#conformant#') + 'urn:factur-x.eu:1p0:' + name;
        for (const alias of [id, id.replace('factur-x.eu:1p0', 'zugferd.de:2p0')]) {
            const make = () => ({ ...V.preflight(xml.replace(profile, alias)), xmlSha256: 'hash' });
            const report = { sourceSha256: 'hash', profileId: alias, status: 'valid', ruleset: name + ' rules',
                xsd: { status: 'valid' }, schematron: { status: 'valid', fired: 1 }, issues: [] };
            const passed = V.applyXmlReport(make(), report);
            assert.equal(V.summary(passed).label, 'XML-Prüfung bestanden · Profil ' + name.toUpperCase());
            assert.ok(passed.checks.find(c => c.id === 'xml').detail.startsWith(name.toUpperCase() + '-Profilregeln'));
            assert.equal(V.summary(V.applyXmlReport(make(), { ...report, status: 'invalid' })).status, 'fail');
            assert.equal(V.summary(V.applyXmlReport(make(), { ...report, status: 'not-checked' })).status, 'unknown');
        }
    }
    const id = profile + '#compliant#urn:xeinkauf.de:kosit:xrechnung_2.3';
    const result = V.applyXmlReport({ ...V.preflight(xml.replace(profile, id)), xmlSha256: 'hash' }, {
        sourceSha256: 'hash', profileId: id, status: 'unsupported', xsd: {}, schematron: {}, issues: []
    });
    assert.equal(V.summary(result).status, 'unknown');
    assert.equal(result.checks.find(c => c.id === 'profile').status, 'info');
    assert.match(V.summary(result).label, /XRECHNUNG: noch nicht unterstützt/);
});
test('Buyer reference is only required by optional B2G context', () => {
    assert.equal(V.preflight(xml).checks.find(c => c.id === 'reference').status, 'info');
    assert.equal(V.preflight(xml, { b2g: true }).checks.find(c => c.id === 'reference').status, 'fail');
});

test('XRechnung success requires both layers; buyer reference is checked independently of the switch', async () => {
    const xr = await readFile(new URL('fixtures/invoice-xrechnung.xml', import.meta.url), 'utf8');
    const make = () => ({ ...V.preflight(xr), xmlSha256: 'hash' });
    const report = { sourceSha256: 'hash', profileId: make().profileId, status: 'valid', xsd: { status: 'valid' },
        schematron: { status: 'valid', fired: 88, stages: [{ key: 'cen', status: 'valid', fired: 70 },
            { key: 'xrechnung', status: 'valid', fired: 18 }] }, issues: [] };
    assert.equal(V.summary(V.applyXmlReport(make(), report)).label, 'XML-Prüfung bestanden · Profil XRechnung 3.0 (CII)');
    for (const stages of [[], report.schematron.stages.slice(0, 1), [report.schematron.stages[0], report.schematron.stages[0]],
        [report.schematron.stages[0], { key: 'xrechnung', status: 'valid', fired: 0 }]]) {
        assert.equal(V.summary(V.applyXmlReport(make(), { ...report, schematron: { ...report.schematron, stages } })).status, 'unknown');
    }
    const missing = V.preflight(xr.replace(/<ram:BuyerReference>.*?<\/ram:BuyerReference>/, ''));
    assert.equal(missing.b2g, false);
    assert.match(missing.checks.find(c => c.id === 'reference').detail, /unabhängig vom B2G-Schalter/);
});
test('Malformed XML, DTD, wrong namespaces and unqualified Invoice roots are rejected', () => {
    for (const value of ['<broken>', '<!DOCTYPE x><x/>', xml.replaceAll('CrossIndustryInvoice:100', 'fake:100'), '<Invoice/>']) {
        assert.throws(() => V.preflight(value));
    }
});
test('FC tax number is not shown as VAT ID and currency comes from XML', () => {
    const data = new dom.window.InvoiceXMLParser(xml.replace('>EUR<', '>USD<')).parse();
    assert.equal(data.sellerVatId, 'Unbekannt');
    assert.equal(data.sellerTaxReference, '123/456/78901');
    assert.equal(data.currency, 'USD');
});
test('Only an explicit XML result with fired rules and matching profile can pass', () => {
    assert.equal(V.summary(V.applyReport(V.preflight(xml), report())).status, 'pass');
    assert.equal(V.summary(V.applyReport(V.preflight(xml), report('', 'invalid'))).status, 'fail');
    assert.equal(V.summary(V.applyReport(V.preflight(xml), report('', 'valid', 0))).status, 'unknown');
    assert.throws(() => V.applyReport(V.preflight(xml), { report: '<broken>' }));
});
test('PDF warning downgrade and overall valid status cannot conceal failed veraPDF', () => {
    const result = V.applyReport(V.preflight(xml, { isPdf: true }), report('<pdf>ValidationResult [flavour=3b, isCompliant=false]<summary status="valid"/></pdf>'));
    assert.equal(V.summary(result).status, 'fail');
});
test('Missing AF/MIME, non-Alternative relation and wrong XML hash cannot pass', () => {
    const pdf = '<pdf>ValidationResult [flavour=3b, isCompliant=true]<summary status="valid"/></pdf>';
    const attachment = { sha256: 'abc', mime: 'text/xml', relationship: 'Alternative', associated: true };
    for (const [changes, hash, expected] of [[{}, 'abc', 'pass'], [{ mime: 'text/plain' }, 'abc', 'fail'], [{ associated: false }, 'abc', 'fail'], [{ relationship: 'Data' }, 'abc', 'fail'], [{}, 'wrong', 'unknown']]) {
        const response = report(pdf); response.attachments = [{ ...attachment, ...changes }];
        assert.equal(V.summary(V.applyReport(V.preflight(xml, { isPdf: true }), response, hash)).status, expected);
    }
});
test('Display and XML validation agree on original bytes, ignoring declarations in comments and PIs', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const invoice = xml.replace('TEST-2026-001', 'RE-Müller');
    const body = invoice.slice(invoice.indexOf('?>') + 2);
    const utf16 = invoice.replace('UTF-8', 'UTF-16');
    const samples = [
        Buffer.from('<?xml version="1.0"?>\n<!-- <?xml version="1.0" encoding="ISO-8859-1"?> -->' + body),
        Buffer.from('<!-- <?xml version="1.0" encoding="ISO-8859-1"?> -->' + body),
        Buffer.from('<?xml-stylesheet encoding="ISO-8859-1"?>' + body),
        Buffer.from('<!-- <!DOCTYPE fake> <!ENTITY fake "unused"> -->' + body),
        Buffer.from('\ufeff' + invoice),
        Buffer.from('\ufeff' + utf16, 'utf16le'),
        Buffer.from('\ufeff' + utf16, 'utf16le').swap16(),
        Buffer.from(invoice.replace('UTF-8', 'UTF-16LE'), 'utf16le'),
        Buffer.from(invoice.replace('UTF-8', 'UTF-16BE'), 'utf16le').swap16(),
        Buffer.from('<?xml version="1.0"' + ' '.repeat(240) + "encoding = 'ISO-8859-1'?>" + body, 'latin1'),
        Buffer.from(invoice.replace('UTF-8', 'windows-1252'), 'latin1'),
    ];
    for (const bytes of samples) {
        const content = V.decode(bytes);
        assert.ok(content.endsWith(body));
        assert.ok(!content.startsWith('\ufeff'));
        const displayed = new dom.window.InvoiceXMLParser(content).parse().invoiceNumber;
        const doc = XmlDocument.fromBuffer(bytes);
        try {
            assert.equal(displayed, 'RE-Müller');
            assert.equal(displayed, doc.get('//*[local-name()="ExchangedDocument"]/*[local-name()="ID"]').content);
        } finally { doc.dispose(); }
        const result = { ...V.preflight(content), xmlSha256: await sha256(bytes) };
        V.applyXmlReport(result, await validator.validateXml(bytes));
        assert.equal(V.summary(result).status, 'pass', JSON.stringify(result.issues));
    }
});
test('Ambiguous byte signatures, invalid UTF-8 and browser-specific character substitutions fail closed', () => {
    for (const bytes of [
        Buffer.from('\ufeff' + xml.replace('UTF-8', 'ISO-8859-1')),
        Buffer.from('\ufeff' + xml, 'utf16le'),
        Buffer.from('\ufeff' + xml.replace('UTF-8', 'UTF-16BE'), 'utf16le'),
        Buffer.from(xml.replace('UTF-8', 'UTF-16')),
        Buffer.from([0xff, 0xfe, 0, 0, 0x3c, 0, 0, 0]),
        Buffer.from([0, 0, 0xfe, 0xff, 0, 0, 0, 0x3c]),
        Buffer.from(xml.replace('TEST-2026-001', 'Müller'), 'latin1'),
        Buffer.from(xml.replace('UTF-8', 'US-ASCII').replace('TEST-2026-001', 'Müller'), 'latin1'),
        Buffer.from(xml.replace('UTF-8', 'ISO-8859-1').replace('TEST-2026-001', '\x80'), 'latin1'),
    ]) assert.throws(() => V.decode(bytes));
});
test('DTD and entity declarations remain forbidden outside comments, processing instructions and CDATA', () => {
    const comment = '<!-- <!DOCTYPE fake> <!ENTITY fake "unused"> -->';
    const pi = '<?test <!DOCTYPE fake> ?>';
    assert.equal(V.preflight(xml.replace('?>', '?>' + comment + pi)).profileId, profile);
    assert.equal(V.parse('<x><![CDATA[<!DOCTYPE fake> <!ENTITY fake>]]></x>').documentElement.textContent,
        '<!DOCTYPE fake> <!ENTITY fake>');
    for (const declaration of ['<!DOCTYPE x>', '<!DOCTYPE x [<!ENTITY x "test">]>',
        '<!DOCTYPE x SYSTEM "file:///never-read">', '<!ENTITY x "test">']) {
        assert.throws(() => V.parse(comment + pi + declaration + '<x/>'), /DTD/);
    }
    for (const bad of ['<!-- <!DOCTYPE x><x/>', '<?test <!DOCTYPE x><x/>', '<x><![CDATA[<!ENTITY foo></x>']) {
        assert.throws(() => V.parse(bad), /wohlgeformt/);
    }
});
test('Multiple invoice attachments fail closed and PDF resources are destroyed', async () => {
    let destroyed = false;
    const file = { filename: { type: 'string', value: 'factur-x.xml' }, embeddedFiles: [{ stream: { bytes: new TextEncoder().encode(xml) } }] };
    const pdfjs = { getDocument: () => ({ promise: Promise.resolve({
        getEmbeddedFileInspection: async () => ({ version: 1, files: [file, { ...file }] })
    }), destroy: async () => { destroyed = true; } }) };
    await assert.rejects(extractInvoice(new Uint8Array([1]), { pdfjs, parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile }), /Mehrere/);
    assert.equal(destroyed, true);
});

test('An unavailable or contradictory optional reference cannot leave a green exported verdict', async t => {
    const validator = await createValidator();
    t.after(() => validator.dispose());
    const invoice = await validator.validateInvoice(xml);
    assert.equal(invoice.assessment.status, 'pass');
    const offline = structuredClone(invoice);
    offline.checks.push({ id: 'service', status: 'unknown' });
    V.finishReference(offline);
    V.applyReferenceComparison(invoice, report('', 'invalid'));
    assert.equal(invoice.referenceValidation.summary, undefined);
    assert.equal(invoice.referenceValidation.assessment, undefined);
    for (const result of [invoice, offline]) {
        assert.equal(result.summary.status, 'unknown');
        assert.equal(result.assessment.status, result.summary.status);
        assert.equal(result.assessment.reason, 'reference-incomplete');
        assert.equal(result.en16931Assessment.status, 'pass');
    }
});
