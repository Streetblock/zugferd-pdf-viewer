import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { extractInvoice } from '../src/pdf-validation.mjs';
import { makeHybridPdf } from './pdf-fixtures.mjs';

const dom = new JSDOM('', { runScripts: 'outside-only' });
dom.window.TextDecoder = TextDecoder;
dom.window.eval(await readFile(new URL('../src/validation.js', import.meta.url), 'utf8'));
const V = dom.window.InvoiceValidation;
const adapter = { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile };
const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');
const number = 'TEST-2026-001';
function ubl(id = number, date = '2026-09-11', type = '380', root = 'Invoice') {
    return '<' + root + ' xmlns="urn:oasis:names:specification:ubl:schema:xsd:' + root + '-2" '
        + 'xmlns:b="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">'
        + '<b:ID>' + id + '</b:ID><b:IssueDate>' + date + '</b:IssueDate>'
        + '<b:' + root + 'TypeCode>' + type + '</b:' + root + 'TypeCode></' + root + '>';
}

async function check(payload, expected, source = xml) {
    const edi = !payload.startsWith('<');
    const pdf = makeHybridPdf(source, {
        extraName: edi ? 'factur-xedifact.edi' : 'factur-xubl.xml',
        extraContent: payload, extraMime: edi ? 'text#2fplain' : 'text#2fxml',
    });
    const { pdfReport, content } = await extractInvoice(pdf, adapter);
    assert.equal(content, source);
    const { versions } = pdfReport.hybrid;
    assert.ok(!versions['2.5.2'].rules.some(r => r.id === 'BR-HYBRID-16'));
    const rule = id => versions['2.6.0'].rules.find(r => r.id === 'BR-HYBRID-' + id);
    assert.equal(rule('16').status, expected, payload.slice(0, 360));
    assert.equal(rule('20').status, 'pass');
    assert.doesNotMatch(JSON.stringify(pdfReport.hybrid), /TEST-2026-001|PRIVATE-NUMBER|2026-09-11/);
    assert.doesNotMatch(JSON.stringify(pdfReport.issues), /TEST-2026-001|PRIVATE-NUMBER/);
    return rule('16').message;
}

test('BR-HYBRID-16 compares direct BT-1, BT-2 and BT-3 for a declared UBL representation', async () => {
    await check(ubl(), 'pass');
    await check(ubl(number, '2026-09-11', '381', 'CreditNote'), 'pass',
        xml.replace('>380<', '>381<'));
    await check(ubl('PRIVATE-NUMBER'), 'fail');
    assert.match(await check(ubl(number, '2026-09-12'), 'unknown'), /BT-2/);
    assert.match(await check(ubl(number, '2026-09-11', '381', 'CreditNote'), 'unknown'), /BT-3/);
    await check(ubl(number, '2026-09-11', '380', 'CreditNote'), 'unknown');
    await check(ubl(number, '2026-02-29'), 'unknown',
        xml.replace('>20260911<', '>20260229<'));
    await check(ubl(number, '2024-02-29'), 'pass',
        xml.replace('>20260911<', '>20240229<'));
});

test('BR-HYBRID-16 does not borrow missing, ambiguous or malformed values from either syntax', async () => {
    for (const alternate of [
        ubl().replace('<b:ID>', '<b:ID>OTHER</b:ID><b:ID>'),
        ubl().replace('<b:IssueDate>', '<b:IssueDate>2026-09-11</b:IssueDate><b:IssueDate>'),
        ubl().replace('<b:InvoiceTypeCode>', '<b:CreditNoteTypeCode>381</b:CreditNoteTypeCode><b:InvoiceTypeCode>'),
        ubl().replaceAll('b:IssueDate', 'IssueDate'),
        ubl().replace(/<b:IssueDate>.*?<\/b:IssueDate>/, '<other>$&</other>'),
        ubl().replace('>380<', '><b:ID>380</b:ID><'),
    ]) await check(alternate, 'unknown');
    for (const primary of [
        xml.replace('>380<', '>380</ram:TypeCode><ram:TypeCode>380<'),
        xml.replace('format="102"', 'format="203"'),
        xml.replace('<ram:IssueDateTime>', '<ram:IssueDateTime/><ram:IssueDateTime>'),
        xml.replace('<rsm:ExchangedDocument>', '<rsm:ExchangedDocument/><rsm:ExchangedDocument>'),
    ]) await check(ubl(), 'unknown', primary);
});

const message = (id, ref = '1') => "UNH+" + ref + "+INVOIC:D:96A:UN'BGM+380+" + id + "+9'UNT+3+" + ref + "'";
test('BR-HYBRID-16 only rejects unambiguous EDIFACT invoice-number conflicts', async () => {
    await check(message('PRIVATE-NUMBER'), 'fail');
    await check(message(number), 'unknown');
    await check(message(number) + message('PRIVATE-NUMBER', '2'), 'fail');
    await check(message(number) + message(number, '2'), 'unknown');
    await check("UNA*;,? ~UNH;1;INVOIC*D*96A*UN~BGM;380;PRIVATE-NUMBER;9~UNT;3;1~", 'fail');
    await check(message("A?+B?:C?'D??E"), 'unknown', xml.replace(number, "A+B:C'D?E"));
    await check(message('PRIVATE-NUMBER', '12?+34'), 'fail');
    await check(message('PRIVATE-NUMBER').replace(':96A:', ':01B:').replace('BGM+380', 'BGM+381'), 'fail');
    await check("UNB+UNOC:3+SUPPLIER+BUYER+260911:1300+A'" + message('PRIVATE-NUMBER') + "UNZ+1+A'", 'fail');
    await check("UNH+1+INVOIC:D:96A:UN'BGM+380+" + number + "+9'FTX+AAI+++Note ?'BGM?+380?+OTHER'UNT+4+1'", 'unknown');
});

test('BR-HYBRID-16 leaves incomplete or ambiguous EDIFACT evidence open', async () => {
    const other = message('PRIVATE-NUMBER');
    for (const payload of [
        other.replace("UNT+3+1'", ''), other.replace('UNT+3+1', 'UNT+3+2'),
        other.replace('UNT+3+1', 'UNT+4+1'), other.replace("UNT+3", "BGM+380+OTHER+9'UNT+4"),
        other.replace('PRIVATE-NUMBER', 'PRIVATE-NUMBER:1:2'),
        other.replace('PRIVATE-NUMBER', ''), other.replace('PRIVATE-NUMBER', 'X'.repeat(36)),
        other.replace('INVOIC:D:96A:UN', 'INVOIC:INVALID'), other + 'trailing',
        other.replace('BGM+380', 'BGM+220'), other.replace('+9', '+5'), other + message(number),
        other.replace('96A:UN', '96A:UN+ref+2:1'),
        other.replace('INVOIC:D:96A:UN', 'INVOIC:D?:96A:UN'),
        other.replace('INVOIC:D:96A:UN', 'INVOIC:D:01B:UN').replace('PRIVATE-NUMBER', 'PRIVATE-NUMBER:V1:3'),
        "UNB+UNOC:3+SUPPLIER+BUYER+260911:1300+A'" + other + "UNZ+1+B'",
        other + "UNH+2+ORDERS:D:96A:UN'BGM+220+PRIVATE-NUMBER'UNT+3+2'",
        other.replace("UNT+3", "FTX+AAI+++unterminated?'UNT+3"),
        other.replace("UNT+3", "FTX+AAI+++" + 'a'.repeat(1050000) + "'UNT+4"),
    ]) await check(payload, 'unknown');
});
