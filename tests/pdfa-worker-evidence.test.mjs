import assert from 'node:assert/strict';
import test from 'node:test';
import { assessPdfAFile } from '../src/pdfa-validation.mjs';
import { makePdf } from './pdf-fixtures.mjs';

const bytes = makePdf('<Invoice/>');
const finding = (id, status, extra) => ({ id, status, location: '/Root', detail: 'Worker result.', ...extra });

function read(id, fields, options = {}) {
    const inspection = { version: 1, parser: { recoveryMode: false, xrefSectionsComplete: true },
        trailer: { hasEncrypt: false }, ...fields };
    const report = assessPdfAFile(bytes, { inspection, ...options });
    const matches = report.rules.filter(rule => rule.id === id);
    assert.equal(matches.length, 1, id);
    if (matches[0].status === 'fail') assert.equal(report.status, 'invalid');
    return matches[0];
}

for (const [owner, id, scoped] of [
    ['document', 'PDF-CATALOG'], ['embeddedFiles', '6.8-4'], ['fonts', '6.2.11.5-1'],
    ['colors', '6.2.4.3-3'], ['transparency', '6.2.10-1'], ['xref', '6.1.13-7'],
    ['names', '6.1.8-1'], ['content', '6.2.2-1'], ['document', '6.4.3-1', true],
]) {
    test(owner + ' requires unique, consistent evidence for ' + id, () => {
        const check = checks => read(id, { [owner]: { checks } });
        const pass = finding(id, 'pass', scoped ? { applicability: 'applicable' } : {});
        const fail = { ...pass, status: 'fail', location: '/OffendingObject', detail: 'Verified failure.' };
        assert.equal(check([pass]).status, 'pass');
        for (const checks of [[fail, pass], [pass, fail], [fail, fail], [{ id }, fail, { id }], [fail, null]]) {
            const result = check(checks);
            assert.equal(result.status, 'fail');
            assert.equal(result.location, fail.location);
            assert.equal(result.evidence, fail.detail);
        }
        for (const checks of [
            undefined, null, {}, 'pass', [], [null, 1, {}], [pass, pass], [pass, { id }], [{ id }, pass],
            [pass, { ...fail, detail: ' ' }], [{ ...pass, location: '' }], [{ ...pass, location: 42 }],
            [{ ...pass, detail: {} }], [{ ...pass, detail: ' ' }], [{ ...pass, status: 'constructor' }],
            [{ ...pass, applicability: 'not-applicable' }], [{ ...pass, status: 'unknown' }, pass],
        ]) {
            const result = check(checks);
            assert.equal(result.status, 'unknown', JSON.stringify(checks));
            assert.equal(result.evidence, undefined);
        }
    });
}

test('Only the responsible inspection can attest to names and content operators', () => {
    for (const [id, owner] of [['6.1.8-1', 'content'], ['6.2.2-1', 'names'], ['6.1.10-1', 'xref']]) {
        assert.equal(read(id, { [owner]: { checks: [finding(id, 'pass')] } }).status, 'unknown');
    }
});

test('Scalar and hexadecimal checks require both owners and retain proven violations', () => {
    for (const id of ['6.1.6-1', '6.1.6-2', '6.1.13-1', '6.1.13-2', '6.1.13-3', '6.1.13-4', '6.1.13-5']) {
        const pass = finding(id, 'pass'), fail = finding(id, 'fail');
        const absent = { id, status: 'not-applicable', location: '' };
        const check = (xref, content) => read(id, { xref: { checks: xref }, content: { checks: content } }).status;
        assert.equal(check([pass], [pass]), 'pass');
        assert.equal(check([pass], [absent]), 'pass');
        assert.equal(check([pass], [finding(id, 'unknown')]), 'unknown');
        assert.equal(check([fail], [pass]), 'fail');
        assert.equal(check([pass], [fail]), 'fail');
        for (const bad of [undefined, [], [pass, pass], [pass, { id }]]) {
            assert.equal(check(bad, [pass]), 'unknown');
            assert.equal(check([pass], bad), 'unknown');
            assert.equal(check(bad, [fail]), 'fail');
            assert.equal(check([fail], bad), 'fail');
        }
    }
});

test('Incomplete ID evidence does not establish a valid trailer or a proven PDF defect', () => {
    const entry = { type: 'string', byteLength: 16 };
    const check = entries => read('6.1.3-1', { trailer: { id: { type: 'array', length: 2, entries } } }).status;
    for (const entries of [undefined, {}, new Array(2), [entry], [entry, null], [entry, { ...entry, byteLength: '16' }]]) {
        assert.equal(check(entries), 'unknown');
    }
    assert.equal(check([entry, entry]), 'pass');
    assert.equal(check([entry, { ...entry, byteLength: 0 }]), 'fail');
});

test('Malformed XMP evidence leaves header checks open and preserves a readable failure', () => {
    const check = packets => read('6.6.2.1-2', { metadata: { complete: true, packets } }, { xmpSerialization: {} }).status;
    for (const packets of [undefined, {}, [null], [{ path: '/Metadata' }]]) assert.equal(check(packets), 'unknown');
    assert.equal(check([]), 'not-applicable');
    const packet = { path: '/Metadata', bytes: new TextEncoder().encode('<?xpacket bytes="42"?><x/>') };
    assert.equal(check([packet, null]), 'fail');
});
