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
    // Keep object 9 byte-identical across each pair. A second resource
    // name makes the object discoverable to veraPDF 1.30.2.
    const alias = '/XObject << /Alias 9 0 R >>';
    const image = '/Type /XObject /Subtype /Image ';
    const samples = '/ColorSpace /DeviceGray /Height 1 /Width 1 /BitsPerComponent 8';
    const thumb = stream('A', image + samples + ' /AF [4 0 R]');
    const thumbnail = (value, names = '') => [[3, page(names, '8 0 R', '/Thumb 9 0 R')], [9, value]];
    add('thumbnail', 'pass', 'q Q', { vera: 'fail', entries: thumbnail(thumb) });
    add('thumbnail-alias', 'pass', 'q Q', { entries: thumbnail(thumb, alias) });
    add('thumbnail-implicit', 'pass', 'q Q', { vera: 'fail',
        entries: thumbnail(stream('A', samples + ' /AF [4 0 R]')) });
    add('thumbnail-no-af', 'fail', 'q Q', { entries: thumbnail(stream('A', image + samples)) });
    add('thumbnail-wrong-type', 'unknown', 'q Q', { vera: 'skip',
        entries: thumbnail(stream('q Q', form + ' /AF [4 0 R]')) });
    add('thumbnail-unresolved', 'unknown', 'q Q', { vera: 'skip',
        entries: [[3, page('', '8 0 R', '/Thumb 80 0 R')]] });
    add('thumbnail-unreachable', 'unknown', 'q Q', { vera: 'skip', entries: [[9, thumb]] });

    const paint = 'q /G gs 0 0 1 1 re f Q';
    const state = '/ExtGState << /G << /SMask << /S /Luminosity /G 9 0 R >> >> >>';
    const group = form + ' /Group << /S /Transparency /CS /DeviceGray >> ';
    const local = '/Resources << ' + properties + ' >>';
    const direct = '/Resources << >> /AF [4 0 R]';
    for (const useMarked of [false, true]) {
        const label = useMarked ? 'mask-marked' : 'mask';
        const entries = [[9, stream(useMarked ? marked : 'q Q', group + (useMarked ? local : direct))]];
        add(label, 'pass', paint, { vera: 'fail', resources: state, entries });
        add(label + '-alias', 'pass', paint, { vera: useMarked ? 'fail' : 'pass', resources: state + ' ' + alias, entries });
        add(label + '-do', 'pass', paint + ' /Alias Do', { resources: state + ' ' + alias, entries });
        add(label + '-unused', 'unknown', 'q Q', { vera: 'skip', resources: state, entries });
    }
    add('mask-marked-painted', 'pass', paint, { vera: 'fail', resources: state,
        entries: [[9, stream('/AF /Invoice BDC 0 0 1 1 re f EMC', group + local)]] });
    add('mask-alpha', 'pass', paint, { vera: 'fail', resources: state.replace('Luminosity', 'Alpha'),
        entries: [[9, stream('q Q', group.replace(' /CS /DeviceGray', '') + direct)]] });
    add('mask-no-group', 'unknown', paint, { vera: 'skip', resources: state, entries: [[9, stream('q Q', form + ' ' + direct)]] });
    add('mask-dictionary', 'fail', paint, { resources: state.replace('/G 9 0 R', '/G 9 0 R /AF [4 0 R]'),
        entries: [[9, stream('q Q', group + '/Resources << >>')]] });
    add('mask-wrong-spec', 'fail', paint, { resources: state,
        entries: [[9, stream('q Q', group + direct.replace('4 0 R', '10 0 R'))], [10, second]] });
    add('mask-marked-unbalanced', 'unknown', paint, { vera: 'skip', resources: state,
        entries: [[9, stream('/AF /Invoice BDC q Q', group + local)]] });
    // The original mask controls independently violate device colour and
    // transparency rules. Isolate the association with calibrated page and
    // group colours and an actual painted rectangle inside the mask.
    const gray = '[/CalGray << /WhitePoint [0.95047 1 1.08883] >>]';
    const defaults = '/ColorSpace << /DefaultGray ' + gray + ' >>';
    const blending = '/Group << /S /Transparency /I true /CS ' + gray + ' >>';
    for (const useMarked of [false, true]) {
        const label = useMarked ? 'mask-calibrated-marked' : 'mask-calibrated';
        const fields = useMarked ? properties : '';
        const keys = form + ' ' + blending + ' /Resources << ' + defaults + ' ' + fields + ' >>' +
            (useMarked ? '' : ' /AF [4 0 R]');
        const body = useMarked ? '/AF /Invoice BDC 0 0 1 1 re f EMC' : '0 0 1 1 re f';
        const obj = stream(body, keys);
        for (const invoke of [false, true]) {
            const names = state + ' ' + defaults + (invoke ? ' ' + alias : '');
            add(label + (invoke ? '-do' : ''), 'pass', paint + (invoke ? ' /Alias Do' : ''), {
                vera: invoke ? 'pass' : 'fail',
                entries: [[3, page(names, '8 0 R', blending)], [9, obj]],
            });
        }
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
