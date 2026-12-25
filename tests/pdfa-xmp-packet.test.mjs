import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectXmpPacketHeaders } from '../src/pdfa-xmp-packet.mjs';
import { inspectXmpBytes, inspectXmpSerialization } from '../src/pdfa-xml.mjs';
import { xmpFor } from './pdf-fixtures.mjs';

const rdf = '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>';
const head = attributes => `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"${attributes}?>`;
const footer = '<?xpacket end="w"?>';
const encode = text => new TextEncoder().encode(text);
const packet = (text, path = '/Root/Metadata') => ({ path, bytes: encode(text) });
const states = (packets, complete = true) => inspectXmpPacketHeaders(packets, complete).map(({ status }) => status);

test('XMP header rules recognize each forbidden pseudo-attribute independently', () => {
    assert.deepEqual(states([packet(head(' bytes="1024"') + rdf + footer)]), ['fail', 'pass']);
    assert.deepEqual(states([packet(head(" encoding = 'UTF-8'") + rdf + footer)]), ['pass', 'fail']);
    const checks = inspectXmpPacketHeaders([
        packet(head(' bytes=""') + rdf + footer, '/Root/Pages/Kids[0]/Metadata'),
        packet(head(' encoding=""') + rdf + footer),
    ], true);
    assert.deepEqual(checks.map(({ id, status, location }) => [id, status, location]), [
        ['6.6.2.1-2', 'fail', '/Root/Pages/Kids[0]/Metadata'],
        ['6.6.2.1-3', 'fail', '/Root/Metadata'],
    ]);
});

test('XMP header scanning distinguishes the prolog PI from XML and attribute values', () => {
    const pi = head(' bytes="1024" encoding="UTF-8"');
    const ordinaryXml = '<?xml version="1.0" encoding="UTF-8"?>' + rdf;
    const samples = [
        rdf, ordinaryXml, head('') + rdf + footer,
        '<!-- ' + pi + ' -->' + rdf,
        pi.replace('<?xpacket', '<?xpacketExtra') + rdf,
        head('') + rdf + '<?xpacket end="w" bytes="12" encoding="UTF-16"?>',
        head(' unrelated:bytes="2" foobar=\'bytes="1024" encoding="UTF-8"\' Bytes="3"') + rdf + footer,
        `<other><![CDATA[${pi}]]>${pi}</other>`,
    ];
    for (const text of samples) assert.deepEqual(states([packet(text)]), ['pass', 'pass']);
    assert.deepEqual(states([packet(' <!-- Metadata --> <?other pi?> ' + pi + rdf + footer)]), ['fail', 'fail']);
});

test('XMP packet header scanning recognizes UTF-8 BOM and UTF-16 in both byte orders', () => {
    const text = head(' bytes="1024"') + rdf + footer;
    const utf16 = Buffer.from('\uFEFF' + text, 'utf16le');
    for (const bytes of [encode('\uFEFF' + text), utf16, Buffer.from(utf16).swap16()]) {
        assert.deepEqual(states([{ path: '/Root/Metadata', bytes }]), ['fail', 'pass']);
    }
});

test('Incomplete metadata and malformed or truncated prologs cannot create a pass', () => {
    assert.deepEqual(states([]), ['not-applicable', 'not-applicable']);
    assert.deepEqual(states([], false), ['unknown', 'unknown']);
    assert.deepEqual(states([packet(rdf)], false), ['unknown', 'unknown']);
    for (const text of ['', '<!-- missing close', '<?xpacket bytes="12"', '<?xpacket bytes=12?>' + rdf,
        '<!DOCTYPE rdf:RDF SYSTEM "file:///does-not-exist">' + rdf, ' '.repeat(64 * 1024) + rdf]) {
        assert.deepEqual(states([packet(text)]), ['unknown', 'unknown']);
    }
    const uncertain = { path: '/Root/Pages/Metadata', bytes: null };
    const bad = packet(head(' bytes="12"') + rdf);
    assert.deepEqual(states([uncertain, bad], false), ['fail', 'unknown']);
    assert.deepEqual(states([bad, uncertain]), ['fail', 'unknown']);
});

