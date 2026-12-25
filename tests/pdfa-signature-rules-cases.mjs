import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendPdfRevision } from './pdf-fixtures.mjs';
import { makePdfaDocumentFixture } from './pdfa-document-cases.mjs';

export const signatureRuleIds = ['6.4.3-1', '6.4.3-2', '6.4.3-3'];
const results = (...values) => Object.fromEntries(signatureRuleIds.map((id, i) => [id, values[i]]));
const pass = results('pass', 'pass', 'pass');
const signerCountError = results('pass', 'pass', 'fail');
const rangeOnly = status => results(status, 'not-applicable', 'not-applicable');
const rangeError = results('fail', 'pass', 'pass');
const certificateError = results('pass', 'fail', 'pass');
const signatureError = results('pass', 'fail', 'fail');
const allFail = results('fail', 'fail', 'fail');
const rangeOpen = results('unknown', 'pass', 'pass');
const allOpen = results('unknown', 'unknown', 'unknown');

// Detached OpenSSL CMS signature for the exact bytes in the signed-control
// fixture, using an ephemeral self-signed P-256 test certificate (serial 123).
// All mutations below test PDF/A structure only, not cryptographic integrity.
const cms = Buffer.from([
    'MIICWwYJKoZIhvcNAQcCoIICTDCCAkgCAQExDTALBglghkgBZQMEAgEwCwYJKoZIhvcNAQcBoIIBjzCCAYswggEyoAMCAQICAX',
    'swCgYIKoZIzj0EAwIwJTEjMCEGA1UEAwwaU3RyZWV0YmxvY2sgU3ludGhldGljIFRlc3QwHhcNMjYxMjI1MTUxNzE4WhcNMzYx',
    'MjIyMTUxNzE4WjAlMSMwIQYDVQQDDBpTdHJlZXRibG9jayBTeW50aGV0aWMgVGVzdDBZMBMGByqGSM49AgEGCCqGSM49AwEHA0',
    'IABMQWBOGcvtty1Vpqv61q14DBW90ckdzvYqn9xMSavfogh6lbNZCxElyZMooYvT4QTC6lRAGuhK/Tq3bCQhKVoASjUzBRMB0G',
    'A1UdDgQWBBSLo+vIS0W73QfgsPraNY9HIB5aizAfBgNVHSMEGDAWgBSLo+vIS0W73QfgsPraNY9HIB5aizAPBgNVHRMBAf8EBT',
    'ADAQH/MAoGCCqGSM49BAMCA0cAMEQCICQ24uOaCRyvqMOtkk+y9QV0syYoeVonA+g1AuceZH4bAiB+wilorVWfnjndYljHfmpk',
    'QJnBXlclgSYaL3V6Zht8sTGBkzCBkAIBATAqMCUxIzAhBgNVBAMMGlN0cmVldGJsb2NrIFN5bnRoZXRpYyBUZXN0AgF7MAsGCW',
    'CGSAFlAwQCATAKBggqhkjOPQQDAgRGMEQCIHNYvFTjkD0PgEVpGKdq6IBA9p6A3KLCw0+D330GyEbCAiBoLPizU3Hm0tq74iDd',
    'rq8VNuewyudZ5eauJiD2NzpTUw==',
].join(''), 'base64');

// Rebuild the surrounding DER lengths when changing an individual component.
function der(tag, ...parts) {
    const data = Buffer.concat(parts);
    const n = data.length;
    return Buffer.concat([Buffer.from([tag, ...(n < 128 ? [n] : n < 256 ? [129, n] : [130, n >> 8, n & 255])]), data]);
}
const signedOid = cms.subarray(4, 15);
const header = cms.subarray(23, 54);
const cert = cms.subarray(58, 457);
const signer = cms.subarray(460);
function signedData(certificates = [cert], signers = [signer], prefix = header) {
    const data = der(0x30, prefix, ...(certificates.length ? [der(0xa0, ...certificates)] : []), der(0x31, ...signers));
    return der(0x30, signedOid, der(0xa0, data));
}
assert.deepEqual(signedData(), cms);
function changed(bytes, index) {
    const copy = Buffer.from(bytes);
    copy[index] ^= 1;
    return copy;
}

const hex = data => '<' + data.toString('hex') + '>';
const reserve = ' '.repeat(80);
const form = '/AcroForm << /Fields [11 0 R] >>';
const approval = '<< /FT /Sig /T (approval) /V 12 0 R >>';
const whole = (start, end, size) => [0, start, end, size - end];

