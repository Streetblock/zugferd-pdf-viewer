// KoSIT decides the technical outcome. Expected arithmetic differences are
// independent, fixed decimal values, including those accepted by the CIUS.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { XmlDocument } from 'libxml2-wasm';
import { createValidator } from '../src/xml-validator/node.mjs';
import { sha256 } from '../tools/pinned-zip.mjs';
import { assertXRechnungAssessment } from './kosit-assessment.mjs';
import { inspectReport, installedKosit, severity, syntaxNames } from './kosit-oracle.mjs';

async function controls() {
    const cases = [];
    for (const [syntax, label] of Object.entries(syntaxNames)) {
        const cii = syntax === 'cii';
        const name = cii ? 'invoice-xrechnung' : syntax.slice(4) + '-xrechnung-ubl';
        const xml = await readFile(new URL('fixtures/' + name + '.xml', import.meta.url), 'utf8');
        const price = cii ? '<ram:ChargeAmount>' : '<cbc:PriceAmount currencyID="EUR">';
        const due = cii ? '<ram:DuePayableAmount>' : '<cbc:PayableAmount currencyID="EUR">';
        function add(title, input, findings, rejected = false) {
            cases.push({ title: label + ' ' + title, syntax, bytes: Buffer.from(input), findings, rejected });
        }
        add('control', xml, []);
        // Change BT-117 and its dependent totals together. Only the tax
        // calculation differs, by less than the one-unit rule tolerance.
        add('tax inside tolerance', xml.replaceAll('>19.00<', '>19.99<').replaceAll('>119.00<', '>119.99<'),
            [['vat-amount', '19.99', '19.00', '0.99']]);
        add('unit price off by one cent', xml.replace(price + '100.00', price + '100.01'),
            [['line-amount', '100.00', '100.01', '-0.01']]);
        add('incorrect amount due', xml.replace(due + '119.00', due + '118.99'),
            [['due', '118.99', '119.00', '-0.01']], true);
    }
    return cases;
}

test('XRechnung arithmetic findings stay separate from KoSIT CII and UBL decisions', { timeout: 180000 }, async t => {
    const { archive, run } = await installedKosit();
    const dir = await mkdtemp(fileURLToPath(new URL('../.test-artifacts/kosit-plausibility-', import.meta.url)));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const cases = await controls();
    const exit = await run(dir, cases);
    const validator = await createValidator();
    t.after(() => validator.dispose());
    for (const [i, sample] of cases.entries()) await t.test(sample.title, async () => {
        const doc = XmlDocument.fromBuffer(await readFile(join(dir, i + '-report.xml')));
        let reference;
        try { reference = inspectReport(doc, sample, archive); }
        finally { doc.dispose(); }
        assert.equal(reference.accepted, !sample.rejected);
        assert.deepEqual(reference.findings.map(([, id, , level]) => [id, level]),
            sample.rejected ? [['BR-CO-16', 'error']] : []);

        const invoice = await validator.validateInvoice(sample.bytes);
        assertXRechnungAssessment(invoice, reference.accepted, archive.version);
        const { xmlValidation, plausibility } = invoice;
        assert.equal(invoice.xmlSha256, sha256(sample.bytes));
        assert.deepEqual(xmlValidation.issues.map(i => [i.layer, i.rule, severity(i.originalFlag), i.severity, i.location]).sort(),
            reference.findings);
        assert.equal(plausibility.sourceSha256, invoice.xmlSha256);
        assert.equal(plausibility.currency, 'EUR');
        assert.equal(plausibility.status, sample.findings.length ? 'review' : 'consistent');
        assert.deepEqual(plausibility.findings.map(f => [f.id, f.actual, f.expected, f.difference]), sample.findings);
    });
    assert.equal(exit, cases.filter(c => c.rejected).length);
});