test('XMP serialization keeps DTDs open and reads harmless comments', async () => {
    const check = async text => (await inspectXmpSerialization({ packets: [packet(text)], complete: true })).map(rule => rule.status);
    assert.deepEqual(await check('<!DOCTYPE rdf:RDF SYSTEM "file:///does-not-exist">' + rdf), ['unknown', 'unknown']);
    assert.deepEqual(await check('<!-- <!DOCTYPE fake> -->' + rdf), ['pass', 'pass']);
    assert.deepEqual(await check('<?xml version="1.1" encoding="UTF-8"?>' + rdf), ['fail', 'unknown']);
});

test('XMP serialization distinguishes UTF-16 byte signatures and XML declarations', async () => {
    const check = async (text, bytes = Buffer.from(text, 'utf16le')) =>
        (await inspectXmpSerialization({ packets: [{ path: '/Root/Metadata', bytes }], complete: true })).map(rule => rule.status);
    assert.deepEqual(await check('\uFEFF<?xml version="1.0" encoding="UTF-16"?>' + rdf), ['pass', 'fail']);
    assert.deepEqual(await check('<?xml version="1.0" encoding="UTF-16"?>' + rdf), ['fail', 'fail']);
    assert.deepEqual(await check('\uFEFF<?xml version="1.0" encoding="UTF-8"?>' + rdf), ['fail', 'fail']);
});

test('Malformed XML and conflicting RDF subjects do not imply an invalid UTF-8 byte sequence', async () => {
    const description = '<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="Büro"/>';
    const valid = rdf.replace('/>', '>' + description + '</rdf:RDF>');
    for (const xml of [valid.replace('</rdf:RDF>', ''), valid.replace('rdf:about=""', 'rdf:about="" rdf:nodeID="subject"')]) {
        const page = packet(head('') + xml + footer, '/Page/Metadata');
        const [serialization, encoding] = await inspectXmpSerialization({ packets: [packet(valid), page], complete: true });
        assert.equal(serialization.status, 'fail');
        assert.equal(encoding.status, 'unknown');
        assert.equal(encoding.location, page.path);
        assert.match(encoding.detail, /Bytes dieses Pakets sind gültiges UTF-8/);
    }
});

test('An actual UTF-8 failure takes precedence over an invalid XMP structure in another stream', async () => {
    const malformed = packet('<broken>', '/Page/Metadata');
    const invalid = { path: '/Form/Metadata', bytes: Uint8Array.of(0xc3, 0x28) };
    for (const packets of [[malformed, invalid], [invalid, malformed]]) {
        const [, encoding] = await inspectXmpSerialization({ packets, complete: true });
        assert.equal(encoding.status, 'fail');
        assert.equal(encoding.location, invalid.path);
        assert.match(encoding.detail, /unzulässige Bytefolge/);
    }
});

const idFields = 'xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="3" pdfaid:conformance="B"';
const idGraph = rdf.replace('/>', '><rdf:Description rdf:about="" ' + idFields + '/></rdf:RDF>');
const extensionGraph = xmpFor().replace(idFields, '').match(/<rdf:RDF.*<\/rdf:RDF>/s)[0];
const wrap = (...graphs) => '<x:xmpmeta xmlns:x="adobe:ns:meta/">' + graphs.join('\n') + '</x:xmpmeta>';
const serialization = async text => (await inspectXmpSerialization({ packets: [packet(text)], complete: true })).map(rule => rule.status);

