import { makePdfaDocumentFixture } from './pdfa-document-cases.mjs';

const rules = ['6.9-1', '6.9-2', '6.9-4'];
const defaultConfiguration = '<< /Name (Default) /Order [11 0 R] >>';
const alternateConfiguration = '<< /Name (Alternate) /Order [11 0 R] >>';
const withGroups = (configuration, configs = '') => `<< /OCGs [11 0 R] /D ${configuration} ${configs} >>`;

function makeLayerFixture(xml, { properties, objects = [] }) {
    return makePdfaDocumentFixture(xml, {
        conformance: 'U',
        catalogExtra: properties ? `/OCProperties ${properties}` : '',
        extraObjects: properties ? [[11, '<< /Type /OCG /Name (Example layer) >>'], ...objects] : [],
    });
}

export function makePdfaOptionalContentReferenceCases(xml) {
    const cases = [
        ['optional-content-absent.pdf', {}, []],
        ['optional-content-unique-names.pdf', {
            properties: '12 0 R',
            objects: [
                [12, withGroups('13 0 R', '/Configs 14 0 R')],
                [13, '<< /Name 15 0 R /Order [11 0 R] >>'],
                [14, '[16 0 R]'],
                [15, '(Default)'],
                [16, alternateConfiguration],
            ],
        }, []],
        ['optional-content-missing-name.pdf', {
            properties: withGroups('<< /Order [11 0 R] >>'),
        }, ['6.9-1']],
        ['optional-content-empty-name.pdf', {
            properties: withGroups(defaultConfiguration, '/Configs [<< /Name () >>]'),
        }, ['6.9-1']],
        ['optional-content-duplicate-names.pdf', {
            // Same decoded Name in PDFDocEncoding and UTF-16BE.
            properties: withGroups(defaultConfiguration, '/Configs [<< /Name <feff00440065006600610075006c0074> >>]'),
        }, ['6.9-2']],
        ['optional-content-reused-configuration.pdf', {
            properties: withGroups('12 0 R', '/Configs [12 0 R]'),
            objects: [[12, defaultConfiguration]],
        }, ['6.9-2']],
        ['optional-content-default-as.pdf', {
            properties: withGroups('<< /Name (Default) /AS [] >>'),
        }, ['6.9-4']],
        ['optional-content-alternate-as.pdf', {
            properties: withGroups(defaultConfiguration, '/Configs [<< /Name (Alternate) /AS [] >>]'),
        }, ['6.9-4']],
        ['optional-content-null-as.pdf', {
            properties: withGroups('<< /Name (Default) /AS null >>', '/Configs [<< /Name (Alternate) /AS 12 0 R >>]'),
            objects: [[12, 'null']],
        }, ['6.9-4']],
    ];
    return cases.map(([file, options, failures]) => {
        const status = options.properties ? 'pass' : 'not-applicable';
        return {
            name: file,
            file,
            profile: '3u',
            bytes: makeLayerFixture(xml, options),
            expect: Object.fromEntries(rules.map(id => [id, failures.includes(id) ? 'fail' : status])),
        };
    });
}

export function makePdfaOptionalContentCases(xml) {
    const cases = [
        ['unresolved optional-content properties leave the rules open', {
            properties: '99 0 R',
        }, { '6.9-1': 'unknown', '6.9-2': 'unknown', '6.9-4': 'unknown' }],
        ['unresolved alternate optional-content configuration leaves the rules open', {
            properties: withGroups(defaultConfiguration, '/Configs [99 0 R]'),
        }, { '6.9-1': 'unknown', '6.9-2': 'unknown', '6.9-4': 'unknown' }],
        ['unresolved optional-content name leaves the two name rules open', {
            properties: withGroups('<< /Name 99 0 R >>'),
        }, { '6.9-1': 'unknown', '6.9-2': 'unknown', '6.9-4': 'pass' }],
        ['forbidden AS remains a failure when another configuration is unresolved', {
            properties: withGroups('<< /Name (Default) /AS [] >>', '/Configs [99 0 R]'),
        }, { '6.9-1': 'unknown', '6.9-2': 'unknown', '6.9-4': 'fail' }],
    ];
    return cases.map(([name, options, expect]) => ({ name, profile: '3u', bytes: makeLayerFixture(xml, options), expect }));
}
