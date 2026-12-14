import { makePdfaDocumentFixture } from './pdfa-document-cases.mjs';

const appearanceShape = '6.3.3-2';
const buttonAppearance = '6.3.3-3';
const otherAppearance = '6.3.3-4';
const needAppearances = '6.4.1-3';
const xfa = '6.4.2-1';
const needsRendering = '6.4.2-2';

const appearanceStream = '<< /Type /XObject /Subtype /Form /BBox [0 0 10 10] /Resources << >> /Length 0 >>\n'
    + 'stream\n\nendstream';
const states = '<< /Off 11 0 R /Yes 11 0 R >>';

function widget({
    normal = '11 0 R',
    fieldType = '/Btn',
    parent = '',
    form = '/Fields [10 0 R]',
    extras = [],
} = {}) {
    const field = fieldType ? `/FT ${fieldType}` : '';
    const parentEntry = parent ? `/Parent ${parent}` : '/T (Control)';
    return {
        annotation: `<< /Type /Annot /Subtype /Widget /F 4 /Rect [10 10 20 20] /P 9 0 R ${field} ${parentEntry}`
            + ` /AS /Off /AP << /N ${normal} >> >>`,
        catalogExtra: `/AcroForm << ${form} >>`,
        extraObjects: [[11, appearanceStream], ...extras],
    };
}

function stamp(normal) {
    const appearance = normal ? `<< /N ${normal} >>` : '<< >>';
    return {
        annotation: `<< /Type /Annot /Subtype /Stamp /F 4 /Rect [10 10 20 20] /P 9 0 R /AP ${appearance} >>`,
        extraObjects: [[11, appearanceStream]],
    };
}

function fixture(xml, name, options, expect) {
    return {
        name, file: name, profile: '3u',
        bytes: makePdfaDocumentFixture(xml, { conformance: 'U', ...options }),
        expect,
    };
}

export function makePdfaFormReferenceCases(xml) {
    const cases = [
        ['form-button-states.pdf', widget({ normal: states }),
            { [appearanceShape]: 'pass', [buttonAppearance]: 'pass', [otherAppearance]: 'not-applicable',
                [needAppearances]: 'pass', [xfa]: 'pass' }],
        ['form-button-single-state.pdf', widget({ normal: '<< /Off 11 0 R >>' }), { [buttonAppearance]: 'pass' }],
        ['form-button-appearance-stream.pdf', widget(), { [appearanceShape]: 'pass', [buttonAppearance]: 'fail' }],
        ['form-button-empty-states.pdf', widget({ normal: '<< >>' }), { [buttonAppearance]: 'fail' }],
        ['form-button-inherited-type.pdf', widget({
            normal: '13 0 R', fieldType: '', parent: '12 0 R', form: '/Fields [12 0 R]',
            extras: [[12, '<< /FT /Btn /T (Inherited) /Kids [10 0 R] >>'], [13, states]],
        }), { [buttonAppearance]: 'pass' }],
        ['form-button-inherited-type-stream.pdf', widget({
            fieldType: '', parent: '12 0 R', form: '/Fields [12 0 R]',
            extras: [[12, '<< /FT /Btn /T (Inherited) /Kids [10 0 R] >>']],
        }), { [buttonAppearance]: 'fail' }],
        ['form-text-appearance-stream.pdf', widget({ fieldType: '/Tx', form: '/Fields [10 0 R] /NeedAppearances false' }),
            { [otherAppearance]: 'pass', [needAppearances]: 'pass', [xfa]: 'pass' }],
        ['form-text-appearance-states.pdf', widget({ fieldType: '/Tx', normal: states }), { [otherAppearance]: 'fail' }],
        ['form-stamp-appearance-stream.pdf', stamp('11 0 R'), { [otherAppearance]: 'pass' }],
        ['form-stamp-appearance-states.pdf', stamp(states), { [otherAppearance]: 'fail' }],
        ['form-stamp-missing-normal-appearance.pdf', stamp(null),
            { [appearanceShape]: 'fail', [otherAppearance]: 'not-applicable' }],
        ['form-need-appearances-true.pdf', {
            catalogExtra: '/AcroForm 11 0 R',
            extraObjects: [[11, '<< /Fields [] /NeedAppearances true >>']],
        }, { [needAppearances]: 'fail', [xfa]: 'pass' }],
        ['form-need-appearances-nonboolean.pdf', { catalogExtra: '/AcroForm << /Fields [] /NeedAppearances (false) >>' },
            { [needAppearances]: 'fail' }],
        ['form-xfa.pdf', {
            catalogExtra: '/AcroForm << /Fields [] /XFA 11 0 R >>',
            extraObjects: [[11, '<< /Length 6 >>\nstream\n<xfa/>\nendstream']],
        }, { [needAppearances]: 'pass', [xfa]: 'fail' }],
        ['form-needs-rendering-true.pdf', { catalogExtra: '/NeedsRendering true' }, { [needsRendering]: 'fail' }],
        ['form-needs-rendering-absent.pdf', {}, { [needsRendering]: 'pass' }],
    ];
    return cases.map(([file, options, expect]) => fixture(xml, file, options, expect));
}

