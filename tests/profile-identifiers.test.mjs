import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { JSDOM } from 'jsdom';
import { createValidator as createCore } from '../src/xml-validator/core.mjs';
import { createValidator, PROFILE_ID } from '../src/xml-validator/node.mjs';
import { XR_ARCHIVES } from '../src/xml-validator/xrechnung-archives.mjs';
import { XR_VARIANTS } from '../src/xml-validator/xrechnung-variants.mjs';
import { XR_ID } from './xrechnung-cases.mjs';
import { cvdFixture } from './xrechnung-cvd-cases.mjs';

const read = file => readFile(new URL(file, import.meta.url), 'utf8');
const { window } = new JSDOM('', { runScripts: 'outside-only' });
window.eval(await read('../src/validation.js'));
const validator = await createValidator();
after(() => { validator.dispose(); window.close(); });
const fixtures = {
    cii: await read('fixtures/invoice-xrechnung.xml'),
    'ubl-invoice': await read('fixtures/invoice-xrechnung-ubl.xml'),
    'ubl-creditnote': await read('fixtures/creditnote-xrechnung-ubl.xml')
};

async function check(xml, id) {
    const expected = id || '';
    assert.equal(window.InvoiceValidation.preflight(xml).profileId, expected, 'DOM preflight');
    const report = await validator.validateXml(xml);
    assert.equal(report.profileId, expected, 'libxml2');
    assert.equal(report.status, id ? 'valid' : 'invalid', JSON.stringify(report.issues));
    if (!id) assert.deepEqual(report.issues.map(i => i.rule), ['PROFILE-AMBIGUOUS']);
}

for (const [syntax, xml] of Object.entries(fixtures)) {
    const invoice = syntax === 'ubl-invoice';
    const withId = id => xml.replace(XR_ID, id);
    test(syntax + ' resolves XML character data without joining different BT-24 text nodes', async () => {
        for (const id of [XR_ID, PROFILE_ID]) {
            await check(withId('<!--before-->' + id.replace('cen', 'c<![CDATA[e]]>n') + '<?after ok?>'), id);
            await check(withId(id.replace('cen', 'c&#101;n')), id);
            await check(withId('<![CDATA[]]><!--before-->' + id + '<?after ok?><![CDATA[]]>'), id);
        }
        for (const split of ['<!--split-->', '<?split test?>']) {
            await check(withId(XR_ID.replace('kosit:', 'kosit:' + split)), invoice && XR_ID);
            await check(withId(PROFILE_ID.replace('cen', 'ce' + split + 'n')), false);
        }
    });

    test(syntax + ' never selects a profile using only one matching fragment', async t => {
        const requested = [];
        const v = await createCore({ SaxonJS: { transform() {} }, loadAsset: key => requested.push(key) });
        t.after(() => v.dispose());
        const values = [XR_ID + '<!--split-->extra', 'extra<?split x?>' + XR_ID,
            XR_ID.replace('#compliant', '<!--split-->#compliant'),
            XR_ID.replace('cen', 'c<![CDATA[en]]>').replace('#compliant', '<?split x?>#compliant'),
            PROFILE_ID + '<?split x?>#unknown', '<nested>' + XR_ID + '</nested>'];
        if (syntax === 'cii') values.push(PROFILE_ID + '#compliant#urn:factur-x.eu:1p0:ba<!--x-->sic');
        for (const id of values) {
            const input = withId(id);
            assert.equal(window.InvoiceValidation.preflight(input).profileId, '');
            const result = await v.validateInvoice(input);
            assert.equal(result.summary.status, 'fail');
            assert.equal(result.xmlValidation.profileId, '');
            assert.equal(result.xmlValidation.issues[0].rule, 'PROFILE-AMBIGUOUS');
            assert.equal(result.xmlValidation.xsd.status, 'not-checked');
            assert.equal(result.xmlValidation.schematron.fired, 0);
        }
        assert.deepEqual(requested, []);
    });
}

test('BT-24 split handling follows each retired CIUS, Extension and CVD scenario', async t => {
    for (const { version, profileId } of Object.values(XR_ARCHIVES)) {
        for (const [syntax, xml] of Object.entries(fixtures)) await t.test(version + ' ' + syntax, async () => {
            const supported = version.startsWith('1.') || syntax === 'ubl-invoice';
            await check(xml.replace(XR_ID, profileId.replace('kosit:', 'kosit:<!--x-->')), supported && profileId);
        });
    }
    for (const { scenario, version, profileId, variant, syntax } of XR_VARIANTS) {
        await t.test(version + ' ' + scenario, async () => {
            const xml = variant === 'cvd' ? cvdFixture(syntax) : fixtures[syntax].replace(XR_ID, profileId);
            const split = profileId.replace('kosit:', 'kosit:<?split x?>');
            await check(xml.replace(profileId, split), syntax === 'ubl-invoice' && profileId);
        });
    }
});
