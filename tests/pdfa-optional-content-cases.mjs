import { makePdfaDocumentFixture } from './pdfa-document-cases.mjs';
import { appendPdfRevision } from './pdf-fixtures.mjs';

const rules = ['6.9-1', '6.9-2', '6.9-4'];
const defaultConfiguration = '<< /Name (Default) /Order [11 0 R] >>';
const alternateConfiguration = '<< /Name (Alternate) /Order [11 0 R] >>';
const withGroups = (configuration, configs = '', groups = '[11 0 R]') => `<< /OCGs ${groups} /D ${configuration} ${configs} >>`;

function makeLayerFixture(xml, { properties, objects = [], annotation }) {
    return makePdfaDocumentFixture(xml, {
        conformance: 'U',
        catalogExtra: properties ? `/OCProperties ${properties}` : '',
        extraObjects: properties ? [[11, '<< /Type /OCG /Name (Example layer) >>'], ...objects] : [],
        annotation,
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

function makeOrderFixture(xml, {
    order,
    groups = '[11 0 R 12 0 R]',
    configs = '',
    secondLayerName = 'Other layer',
    objects = [],
    annotation,
    revision,
}) {
    const configuration = order ? `<< /Name (Default) /Order ${order} >>` : '<< /Name (Default) >>';
    const bytes = makeLayerFixture(xml, {
        properties: withGroups(configuration, configs, groups),
        objects: [[12, `<< /Type /OCG /Name (${secondLayerName}) >>`], ...objects],
        annotation,
    });
    return revision ? appendPdfRevision(bytes, new Map(revision)) : bytes;
}

export function makePdfaOptionalContentOrderReferenceCases(xml) {
    const cases = [
        ['optional-content-order-absent.pdf', {}, 'pass'],
        ['optional-content-order-flat.pdf', { order: '[11 0 R 12 0 R]', secondLayerName: 'Example layer' }, 'pass'],
        ['optional-content-order-nested.pdf', {
            groups: '13 0 R',
            order: '14 0 R',
            objects: [[13, '[11 0 R 12 0 R]'], [14, '[11 0 R 15 0 R]'], [15, '[(Child layers) 12 0 R]']],
            configs: '/Configs [<< /Name (Alternate) /Order [[(All layers) 12 0 R [(Details) 11 0 R]]] >>]',
        }, 'pass'],
        ['optional-content-order-superseded-group.pdf', {
            groups: '[11 0 R]', order: '[11 0 R]', revision: [[12, 'null']],
        }, 'pass'],
        ['optional-content-order-default-missing-group.pdf', { order: '[11 0 R]' }, 'fail'],
        ['optional-content-order-alternate-missing-group.pdf', {
            order: '[11 0 R 12 0 R]',
            configs: '/Configs [<< /Name (Alternate) /Order [[(Missing layer) 12 0 R]] >>]',
        }, 'fail'],
    ];
    return cases.map(([file, options, status]) => ({
        name: file, file, profile: '3u', bytes: makeOrderFixture(xml, options), expect: { '6.9-3': status },
    }));
}

export function makePdfaOptionalContentOrderCases(xml) {
    const cases = [
        ['an unlisted group of the same name is a distinct object', {
            order: '[11 0 R]', secondLayerName: 'Example layer',
        }, 'fail'],
        ['a malformed Order value leaves group coverage open', { order: '/Other' }, 'unknown'],
        ['a label outside a nested array leaves Order coverage open', { order: '[(Layers) 11 0 R 12 0 R]' }, 'unknown'],
        ['an unresolved nested member leaves Order coverage open', { order: '[11 0 R [(Child layers) 99 0 R]]' }, 'unknown'],
        ['a cyclic Order array leaves group coverage open', {
            order: '13 0 R', objects: [[13, '[11 0 R 13 0 R]']],
        }, 'unknown'],
        ['a malformed OCGs array leaves the required group set open', {
            groups: '[11 0 R 17]', order: '[11 0 R 12 0 R]',
        }, 'unknown'],
        ['a group outside the catalog OCGs array still requires an Order reference', {
            groups: '[11 0 R]', order: '[11 0 R]',
            annotation: '<< /Type /Annot /Subtype /Link /F 4 /Rect [10 10 20 20] /A << /S /GoTo /D [3 0 R /Fit] >> /OC 12 0 R >>',
        }, 'fail'],
        ['an unreferenced but active group still requires an Order reference', {
            groups: '[11 0 R]', order: '[11 0 R]',
        }, 'fail'],
    ];
    return cases.map(([name, options, status]) => ({
        name, profile: '3u', bytes: makeOrderFixture(xml, options), expect: { '6.9-3': status },
    }));
}
