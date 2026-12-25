import { makePdfaDocumentFixture } from './pdfa-document-cases.mjs';
import { makePdfaTransparencyFixture } from './pdfa-transparency-cases.mjs';

export function makePdfaPermissionsGraphicsCases(xml) {
    const cases = [];
    const perms = '6.1.12-1', references = '6.1.12-2';
    const signature = ref => `<< /Type /Sig /Reference ${ref} >>`;
    // Structural fixtures only. The empty signature value is not a certificate.
    const byteRange = '[0 0000000000 0000000000 0000000000]';
    const fieldSignature = ref => `<< /Type /Sig /Reference ${ref} /ByteRange ${byteRange} /Contents <> >>`;
    const sigRef = extra => `<< /Type /SigRef /TransformMethod /DocMDP ${extra} >>`;
    const permitted = '[ ' + sigRef('') + ' ]';
    const doc = (name, value, expect, extraObjects = [], catalog = '') => {
        const bytes = makePdfaDocumentFixture(xml, {
            catalogExtra: '/Perms ' + value + ' ' + catalog, extraObjects,
        });
        const offset = bytes.indexOf(byteRange);
        if (offset >= 0) {
            const start = bytes.indexOf('<>', offset);
            const fields = [start, start + 2, bytes.length - start - 2].map(n => String(n).padStart(10, '0'));
            bytes.write('[0 ' + fields.join(' ') + ']', offset, 'ascii');
            expect = { ...expect, '6.4.3-1': ['field-without-mdp', 'additional-field'].includes(name) ? 'unknown' : 'pass',
                '6.4.3-2': 'fail', '6.4.3-3': 'fail' };
        }
        cases.push({ name: 'perms-' + name, expect, bytes });
    };
    doc('absent', 'null', { [perms]: 'not-applicable', [references]: 'not-applicable' });
    doc('usage-rights', '<< /UR3 << >> >>', { [perms]: 'pass', [references]: 'not-applicable' });
    doc('legacy-ur', '<< /UR << >> >>', { [perms]: 'fail' });
    doc('escaped-name', '<< /D#6fcMDP ' + signature(permitted) + ' /UR3 << >> >>',
        { [perms]: 'pass', [references]: 'pass' });
    doc('unknown-key', '<< /Other false >>', { [perms]: 'fail' });
    doc('unreadable', '99 0 R', { [perms]: 'unknown', [references]: 'unknown' });
    doc('unresolved-reference', '<< /DocMDP ' + signature('[99 0 R]') + ' >>', { [references]: 'unknown' });
    doc('wrong-container', '<< /DocMDP ' + signature('<< >>') + ' >>', { [references]: 'unknown' });
    doc('null-key', '<< /Other null /DocMDP null >>', { [perms]: 'pass', [references]: 'not-applicable' });
    for (const key of ['DigestMethod', 'DigestValue', 'DigestLocation']) {
        const bad = sigRef('/' + key + ' ' + ({ DigestMethod: '/SHA256', DigestValue: '(abc)', DigestLocation: '[1 2]' })[key]);
        doc(key, '11 0 R', { [perms]: 'pass', [references]: 'fail' }, [
            [11, '<< /DocMDP 12 0 R >>'], [12, fieldSignature('13 0 R')], [13, '[' + sigRef('') + ' 14 0 R]'], [14, bad],
            [15, '<< /FT /Sig /T (certification) /V 12 0 R >>'],
        ], '/AcroForm << /Fields [15 0 R] >>');
    }
    const field = [[11, '<< /FT /Sig /T (parent) /Kids [12 0 R] >>'],
        [12, '<< /T (child) /Parent 11 0 R /V 13 0 R >>'], [13, fieldSignature('[' + sigRef('/DigestMethod /SHA256') + ']')]];
    const acroForm = '/AcroForm << /Fields [11 0 R] >>';
    doc('field-without-mdp', '<< /UR3 << >> >>', { [references]: 'not-applicable' }, field, acroForm);
    doc('additional-field', '<< /DocMDP ' + signature(permitted) + ' >>', { [references]: 'fail' }, field, acroForm);
    doc('bad-after-unreadable', '<< /DocMDP ' + signature('[99 0 R ' + sigRef('/DigestValue (abc)') + ']') + ' >>',
        { [references]: 'fail' });

    const state = (name, graphicsState, expect, options) => cases.push({
        name: 'state-' + name, expect, bytes: makePdfaTransparencyFixture(xml, { graphicsState, ...options }),
    });
    const [tr, tr2, htp, type, named, transfer] = Array.from({ length: 6 }, (_, index) => '6.2.5-' + (index + 1));
    const intent = '6.2.6-1';
    const raster = (extra = '') => `<< /HalftoneType 1 /Frequency 60 /Angle 45 /SpotFunction /Round ${extra} >>`;
    const ink = raster('/TransferFunction /Identity');
    const group = entries => '/HT << /HalftoneType 5 /Default ' + raster() + ' ' + entries + ' >>';
    state('defaults', '/TR2 /Default /HT /Default', { [tr]: 'pass', [tr2]: 'pass', [htp]: 'pass', [type]: 'not-applicable' });
    state('no-transfer', '/TR /Identity', { [tr]: 'fail' });
    state('no-nested-transfer-confusion', '/SMask << /S /Alpha /G 12 0 R /TR /Identity >>', { [tr]: 'pass' },
        { maskGroup: true, pageGroup: true });
    state('tr2-identity', '/TR2 /Identity', { [tr2]: 'fail' });
    state('tr2-unreadable', '/TR2 99 0 R', { [tr2]: 'unknown' });
    state('htp', '/HTP [0 0]', { [htp]: 'fail' });
    state('unused', '/TR /Identity /HTP [1 2] /RI /Other', { [tr]: 'not-applicable', [htp]: 'not-applicable',
        [intent]: 'not-applicable' }, { content: 'q Q' });
    state('used-form', '', { [tr]: 'fail' }, { form: { graphicsState: '/TR /Identity' } });
    state('type1', '/HT ' + raster(), { [type]: 'pass', [named]: 'pass', [transfer]: 'pass' });
    state('bad-type', '/HT << /HalftoneType 6 >>', { [type]: 'fail' });
    state('no-type', '/HT << >>', { [type]: 'fail' });
    state('named', '/HT ' + raster('/HalftoneName (name)'), { [named]: 'fail' });
    state('unreadable-raster', '/HT 99 0 R', { [type]: 'unknown', [transfer]: 'unknown' });
    state('standalone-transfer', '/HT ' + ink, { [transfer]: 'fail' });
    state('type5', group('/Cyan ' + raster() + ' /Spot ' + ink), { [type]: 'pass', [transfer]: 'pass' });
    state('type5-process', group('/Magenta ' + ink), { [transfer]: 'fail' });
    state('type5-spot', group('/Spot ' + raster()), { [transfer]: 'fail' });
    state('type5-indirect', group('/Cyan 13 0 R'), { [named]: 'fail' },
        { maskDictionary: '/HalftoneType 1 /HalftoneName (named)' });
    state('type5-default-exempt', '/HT << /HalftoneType 5 /Default ' + ink + ' >>', { [transfer]: 'pass' });
    state('type5-cycle', '/HT 13 0 R', { [type]: 'unknown', [transfer]: 'unknown' },
        { maskDictionary: '/HalftoneType 5 /Default 13 0 R' });
    for (const name of ['Saturation', 'RelativeColorimetric', 'AbsoluteColorimetric', 'Perceptual']) {
        state(name, '/RI /' + name, { [intent]: 'pass' }, { content: '/GS gs /' + name + ' ri' });
    }
    state('bad-ri', '/RI /Relative', { [intent]: 'fail' });
    state('bad-ri-operator', '', { [intent]: 'fail' }, { content: '/Other ri /Perceptual ri' });
    state('ri-unresolved', '/RI 99 0 R', { [intent]: 'unknown' });
    return cases;
}