export function makePdfaFormCases(xml) {
    const cases = [
        ['false NeedsRendering is prohibited by key presence', { catalogExtra: '/NeedsRendering false' },
            { [needsRendering]: 'fail' }],
        ['null form controls count as absent', {
            catalogExtra: '/NeedsRendering 11 0 R /AcroForm << /Fields [] /NeedAppearances null /XFA 11 0 R >>',
            extraObjects: [[11, 'null']],
        }, { [needAppearances]: 'pass', [xfa]: 'pass', [needsRendering]: 'pass' }],
        ['unresolved form controls remain open', {
            catalogExtra: '/NeedsRendering 98 0 R /AcroForm << /Fields [] /NeedAppearances 99 0 R /XFA 97 0 R >>',
        }, { [needAppearances]: 'unknown', [xfa]: 'unknown', [needsRendering]: 'unknown' }],
        ['unresolved AcroForm leaves both form dictionary rules open', { catalogExtra: '/AcroForm 99 0 R' },
            { [needAppearances]: 'unknown', [xfa]: 'unknown', [needsRendering]: 'pass' }],
        ['absent AcroForm makes its dictionary rules inapplicable', {},
            { [needAppearances]: 'not-applicable', [xfa]: 'not-applicable', [needsRendering]: 'pass' }],
        ['a generic stream is not a Form XObject appearance', widget({
            fieldType: '/Tx', extras: [[11, '<< /Length 0 >>\nstream\n\nendstream']],
        }), { [appearanceShape]: 'pass', [otherAppearance]: 'fail' }],
        ['every state in a button appearance dictionary must be a stream',
            widget({ normal: '<< /Off 11 0 R /Yes 42 >>' }), { [buttonAppearance]: 'fail' }],
        ['unresolved normal appearance remains open', widget({ normal: '99 0 R' }), { [buttonAppearance]: 'unknown' }],
        ['unresolved state stream leaves the button appearance open', widget({ normal: '<< /Off 11 0 R /Yes 99 0 R >>' }),
            { [buttonAppearance]: 'unknown' }],
        ['invalid state is reported even alongside an unresolved state',
            widget({ normal: '<< /Off 99 0 R /Yes 42 >>' }), { [buttonAppearance]: 'fail' }],
        ['cyclic widget parent leaves the effective field type open', widget({
            normal: states, fieldType: '', parent: '12 0 R', form: '/Fields []',
            extras: [[12, '<< /Parent 13 0 R >>'], [13, '<< /Parent 12 0 R >>']],
        }), { [buttonAppearance]: 'unknown', [otherAppearance]: 'unknown' }],
        ['unresolved widget parent leaves the effective field type open', widget({
            normal: states, fieldType: '', parent: '99 0 R', form: '/Fields []',
        }), { [buttonAppearance]: 'unknown', [otherAppearance]: 'unknown' }],
    ];
    return cases.map(([name, options, expect]) => fixture(xml, name, options, expect));
}
