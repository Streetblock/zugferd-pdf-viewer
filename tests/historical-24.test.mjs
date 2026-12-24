// Counterexamples for the original 1.08 profile XSLTs, checked with Saxon-HE 12.9.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { historicalArchives } from '../src/xml-validator/historical-profiles.mjs';
import { readPinnedZip } from '../tools/pinned-zip.mjs';
import { createHarness } from './ferd-test-harness.mjs';

const release = '2.4';
const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));

function assertFindings(report, version, profile, ids) {
    const status = ids.some(id => id !== 372) ? 'invalid' : 'valid';
    assert.equal(report.release, version);
    assert.equal(report.sourceArchiveSha256, historicalArchives[version].hash);
    assert.equal(report.profile, profile);
    assert.equal(report.xsd.status, 'valid');
    assert.equal(report.status, status);
    assert.equal(report.schematron.status, status);
    assert.ok(report.schematron.fired > 0);
    assert.deepEqual(report.issues.map(i => [i.layer, i.rule, i.severity]), ids.map(id =>
        ['ferd', 'FX-SCH-A-' + String(id).padStart(6, '0'), id === 372 ? 'warning' : 'error']));
}

test('2.4 · EXTENDED sub-lines, group amounts and VAT', async t => {
    const { file, hash, base } = historicalArchives[release];
    const prefix = base + 'Beispiele/4. EXTENDED/';
    const files = await readPinnedZip(await readFile(join(directory, file)), hash,
        path => path.startsWith(prefix) && /_Bsp[245]_*\.xml$/.test(path));
    const { decodeXml, validateXml } = await createHarness(t);
    function sample(number) {
        const found = [...files].filter(([path]) => path.includes('_Bsp' + number));
        assert.equal(found.length, 1);
        return decodeXml(found[0][1]);
    }
    const hardware = sample(2), coffee = sample(4), safety = sample(5);
    async function check(input, ids = []) {
        const report = await validateXml(input, { release });
        assertFindings(report, release, 'EXTENDED', ids);
        return report;
    }
    function amount(xml, from, to) {
        const source = '<ram:LineTotalAmount>' + from + '</ram:LineTotalAmount>';
        assert.ok(xml.includes(source));
        return xml.replace(source, to === null ? '' : '<ram:LineTotalAmount>' + to + '</ram:LineTotalAmount>');
    }

    await t.test('a mixed-rate bundle needs no VAT declaration on either GROUP', async () => {
        const input = coffee.replace(/<ram:IncludedSupplyChainTradeLineItem>[\s\S]*?<\/ram:IncludedSupplyChainTradeLineItem>/g,
            line => line.includes('<ram:LineStatusReasonCode>GROUP</ram:LineStatusReasonCode>')
                ? line.replace(/<ram:ApplicableTradeTax>[\s\S]*?<\/ram:ApplicableTradeTax>/, '') : line);
        assert.equal((await check(coffee, [250, 250])).schematron.fired, 249);
        assert.equal((await check(input)).schematron.fired, 241);
    });

    // BR-FXEXT-08 quantifies over all groups in each line context. A single
    // wrong subtotal therefore produces six findings with distinct locations.
    const groupErrors = Array(6).fill(359);
    await t.test('GROUP, DETAIL and INFORMATION affect different totals', async () => {
        const group = await check(amount(hardware, '1050.00', '1050.01'), groupErrors);
        assert.equal(new Set(group.issues.map(i => i.location)).size, 6);
        assert.ok(group.issues.every(i => i.message.includes('[BR-FXEXT-08]')));
        await check(amount(hardware, '600.00', '600.10'), [356, ...groupErrors, 365, 366]);
        await check(amount(safety, '0.00', '99.00'));
        await check(hardware.replace('>DETAIL<', '>NOCODE<'), [356, ...groupErrors, 365, 366, 335]);
    });

    await t.test('BR-FXEXT-08 reproduces the original double comparison on exact decimal subtotals', async () => {
        // number() in the original rule makes 0.10 + 0.20 differ from 0.30.
        // Keep this known artefact distinct from an actual subtotal discrepancy.
        const first = amount(hardware, '600.00', '0.10');
        for (const [second, group, net, tax, gross, ids] of [
            ['0.20', '0.30', '450.30', '85.56', '535.86', groupErrors],
            ['0.30', '0.40', '450.40', '85.58', '535.98', []],
        ]) {
            const input = amount(amount(first, '450.00', second), '1050.00', group)
                .replaceAll('>1500.00<', '>' + net + '<')
                .replaceAll('>285.00<', '>' + tax + '<')
                .replaceAll('>1785.00<', '>' + gross + '<');
            await check(input, ids);
        }
    });

    await t.test('the parent must exist and both sides of the link need a subtype', async () => {
        await check(hardware.replace('<ram:ParentLineID>01', '<ram:ParentLineID>MISSING'), [...groupErrors, 360]);
        const child = await check(hardware.replace('<ram:LineStatusReasonCode>DETAIL</ram:LineStatusReasonCode>', ''),
            [374, ...groupErrors]);
        assert.match(child.issues[0].message, /BR-FXEXT-06/);
        await check(hardware.replace('<ram:LineStatusReasonCode>GROUP</ram:LineStatusReasonCode>', ''),
            [356, 374, 365, 366]);
    });

    await t.test('the profile XSD still requires BT-131 even for GROUP and INFORMATION', async () => {
        for (const xml of [amount(hardware, '1050.00', null), amount(safety, '0.00', null)]) {
            const report = await validateXml(xml, { release });
            assert.equal(report.status, 'invalid');
            assert.equal(report.xsd.status, 'invalid');
            assert.deepEqual(report.issues.map(i => i.rule), ['XSD']);
            assert.equal(report.schematron.status, 'not-checked');
            assert.equal(report.schematron.fired, 0);
        }
    });

    await t.test('CO-10 counts all six lines for tolerance, VAT and CO-13 count four DETAIL lines', async () => {
        for (const cents of [4, 5, 6, 7]) {
            const net = '1500.0' + cents;
            const gross = '1785.0' + cents;
            await check(amount(hardware, '1500.00', net), cents > 6 ? [365] : []);
            await check(hardware.replace('<ram:BasisAmount>1500.00', '<ram:BasisAmount>' + net), cents > 4 ? [356] : []);
            const adjusted = hardware.replaceAll('>1785.00<', '>' + gross + '<');
            await check(adjusted.replaceAll('>285.00<', '>285.0' + cents + '<'), cents > 4 ? [357] : []);
            await check(adjusted.replace('<ram:TaxBasisTotalAmount>1500.00', '<ram:TaxBasisTotalAmount>' + net),
                cents > 4 ? [366] : []);
            const total = await check(adjusted, cents > 4 ? [374] : []);
            // The original stylesheet shares this numeric ID with BR-FXEXT-06.
            if (cents > 4) assert.match(total.issues[0].message, /BR-FXEXT-CO-15/);
        }
    });
});

