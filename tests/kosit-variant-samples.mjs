// Isolate KoSIT's variant directories from the CIUS examples. In particular,
// there is no UBL CreditNote in these official business cases.
import assert from 'node:assert/strict';
import { historicalSampleSources, loadHistoricalFiles } from './kosit-historical-samples.mjs';
import { ublKositCases } from './kosit-ubl-cases.mjs';
import { loadCurrentFiles } from './kosit-samples.mjs';

const counts = {
    extension: { '2.0': [0, 3], '2.1': [0, 4], '2.2': [1, 4], '2.3': [1, 5], '3.0': [1, 5] },
    cvd: { '3.0': [1, 1] }
};

export async function loadVariantSamples(version, variant = 'extension') {
    const expected = counts[variant]?.[version];
    assert.ok(expected, 'Unknown KoSIT test suite: ' + version + ' ' + variant);
    const dir = variant === 'cvd' ? 'instances/technical-cases/cvd/'
        : version === '2.0' ? 'instances/business-cases/extension/' : 'instances/extension/';
    const include = name => name.startsWith(dir) && /^[^/]+_(?:uncefact|ubl)\.xml$/.test(name.slice(dir.length));
    const files = version === '3.0' ? await loadCurrentFiles(include)
        : await loadHistoricalFiles(historicalSampleSources[version], include);
    if (!files) return null;
    const cases = [...files].map(([name, bytes]) => ({
        name, bytes, syntax: name.endsWith('_uncefact.xml') ? 'cii' : 'ubl-invoice',
    }));
    assert.deepEqual(['cii', 'ubl-invoice'].map(syntax => cases.filter(c => c.syntax === syntax).length), expected);
    return cases;
}

export function sublineControls(invoice) {
    const subline = ublKositCases(invoice, 'ubl-invoice').find(c => c.rule === 'UBL-CR-646').bytes.toString();
    const category = invoice.match(/<cac:ClassifiedTaxCategory>[\s\S]*?<\/cac:ClassifiedTaxCategory>/)[0];
    const taxed = subline.replace('<cbc:Name>Detail</cbc:Name>', '$&' + category);
    assert.notEqual(taxed, subline);
    return { subline, taxed };
}