function fixture(xml, {
    data = cms, contents = hex(data), key = '/Contents', extra = '', after = '', subFilter = 'adbe.pkcs7.detached',
    byteRange = reserve, ranges = whole, exclude = contents, objects = [], direct = false, previous = null,
} = {}) {
    const range = byteRange === null ? '' : '/ByteRange ' + byteRange + ' ';
    const value = contents === null ? '' : key + ' ' + contents;
    const dict = '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /' + subFilter + ' ' + extra
        + range + value + after + ' >>';
    const bytes = previous ? appendPdfRevision(previous, new Map([
        [1, '<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 7 0 R >> /AF [4 0 R] /Metadata 6 0 R '
            + '/AcroForm << /Fields [11 0 R 13 0 R] >> >>'],
        [13, '<< /FT /Sig /T (second) /V 14 0 R >>'], [14, dict],
    ])) : makePdfaDocumentFixture(xml, { conformance: 'U', catalogExtra: form, extraObjects: direct
        ? [[11, approval.replace('12 0 R', dict)]] : [[11, approval], [12, dict], ...objects] });
    if (byteRange === reserve) {
        const offset = bytes.indexOf('/ByteRange ' + reserve, previous?.length ?? 0) + '/ByteRange '.length;
        const start = bytes.indexOf(exclude, offset + reserve.length);
        assert.ok(offset > 10 && start > offset);
        const replacement = '[' + ranges(start, start + exclude.length, bytes.length, bytes).join(' ') + ']';
        assert.ok(replacement.length <= reserve.length);
        bytes.write(replacement.padEnd(reserve.length), offset, 'ascii');
    }
    return bytes;
}