test('Disjoint RDF graphs for the same document meet the XMP 2005 serialization requirements', async () => {
    for (const text of [wrap(idGraph, extensionGraph), wrap(extensionGraph, idGraph)]) {
        assert.deepEqual(await serialization(text), ['pass', 'pass']);
        const { checks, counts } = await inspectXmpBytes(encode(text), '3b');
        assert.deepEqual(counts, { schemas: 1, properties: 4, valueTypes: 0, fields: 0 });
        assert.ok(checks.every(c => ['pass', 'not-applicable'].includes(c.status)));
        for (const id of ['6.6.4-2', '6.6.4-3', '6.6.2.3.1-1', '6.6.2.3.1-2', '6.6.2.3.3-1']) {
            assert.equal(checks.find(c => c.id === id).status, 'pass', id);
        }
    }
});

test('A later RDF graph cannot hide broken RDF syntax, a wrong PDF/A part or an invalid extension', async () => {
    const invalid = extensionGraph.replace('parseType="Resource"', 'parseType="Bogus"');
    for (const text of [wrap(idGraph, invalid), wrap(invalid, idGraph)]) {
        assert.deepEqual(await serialization(text), ['fail', 'unknown']);
    }
    const wrongPart = idGraph.replace('part="3"', 'part="2"');
    const wrongCategory = extensionGraph.replace('>external<', '>none<');
    const { checks } = await inspectXmpBytes(encode(wrap(wrongPart, wrongCategory)), '3b');
    for (const id of ['6.6.4-2', '6.6.2.3.3-9']) assert.equal(checks.find(c => c.id === id).status, 'fail', id);
    assert.match(checks.find(c => c.id === '6.6.2.3.3-9').location, /rdf:RDF\[2\]/);
});

test('RDF graphs cannot lend one another identifiers, extension schemas or subject identities', async () => {
    const splitExtension = extensionGraph.replace('</rdf:Description>', '</rdf:Description></rdf:RDF>' + rdf.replace('/>', '>'));
    // Two different subjects within one graph violate XMP 2005 p. 29.
    const mixed = wrap(idGraph, extensionGraph.replace('rdf:about=""', 'rdf:about="urn:other"'));
    assert.deepEqual(await serialization(mixed), ['fail', 'unknown']);
    assert.ok((await inspectXmpBytes(encode(mixed), '3b')).checks.every(c => c.status === 'unknown'));
    const typed = (graph, type) => graph.replace('rdf:about=""', 'rdf:about="" rdf:type="urn:test:' + type + '"');
    const nested = rdf.replace('/>', '><rdf:Description rdf:about="" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/">' +
        '<xmpMM:DerivedFrom><rdf:Description rdf:about="" ' + idFields.replace('part="3"', 'part="2"') +
        '/></xmpMM:DerivedFrom></rdf:Description></rdf:RDF>');
    for (const text of [
        wrap(typed(idGraph, 'A'), typed(extensionGraph, 'B')),
        wrap(idGraph, nested), wrap(nested, idGraph),
        wrap(idGraph, idGraph), wrap(idGraph, extensionGraph, extensionGraph),
        wrap(idGraph.replace(' pdfaid:part="3"', ''), idGraph.replace(' pdfaid:conformance="B"', '')),
        wrap(idGraph, splitExtension),
        wrap(idGraph, extensionGraph.replaceAll('rdf:about=""', 'rdf:about="urn:other"')),
        wrap(idGraph, extensionGraph.replace('rdf:about=""', '')),
        wrap(idGraph, extensionGraph.replace('rdf:about=""', 'rdf:about="" xml:base="https://example.org/"')),
        wrap(idGraph, '<other/>', extensionGraph),
    ]) {
        assert.equal((await serialization(text))[0], 'unknown');
        const { checks } = await inspectXmpBytes(encode(text), '3b');
        assert.ok(checks.every(c => c.status === 'unknown'));
    }
});

test('Sibling graphs share one RDF inspection budget', async () => {
    const text = wrap(idGraph, rdf.repeat(8192));
    assert.deepEqual(await serialization(text), ['unknown', 'unknown']);
    const { checks } = await inspectXmpBytes(encode(text), '3b');
    assert.ok(checks.every(c => c.status === 'unknown'));
});
