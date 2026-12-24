// Expected fatal IDs come from EU CII 1.3.17, EN16931-CII-codes.sch.
// Change both currency fields together to isolate list membership from
// consistency checks. In particular, HRK and BGN used to be accepted.
export function cenCodeCases(xml) {
    const currency = code => xml.replaceAll('EUR', code);
    const unit = code => xml.replace('unitCode="C62"', 'unitCode="' + code + '"');
    const country = code => xml.replace('<ram:CountryID>DE<', '<ram:CountryID>' + code + '<');
    const classification = (scheme, value) => xml.replace('</ram:SpecifiedTradeProduct>',
        '<ram:DesignatedProductClassification><ram:ClassCode listID="' + scheme + '">' + value
        + '</ram:ClassCode></ram:DesignatedProductClassification>$&');
    return [
        { id: 'currency-hrk', xml: currency('HRK'), fatal: ['BR-CL-03', 'BR-CL-04'] },
        { id: 'currency-sle', xml: currency('SLE'), fatal: [] },
        { id: 'currency-bgn', xml: currency('BGN'), fatal: ['BR-CL-03', 'BR-CL-04'] },
        { id: 'currency-xcg', xml: currency('XCG'), fatal: [] },
        { id: 'currency-xyz', xml: currency('XYZ'), fatal: ['BR-CL-03', 'BR-CL-04'] },
        { id: 'unit-dbm', xml: unit('DBM'), fatal: [] },
        { id: 'unit-43', xml: unit('43'), fatal: ['BR-CL-23'] },
        { id: 'unit-x43', xml: unit('X43'), fatal: [] },
        { id: 'country-xi', xml: country('XI'), fatal: [] },
        { id: 'country-zz', xml: country('ZZ'), fatal: ['BR-CL-14'] },
        // BR-CL-13 checks the scheme in @listID, independently of the product code.
        { id: 'classification-tst', xml: classification('TST', '12345678'), fatal: [] },
        { id: 'classification-unknown', xml: classification('INVALID', 'TST'), fatal: ['BR-CL-13'] },
    ];
}