export function makePdfaSignatureRulesCases(xml) {
    const cases = [];
    function add(label, options, expect, reference = expect, counts = [1, 1, 1]) {
        const bytes = Buffer.isBuffer(options) ? options : fixture(xml, options);
        cases.push({ name: 'signature-rules-' + label + '.pdf', bytes, profile: '3u', comparisonProfile: '3u',
            expect, reference, referenceCounts: results(...counts) });
    }
    const control = fixture('<SyntheticInvoice/>', { contents: hex(Buffer.concat([cms, Buffer.alloc(768 - cms.length)])) });
    // The control was verified independently using openssl cms -verify -binary -noverify.
    const [, cut, resume, tail] = /\/ByteRange \[0 (\d+) (\d+) (\d+)\]/.exec(control.toString('latin1')).map(Number);
    assert.equal(resume + tail, control.length);
    assert.equal(createHash('sha256').update(control.subarray(0, cut)).update(control.subarray(resume)).digest('hex'),
        '3903a998e2c18fc98a3f957215392fe987be7c4ab6815e169d409f666fba8e9b');
    add('signed-control', control, pass);
    add('exact-length', {}, pass);
    add('cades', { subFilter: 'ETSI.CAdES.detached' }, pass);
    add('zero-padding', { data: Buffer.concat([cms, Buffer.alloc(64)]) }, pass);
    add('nonzero-tail', { data: Buffer.concat([cms, Buffer.from([0, 1])]) }, signatureError, pass);
    add('extra-object', { data: Buffer.concat([cms, cms]) }, signatureError, pass);
    add('no-certificate', { data: signedData([]) }, certificateError);
    add('wrong-serial', { data: signedData([cert], [changed(signer, 49)]) }, certificateError, pass);
    add('wrong-issuer', { data: signedData([cert], [changed(signer, 21)]) }, certificateError, pass);
    add('missing-signer', { data: signedData([cert], []) }, signatureError, signerCountError);
    add('two-signers', { data: signedData([cert], [signer, signer]) }, signerCountError);
    add('two-unmatched', { data: signedData([cert], [changed(signer, 49), signer]) }, signatureError, signerCountError);
    // The certificate must be an X.509 structure, and the SignerInfo must
    // have the corresponding issuer and serial or SubjectKeyIdentifier.
    add('malformed-certificate', { data: signedData([der(0x30)]) }, certificateError, signatureError);
    add('malformed-signer', { data: signedData([cert], [der(0x30)]) }, signatureError, pass);
    add('external-certificate-only', { data: signedData([]), after: ' /Cert ' + hex(cert) }, certificateError);
    add('signature-bytes-only', { data: changed(cms, cms.length - 1) }, pass);
    const ski = cert.subarray(244, 264);
    const skiHeader = Buffer.from(header);
    skiHeader[2] = 3;
    const skiInfo = der(0x30, Buffer.from([2, 1, 3]), der(0x80, ski), signer.subarray(50));
    add('subject-key-id', { data: signedData([cert], [skiInfo], skiHeader) }, pass);
    add('wrong-key-id', { data: signedData([cert], [changed(skiInfo, 9)], skiHeader) }, certificateError, pass);
    add('empty', { contents: '<>' }, signatureError);
    add('random-data', { contents: '<03050301>' }, signatureError);
    add('unsupported-tag', { contents: '<30047F010299>' }, results('pass', 'unknown', 'unknown'), signatureError);
    add('truncated', { data: cms.subarray(0, -1) }, signatureError);
    add('wrong-content-type', { data: changed(cms, 14) }, signatureError);
    add('wrong-outer-tag', { data: changed(cms, 0) }, signatureError);
    add('indefinite', { data: Buffer.concat([Buffer.from([48, 128]), cms.subarray(4), Buffer.alloc(2)]) }, signatureError, pass);
    add('nonminimal-length', { data: Buffer.concat([Buffer.from([48, 131, 0]), cms.subarray(2)]) }, signatureError);
    add('missing-contents', { contents: null, byteRange: '[0 12 14 100]' }, allFail, rangeOnly('fail'), [1, 0, 0]);
    add('wrong-contents-type', { contents: '12345' }, allFail, rangeOnly('fail'), [1, 0, 0]);
    add('unresolved-contents', { contents: '99 0 R' }, allOpen, rangeOnly('pass'), [1, 0, 0]);
    add('indirect-contents', { contents: '13 0 R', objects: [[13, hex(cms)]], exclude: hex(cms) }, allOpen, rangeError);

    add('literal', { contents: '(' + [...cms].map(byte => '\\' + byte.toString(8).padStart(3, '0')).join('') + ')' }, pass);
    add('hex-whitespace', { contents: hex(cms).replace(/(.{60})/g, '$1 \n') }, pass);
    add('escaped-key', { key: '/Cont#65nts' }, pass);
    add('nested-decoy', { extra: '/Other << /Contents <0102> >> /Reason (ignored /Contents <0304>) ' }, pass);
    add('comment-decoy', { extra: '% /Contents <0102>\n' }, pass);
    add('wrong-gap', { after: ' /Other << /Contents <0102> >>', exclude: '<0102>' }, rangeError);
    add('direct-dictionary', { direct: true }, pass, rangeError);
    add('indirect-range', { byteRange: '13 0 R', objects: [[13, '[0 10 14 20]']] }, rangeOpen, rangeError);
    add('odd-length', { ranges: (...args) => [...whole(...args), 1] }, rangeError, pass);
    add('nonzero-start', { ranges: (a, b, n) => [1, a - 1, b, n - b] }, rangeError);
    add('negative', { ranges: (a, b, n) => [-1, a + 1, b, n - b] }, rangeError);
    add('real-integer', { ranges: (a, b, n) => [0, a + '.0', b, n - b] }, rangeError, pass);
    add('fraction', { ranges: (a, b, n) => [0, a + 0.1, b, n - b] }, rangeError, pass);
    add('overlap', { ranges: (a, b, n) => [0, a, a - 1, n - a + 1] }, rangeError);
    add('overrun', { ranges: (a, b, n) => [0, a, b, n - b + 1] }, rangeError);
    add('before-eof', { ranges: (a, b, n) => [0, a, b, n - b - 12] }, rangeError);
    add('whole-file', { ranges: (a, b, n) => [0, a, a, n - a] }, rangeError);
    add('missing-eol', { ranges: (a, b, n) => [0, a, b, n - b - 1] }, rangeError);
    add('gap-start-early', { ranges: (a, b, n) => [0, a - 1, b, n - b] }, rangeError);
    add('gap-end-late', { ranges: (a, b, n) => [0, a, b + 1, n - b - 1] }, rangeError);
    add('gap-start-late', { ranges: (a, b, n) => [0, a + 1, b, n - b] }, rangeError);
    add('gap-end-early', { ranges: (a, b, n) => [0, a, b - 1, n - b + 1] }, rangeError);
    add('split', { ranges: (a, b, n) => [0, 25, 25, a - 25, b, n - b] }, pass, rangeError);
    add('additional-gap', { ranges: (a, b, n) => [0, 25, 26, a - 26, b, n - b] }, rangeError);
    add('reversed', { ranges: (a, b, n) => [b, n - b, 0, a] }, rangeError);

    add('later-revision', appendPdfRevision(control, new Map([[13, '(later)']])), pass);
    add('two-revisions', { previous: control }, pass, pass, [2, 2, 2]);
    add('later-revision-uncovered', { previous: control, ranges: (a, b, n) => [0, a, b, n - b - 8] }, rangeError, rangeError, [2, 2, 2]);
    add('first-bad-range', { previous: fixture(xml, { byteRange: '[0 12 14 20]' }) }, rangeError, rangeError, [2, 2, 2]);
    add('second-bad-range', { previous: control, byteRange: '[0 12 14 20]' }, rangeError, rangeError, [2, 2, 2]);
    add('first-bad-signer', { previous: fixture(xml, { contents: '<>' }) }, signatureError, signatureError, [2, 2, 2]);
    add('second-bad-signer', { previous: control, contents: '<>' }, signatureError, signatureError, [2, 2, 2]);
    return cases;
}

// veraPDF 1.30.2 aborts before producing a normal report for these cases.
// Keep them in the Node/browser suite, separate from the rule comparison.
export function makePdfaSignatureExceptionCases(xml) {
    return [
        ['missing-range', null, rangeError],
        ['invalid-range', '(not a byte range)', rangeError],
        ['unresolved-range', '99 0 R', rangeOpen],
        ['short-array', '[0 10]', rangeError],
    ].map(([label, byteRange, expect]) => ({
        name: 'signature-rules-' + label + '.pdf', bytes: fixture(xml, { byteRange }),
        profile: '3u', comparisonProfile: '3u', expect,
    }));
}