test('2.3.3 and 2.4 · EN16931 code lists and delivery dates', async t => {
    const { validateXml } = await createHarness(t);
    const fixture = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
    const compare = (name, input, before, after) => t.test(name, async () => {
        assert.notEqual(input, fixture);
        for (const [version, ids] of [['2.3.3', before], [release, after]]) {
            const report = await validateXml(input, { release: version });
            assertFindings(report, version, 'EN16931', ids);
            if (ids.includes(372)) assert.match(report.issues[0].message, /PEPPOL-EN16931-R008/);
            if (ids.includes(354)) assert.match(report.issues.at(-1).message, /BR-FX-EN-04/);
        }
    });
    for (const type of [471, 472, 473, 500, 501, 502, 503, 999]) {
        await compare('BT-3 ' + type, fixture.replace('>380<', '>' + type + '<'), [23], type === 999 ? [23] : []);
    }
    await compare('CNH', fixture.replaceAll('EUR', 'CNH'), [40, 45], []);
    await compare('unknown currency', fixture.replaceAll('EUR', 'XYZ'), [40, 45], [40, 45]);
    const globalId = scheme => fixture.replace('<ram:Name>Testlieferant',
        '<ram:GlobalID schemeID="' + scheme + '">42</ram:GlobalID>$&');
    await compare('new seller scheme', globalId('0244'), [31], []);
    await compare('unknown seller scheme', globalId('9999'), [31], [31]);
    await compare('whitespace-only address line', fixture.replace('<ram:CityName>Berlin', '<ram:LineTwo>  </ram:LineTwo>$&'),
        [], [372]);
    const noDate = fixture.replace(/<ram:ActualDeliverySupplyChainEvent>.*?<\/ram:ActualDeliverySupplyChainEvent>/,
        '<ram:ShipToTradeParty><ram:Name>Lager</ram:Name></ram:ShipToTradeParty>');
    await compare('no delivery date or period', noDate, [], [354]);
    await compare('down payment without delivery date', noDate.replace('>380<', '>386<'), [], []);
});
