import { deflateSync } from 'node:zlib';
import { appendPdfRevision, makeHybridPdf } from './pdf-fixtures.mjs';

function stream(text, keys = '', compress = false) {
    let bytes = Buffer.from(text, 'latin1');
    if (compress) {
        bytes = deflateSync(bytes);
        keys += ' /Filter /FlateDecode';
    }
    return `<< ${keys} /Length ${bytes.length} >>\nstream\n${bytes.toString('latin1')}\nendstream`;
}

// Keep the invoice, embedded stream and file name identical across cases.
// Only the association paths and the active file specifications change.
export function makePdfaAssociatedFilesCases(xml) {
    const source = makeHybridPdf(xml, { missingAF: true });
    const page = (resources, contents = '8 0 R', extra = '') =>
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] ${resources === null ? '' : '/Resources << ' + resources + ' >>'}
        /Contents ${contents} ${extra} >>`;
    const catalog = extra => `<< /Type /Catalog /Pages 2 0 R /Metadata 6 0 R /Names << /EmbeddedFiles 7 0 R >> ${extra} >>`;
    const second = '<< /Type /Filespec /F (factur-x.xml) /UF (factur-x.xml) /AFRelationship /Alternative /EF << /F 5 0 R /UF 5 0 R >> >>';
    const properties = '/Properties << /Invoice [4 0 R] >>';
    const marked = '/AF /Invoice BDC q Q EMC';
    const form = '/Type /XObject /Subtype /Form /BBox [0 0 10 10]';
    const rows = [];
    function add(label, status, content, { resources = properties, entries = [], vera = status, expect = {} } = {}) {
        const objects = new Map([[3, page(resources)], [8, stream(content)], ...entries]);
        rows.push({ name: 'af-' + label + '.pdf', bytes: appendPdfRevision(source, objects),
            expect: { '6.8-4': status, ...expect }, vera });
    }
    add('plain-page', 'fail', 'q 0 0 m 1 1 l S Q', { resources: '' });
    add('empty-form', 'fail', '/Chart <<>> BDC q Q EMC', {
        entries: [[1, catalog('/AcroForm 9 0 R')], [9, '<< /Fields 10 0 R /DR << /Font << >> >> >>'], [10, '[]']],
    });
    add('named', 'pass', marked, { expect: { '6.2.2-2': 'pass' } });
    add('indirect', 'pass', '/P BMC /A#46 /Invo#69ce BDC q Q EMC EMC', {
        resources: '/Properties 9 0 R', entries: [[9, '<< /Invoice 10 0 R >>'], [10, '[4 0 R]']],
    });
    add('split', 'fail', '', { entries: [[3, page(properties, '[8 0 R 9 0 R]')],
        [8, stream('/AF /Inv', '', true)], [9, stream('oice BDC q Q EMC', '', true)]] });
    add('split-operator', 'fail', '', { entries: [[3, page(properties, '[8 0 R 9 0 R]')],
        [8, stream('/AF /Invoice B', '', true)], [9, stream('DC q Q EMC', '', true)]] });
    add('between-tokens', 'pass', '', { entries: [[3, page(properties, '[8 0 R 9 0 R]')],
        [8, stream('/AF /Invoice BDC\n', '', true)], [9, stream('q Q EMC', '', true)]] });
    add('same-page-twice', 'pass', marked + '\n' + marked);
    add('inherited', 'pass', marked, { entries: [
        [2, `<< /Type /Pages /Count 1 /Kids [3 0 R] /Resources << ${properties} >> >>`],
        [3, page(null)]], expect: { '6.2.2-2': 'fail' } });
    add('form-xobject', 'pass', '/A Do', { resources: '/XObject << /A 9 0 R >>',
        entries: [[9, stream(marked, form + ' /Resources << ' + properties + ' >>')]] });
    add('form-no-link', 'fail', '/A Do', { resources: '/XObject << /A 9 0 R >>',
        entries: [[9, stream('q Q', form + ' /Resources << >>')]] });
    add('form-direct-spec', 'fail', '/A Do', { resources: '/XObject << /A 9 0 R >>', expect: { 'PDF-EMBEDDED-FILE': 'fail' },
        entries: [[9, stream('q Q', form + ' /Resources << >> /AF [4 0 R ' + second + ']')]] });
    add('thumbnail', 'unknown', 'q Q', { vera: 'fail', entries: [[3, page('', '8 0 R', '/Thumb 9 0 R')],
        [9, stream('A', '/Type /XObject /Subtype /Image /ColorSpace /DeviceGray /Height 1 /Width 1 /BitsPerComponent 8 /AF [4 0 R]')]] });
    for (const useMarked of [false, true]) {
        add(useMarked ? 'mask-marked' : 'mask', 'unknown', 'q /G gs 0 0 1 1 re f Q', { vera: 'fail',
            resources: '/ExtGState << /G << /SMask << /S /Luminosity /G 9 0 R >> >> >>',
            entries: [[9, stream(useMarked ? marked : 'q Q', form + ' /Group << /S /Transparency /CS /DeviceGray >> ' +
                (useMarked ? '/Resources << ' + properties + ' >>' : '/Resources << >> /AF [4 0 R]'))]],
        });
    }
    add('type3', 'unknown', 'BT /F 10 Tf (A) Tj ET', { vera: 'skip', resources: '/Font << /F 9 0 R >>',
        entries: [[9, '<< /Type /Font /Subtype /Type3 /FontBBox [0 0 1000 1000] /FontMatrix [.001 0 0 .001 0 0] ' +
            '/FirstChar 65 /LastChar 65 /Widths [1000] /Encoding << /Differences [65 /A] >> ' +
            '/CharProcs << /A 10 0 R >> /Resources << ' + properties + ' >> >>'], [10, stream('1000 0 d0 ' + marked)]] });
    add('unused-property', 'fail', 'q Q');
    add('other-tag', 'fail', '/Span /Invoice BDC q Q EMC', { expect: { '6.2.2-2': 'fail' } });
    add('point', 'fail', '/AF /Invoice DP', { expect: { '6.2.2-2': 'fail' } });
    add('mixed-properties', 'pass', marked + ' /Span /Invoice DP', { expect: { '6.2.2-2': 'fail' } });
    add('mixed-properties-reversed', 'pass', '/Span /Invoice DP ' + marked, { expect: { '6.2.2-2': 'fail' } });
    add('literal-and-comment', 'fail', 'BT (' + marked + ') Tj ET\n% ' + marked + '\nq Q');
    add('inline-image-bytes', 'fail', `BI /W ${marked.length} /H 1 /BPC 8 /CS /G ID ${marked} EI`);
    add('wrong-key', 'fail', '/AF /Other BDC q Q EMC');
    add('same-stream-different-spec', 'fail', marked, { entries: [[9, second]],
        resources: '/Properties << /Invoice [9 0 R] >>' });
    add('second-unlisted', 'fail', 'q Q', { entries: [[1, catalog('/AF [4 0 R]')], [9, second]] });
    add('second-on-same-array', 'pass', marked, {
        resources: '/Properties << /Invoice [4 0 R 9 0 R] >>', entries: [[9, second]] });
    add('shared-stream-per-page', 'pass', marked, { entries: [
        [2, '<< /Type /Pages /Count 2 /Kids [3 0 R 10 0 R] >>'], [9, second],
        [10, page('/Properties << /Invoice [9 0 R] >>')]] });
    add('missing-resource-object', 'unknown', marked, { resources: '/Properties 80 0 R', vera: 'skip' });
    add('unreadable-array', 'unknown', marked, { resources: '/Properties << /Invoice 80 0 R >>', vera: 'skip' });
    add('open-sequence', 'unknown', '/AF /Invoice BDC q Q', { vera: 'skip' });
    add('trailing-operand', 'unknown', marked + ' /Dangling', { vera: 'skip' });
    add('unreadable-contents', 'unknown', '', { entries: [[3, page(properties, '[8 0 R 80 0 R]')]], vera: 'skip' });
    add('unsupported-filter', 'unknown', '', { entries: [[8, stream(marked, '/Filter /Unknown')]], vera: 'skip' });
    add('ambiguous-inline-image', 'unknown', 'BI /W 1 /H 1 /F /Unknown ID ' + marked + ' EI', { vera: 'skip' });
    add('unreadable-field', 'unknown', 'q Q', {
        entries: [[1, catalog('/AcroForm << /Fields [80 0 R] >>')]], vera: 'skip' });
    return rows;
}
