// Optional, local original archives only. Historical XSD compatibility is
// independent of both current rule sets and is never a full XML verdict.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ParseOption, XmlBufferInputProvider, XmlDocument, XsdValidator, xmlRegisterInputProvider } from 'libxml2-wasm';
import { readPinnedZip, sha256 } from '../tools/pinned-zip.mjs';
import { createHarness } from './ferd-test-harness.mjs';

const directory = process.env.FERD_HISTORICAL_DIR ?? fileURLToPath(new URL('../../Referenzen/FeRD/', import.meta.url));
const archives = [
    ['2.1', 'ZUGFeRD21_DE.zip', 'DE/', 'e16a3eb38169e8faa0647720dc6103a04130aa447046d1ecaa2a1d6a07b2e3f5'],
    ['2.1.1', 'ZUGFeRD211_DE.zip', 'ZUGFeRD211_DE/', 'f143f9d540a4eddf0d9e9af292fabdb48c0937a6d42108a60fd0aa4993b712be'],
    ['2.2', 'ZF22_DE.zip', '', 'fc57ef4251d507cb324ed161eddb52bba1260dd0302c8bcdb96d922d98ba772f'],
];
const provider = new XmlBufferInputProvider({});
xmlRegisterInputProvider(provider);
const options = { option: ParseOption.XML_PARSE_NONET | ParseOption.XML_PARSE_NO_XXE };

function schemaFor(files, prefix, digest, profile) {
    // All editions reuse filenames. Keep imports bound to the exact archive.
    const base = 'https://historical.invalid/' + digest + '/' + profile + '/';
    const schemas = [...files].filter(([name]) => name.startsWith(prefix) && name.endsWith('.xsd'));
    assert.equal(schemas.length, 4);
    for (const [name, bytes] of schemas) provider.addBuffer(base + name.slice(prefix.length), bytes);
    const name = 'FACTUR-X_' + profile + '.xsd';
    const doc = XmlDocument.fromBuffer(files.get(prefix + name), { ...options, url: base + name });
    try { return XsdValidator.fromDoc(doc); }
    finally { doc.dispose(); }
}

// These are observations against the current rules. Never adjust a rule just
// because a PDF in an older archive produces an error in a later edition.
function compareCurrent(report, name) {
    if (name.includes('_XRechnung')) {
        // Three historical XRechnung samples shipped in the 2.1 EN16931 folder.
        assert.match(report.profileId, /:xrechnung_\d+\.\d+$/);
        assert.equal(report.status, 'unsupported');
        assert.equal(report.versions, undefined);
        return;
    }
    const expected = name.endsWith('_Elektron_embedded.pdf') ? 'CII-SR-465'
        : /_(ElektronischeAdresse|RechnungsUebertragung)\.pdf$/.test(name) ? 'FX-SCH-A-000571'
        : name.endsWith('_Fremdwaehrung.pdf') ? 'FX-SCH-A-001137'
        : name.endsWith('_InnergemeinschLieferungMehrereBestellungen.pdf') ? 'FX-SCH-A-000704' : null;
    for (const release of ['2.5.2', '2.6.0']) {
        const part = report.versions[release];
        assert.equal(part.xsd.status, 'valid');
        assert.ok(part.schematron.fired > 0);
        assert.equal(part.status, expected ? 'invalid' : 'valid');
        if (expected) assert.ok(part.issues.some(i => i.rule === expected), release + ' · ' + expected);
    }
}

test('Historical embedded CII: original profile XSD and separate results for both current releases', async t => {
    const harness = await createHarness(t);
    for (const [release, file, base, hash] of archives) {
        const files = await readPinnedZip(await readFile(join(directory, file)), hash,
            name => name.startsWith(base) && /^(Schema|Beispiele)\/(BASIC|EN16931|EXTENDED)\/[^/]+\.(xsd|pdf)$/.test(name.slice(base.length)));
        for (const [profile, count] of [['BASIC', 3], ['EN16931', release === '2.1' ? 26 : 22], ['EXTENDED', 5]]) {
            const schema = schemaFor(files, base + 'Schema/' + profile + '/', hash, profile);
            try {
                const malformed = XmlDocument.fromString('<DifferentDocument/>', options);
                try { assert.throws(() => schema.validate(malformed)); }
                finally { malformed.dispose(); }
                const examples = [...files].filter(([name]) => name.startsWith(base + 'Beispiele/' + profile + '/'));
                assert.equal(examples.length, count);
                for (const [name, pdf] of examples) await t.test(release + ' · ' + name, async () => {
                    const invoice = await harness.extract(pdf);
                    const doc = XmlDocument.fromBuffer(invoice.bytes, options);
                    try { schema.validate(doc); }
                    finally { doc.dispose(); }
                    const report = await harness.validateXml(invoice.bytes, { release: 'both' });
                    assert.equal(report.sourceSha256, sha256(invoice.bytes));
                    compareCurrent(report, name);
                });
            } finally { schema.dispose(); }
        }
    }
});
