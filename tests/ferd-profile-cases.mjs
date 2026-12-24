import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { historicalArchives } from '../src/xml-validator/historical-profiles.mjs';
import { RELEASES } from '../src/xml-validator/profiles.mjs';
import { cenAmountCases } from './cen-amount-cases.mjs';
import { cenCodeCases } from './cen-code-cases.mjs';
import { loadFerd252Samples, loadFerd260Samples } from './ferd-samples.mjs';
import { groupedInvoice, withZeroTotals } from './historical-vectors.mjs';
import { profileCases } from './profile-cases.mjs';

const archives = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));

function controls(source, profile, release) {
    // Change BT-24 only where the first edition requires its older identifier.
    // Keep originals separate from these explicitly generated controls.
    let xml = source.replace(/<ram:BrandName>.*?<\/ram:BrandName>/, '')
        .replace(/<ram:Description>.*?<\/ram:Description>/,
            '<ram:DueDateDateTime><udt:DateTimeString format="102">20261011</udt:DateTimeString></ram:DueDateDateTime>');
    if (release === '2.0.1') xml = xml.replace('factur-x.eu:1p0', 'zugferd.de:2p0');
    const probes = [
        { id: 'plain', xml },
        ...cenAmountCases(xml), ...cenCodeCases(xml),
        { id: 'invalid-decimal', xml: xml.replace('<ram:GrandTotalAmount>119.00', '<ram:GrandTotalAmount>abc') },
        { id: 'id-attribute', xml: xml.replace('<ram:ID>TEST-', '<ram:ID schemeID="0088">TEST-') },
        { id: 'invalid-unit', xml: xml.replace('unitCode="C62"', 'unitCode="XYZ"') },
        { id: 'empty-unit', xml: xml.replace('unitCode="C62"', 'unitCode=""') },
        { id: 'missing-delivery', xml: xml.replace(/<ram:ApplicableHeaderTradeDelivery>.*?<\/ram:ApplicableHeaderTradeDelivery>/s, '') }
    ];
    if (profile === 'EXTENDED') {
        // Isolate BR-FXEXT-CO-10/13 from 2.3's known issue with absent zero
        // totals. The unmodified omission remains covered by the plain case.
        const base = withZeroTotals(xml);
        probes.push({ id: 'explicit-zero-totals', xml: base }, { id: 'group-detail', xml: groupedInvoice(base) });
        for (const c of profileCases.filter(c => c.comparisonRule)) probes.push({ id: c.name, xml: c.edit(base) });
    }
    assert.equal(new Set(probes.map(c => c.xml)).size, probes.length);
    return probes.map(({ id, xml }) => ({ id, bytes: Buffer.from(xml) }));
}

export async function profileBatches() {
    const originals = {
        '2.5.2': await loadFerd252Samples(process.env.FERD_SAMPLES_252_ZIP ?? join(archives, 'Beispiele-ZUGFeRD-2.5.2-FNFE.zip')),
        '2.6.0': await loadFerd260Samples(process.env.FERD_SAMPLES_260_ZIP ?? join(archives, 'ZUGFeRD_2.6.0_DE.zip'))
    };
    const batches = [];
    for (const profile of ['BASIC', 'EXTENDED']) {
        const fixture = new URL('fixtures/invoice-' + profile.toLowerCase() + '.xml', import.meta.url);
        const source = await readFile(fixture, 'utf8');
        for (const release of [...Object.keys(historicalArchives), ...RELEASES]) {
            const cases = controls(source, profile, release);
            for (const sample of originals[release]?.xmls ?? []) {
                if (sample.profile === profile) cases.push({ id: sample.name, bytes: sample.bytes, original: true });
            }
            assert.equal(new Set(cases.map(c => c.id)).size, cases.length);
            batches.push({ profile, release, cases });
        }
    }
    return batches;
}
