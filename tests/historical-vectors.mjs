// Apply these edits to the corresponding original PDF's XML in each archive.
// The expectations cover the FeRD profile Schematron only. EN 16931 has a
// separate CEN layer that can independently reject an invalid identifier.
const both = (...findings) => ({ '2.1': findings, '2.1.1': findings });
const classCode = { kind: 'assert', message: /'ram:ClassCode' is not allowed/ };
const listId = { kind: 'assert', message: /'@listID' is not allowed/ };

function classify(list, value) {
    const classification = '<ram:DesignatedProductClassification>'
        + `<ram:ClassCode listID="${list}">${value}</ram:ClassCode>`
        + '</ram:DesignatedProductClassification>';
    return xml => xml.replace('</ram:SpecifiedTradeProduct>', classification + '$&');
}

export const historicalVectors = ['BASIC', 'EN16931', 'EXTENDED'].flatMap(profile => {
    const example = 'zugferd_2p1_' + profile + (profile === 'EXTENDED' ? '_Rechnungskorrektur.pdf' : '_Einfach.pdf');
    const cases = [
        {
            name: 'unlisted unit on the first billed quantity',
            edit: xml => xml.replace(/(<ram:BilledQuantity unitCode=")[^"]+"/, '$1INVALID"'),
            expected: both({ kind: 'assert', message: /'@unitCode' is not allowed/ }),
        },
        {
            name: 'XSD permits schemeID on BT-1 but the profile reports its use',
            edit: xml => xml.replace(/(<rsm:ExchangedDocument>\s*<ram:ID)>/, '$1 schemeID="0088">'),
            expected: both({ kind: 'report', message: /@schemeID.*marked as not used/ }),
        },
    ];
    if (profile !== 'BASIC') cases.push(
        // Both profiles bind the first ClassCode check to "." in 2.1 and
        // to "@listID" in 2.1.1. The second check always tests @listID.
        {
            name: 'listed classification scheme, numeric product code',
            edit: classify('TST', '12345678'),
            expected: { '2.1': [classCode], '2.1.1': [] },
        },
        {
            name: 'unlisted classification scheme, product code equal to a listed scheme',
            edit: classify('INVALID', 'TST'),
            expected: { '2.1': [listId], '2.1.1': [classCode, listId] },
        },
    );
    return cases.map(vector => ({ profile, example, ...vector }));
});
