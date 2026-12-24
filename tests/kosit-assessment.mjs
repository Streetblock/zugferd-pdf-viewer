import assert from 'node:assert/strict';

// KoSIT's XML decision is authoritative for the profile layer. A successful
// check against a retired scenario leaves present-day suitability open.
export function assertXRechnungAssessment(invoice, accepted, version) {
    const technical = accepted ? 'pass' : 'fail';
    const overall = accepted && version !== '3.0' ? 'unknown' : technical;
    assert.equal(invoice.xmlSha256, invoice.xmlValidation.sourceSha256);
    assert.equal(invoice.germanVat.sourceSha256, invoice.xmlSha256);
    assert.equal(invoice.historicalXml, undefined, 'XRechnung must not trigger a FeRD comparison');
    const layers = invoice.assessment.layers.filter(layer => layer.id === 'xrechnung');
    assert.deepEqual(layers.map(layer => layer.status), [technical]);
    assert.equal(invoice.assessment.status, overall);
    assert.equal(invoice.summary.status, overall);
}
