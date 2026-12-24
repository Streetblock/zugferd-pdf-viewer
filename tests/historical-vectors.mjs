// Apply these edits to the corresponding original PDF's XML in each archive.
// Keep FeRD profile findings and CEN rule IDs separate. These stages can
// disagree even when they ship in the same original archive.
const all = (...findings) => ({ '2.1': findings, '2.1.1': findings, '2.2': findings });
const unitCode = { kind: 'assert', message: /'@unitCode' is not allowed/ };
const classCode = { kind: 'assert', message: /'ram:ClassCode' is not allowed/ };
const listId = { kind: 'assert', message: /'@listID' is not allowed/ };
const withUnit = code => xml => xml.replace(/(<ram:BilledQuantity unitCode=")[^"]+"/, '$1' + code + '"');

function classify(list, value) {
    const classification = '<ram:DesignatedProductClassification>'
        + `<ram:ClassCode listID="${list}">${value}</ram:ClassCode>`
        + '</ram:DesignatedProductClassification>';
    return xml => xml.replace('</ram:SpecifiedTradeProduct>', classification + '$&');
}

// The first 2.3 EXTENDED rules reject omitted optional totals for zero
// charges and allowances. Supply them when testing a different rule.
export function withZeroTotals(xml) {
    return xml.replace('<ram:TaxBasisTotalAmount>', '<ram:ChargeTotalAmount>0.00</ram:ChargeTotalAmount>'
        + '<ram:AllowanceTotalAmount>0.00</ram:AllowanceTotalAmount><ram:TaxBasisTotalAmount>');
}

// The same 100.00 appears in the parent and its one priced child. Only
// the DETAIL line contributes to taxable turnover in the corrected edition.
export function groupedInvoice(extended) {
    return extended.replace(/<ram:IncludedSupplyChainTradeLineItem>[\s\S]*?<\/ram:IncludedSupplyChainTradeLineItem>/, line => {
        const id = '<ram:LineID>1</ram:LineID>';
        const group = line.replace(id, id + '<ram:LineStatusReasonCode>GROUP</ram:LineStatusReasonCode>');
        const child = line.replace(id, '<ram:LineID>1.1</ram:LineID><ram:ParentLineID>1</ram:ParentLineID>'
            + '<ram:LineStatusReasonCode>DETAIL</ram:LineStatusReasonCode>');
        return group + child;
    });
}

export const historicalVectors = ['BASIC', 'EN16931', 'EXTENDED'].flatMap(profile => {
    const example = 'zugferd_2p1_' + profile + (profile === 'EXTENDED' ? '_Rechnungskorrektur.pdf' : '_Einfach.pdf');
    const cases = [
        {
            name: 'unlisted unit on the first billed quantity',
            edit: withUnit('INVALID'),
            expected: all(unitCode),
            cen: { '2.1': [], '2.1.1': [], '2.2': ['BR-CL-23'] },
        },
        {
            name: 'unit DBM was added to the 2.2 profile lists',
            edit: withUnit('DBM'),
            expected: { '2.1': [unitCode], '2.1.1': [unitCode], '2.2': [] },
        },
        {
            name: 'XSD permits schemeID on BT-1 but the profile reports its use',
            edit: xml => xml.replace(/(<rsm:ExchangedDocument>\s*<ram:ID)>/, '$1 schemeID="0088">'),
            expected: all({ kind: 'report', message: /@schemeID.*marked as not used/ }),
        },
    ];
    if (profile !== 'BASIC') cases.push(
        // The first ClassCode check uses "." in 2.0.1, 2.1 and 2.2 but "@listID"
        // in 2.1.1. The second check always tests @listID.
        {
            name: 'listed classification scheme, numeric product code',
            edit: classify('TST', '12345678'),
            expected: { '2.0.1': [{ kind: 'assert', message: /Wert von 'ram:ClassCode' ist unzulässig/ }],
                '2.1': [classCode], '2.1.1': [], '2.2': [classCode],
                '2.3': [], '2.3.2': [], '2.3.3': [], '2.4': [], '2.5': [], '2.5.1': [] },
        },
        {
            name: 'unlisted classification scheme, product code equal to a listed scheme',
            edit: classify('INVALID', 'TST'),
            expected: { '2.1': [listId], '2.1.1': [classCode, listId], '2.2': [listId] },
            cen: { '2.1': [], '2.1.1': [], '2.2': ['BR-CL-13'] },
        },
        {
            name: 'classification scheme TSQ was added in 2.2',
            edit: classify('TSQ', 'TST'),
            expected: { '2.1': [listId], '2.1.1': [classCode, listId], '2.2': [] },
        },
    );
    if (profile === 'EN16931') cases.push(
        {
            name: 'currency on the grand total is also reported by FeRD in 2.2',
            edit: xml => xml.replace('<ram:GrandTotalAmount>', '<ram:GrandTotalAmount currencyID="EUR">'),
            expected: { '2.1': [], '2.1.1': [], '2.2': [{ kind: 'report', message: /@currencyID.*marked as not used/ }] },
            cen: all('CII-DT-031'),
        },
        {
            // Earlier XSDs already reject 875, so no Schematron run is expected there.
            name: '2.2 invoice type 875 passes the profile list but fails CEN',
            edit: xml => xml.replace('<ram:TypeCode>380<', '<ram:TypeCode>875<'),
            expected: { '2.2': [] },
            cen: { '2.2': ['BR-CL-01'] },
        },
    );
    return cases.map(({ cen, ...vector }) => ({
        profile, example, ...vector, cen: profile === 'EN16931' ? cen ?? all() : undefined,
    }));
});
