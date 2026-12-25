import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
import { makePdfaPermissionsGraphicsCases } from './pdfa-permissions-graphics-cases.mjs';
import { makePdfaDocumentCases, makePdfaDocumentReferenceCases } from './pdfa-document-cases.mjs';
import { makePdfaFormCases, makePdfaFormReferenceCases } from './pdfa-form-cases.mjs';
import { makePdfaOperatorCases, makePdfaOperatorReferenceCases } from './pdfa-operator-cases.mjs';
import { makePdfaResourceCases, makePdfaResourceReferenceCases } from './pdfa-resource-cases.mjs';
import { makePdfaPageBoxCases, makePdfaPageBoxReferenceCases } from './pdfa-page-box-cases.mjs';
import { makePdfaMetadataStreamCases, makePdfaMetadataStreamReferenceCases } from './pdfa-metadata-stream-cases.mjs';
import {
    makePdfaOptionalContentCases, makePdfaOptionalContentReferenceCases,
    makePdfaOptionalContentOrderCases, makePdfaOptionalContentOrderReferenceCases,
} from './pdfa-optional-content-cases.mjs';
import {
    makePdfaXmpPacketCases, makePdfaXmpPacketReferenceCases,
    makePdfaXmpSerializationCases, makePdfaXmpSerializationReferenceCases,
} from './pdfa-xmp-packet-cases.mjs';
import { makePdfaStreamCases, makePdfaStreamReferenceCases } from './pdfa-stream-cases.mjs';
import { makePdfaLexicalCases, makePdfaLexicalReferenceCases } from './pdfa-lexical-cases.mjs';
import { makePdfaObjectBoundaryNameCases, makePdfaObjectBoundaryNameReferenceCases } from './pdfa-object-boundary-name-cases.mjs';
import { makePdfaScalarLimitCases, makePdfaScalarLimitReferenceCases } from './pdfa-scalar-limit-cases.mjs';

const xml = await readFile(new URL('fixtures/invoice.xml', import.meta.url), 'utf8');

test('PDF/A document findings remain distinct from full conformity', async t => {
    const cases = [...makePdfaPermissionsGraphicsCases(xml),
        ...makePdfaDocumentCases(xml), ...makePdfaDocumentReferenceCases(xml),
        ...makePdfaFormCases(xml), ...makePdfaFormReferenceCases(xml),
        ...makePdfaOperatorCases(xml), ...makePdfaOperatorReferenceCases(xml),
        ...makePdfaResourceCases(xml), ...makePdfaResourceReferenceCases(xml),
        ...makePdfaPageBoxCases(xml), ...makePdfaPageBoxReferenceCases(xml),
        ...makePdfaMetadataStreamCases(xml), ...makePdfaMetadataStreamReferenceCases(xml),
        ...makePdfaOptionalContentCases(xml), ...makePdfaOptionalContentReferenceCases(xml),
        ...makePdfaOptionalContentOrderCases(xml), ...makePdfaOptionalContentOrderReferenceCases(xml),
        ...makePdfaXmpPacketCases(xml), ...makePdfaXmpPacketReferenceCases(xml),
        ...makePdfaXmpSerializationCases(xml), ...makePdfaXmpSerializationReferenceCases(xml),
        ...makePdfaStreamCases(xml), ...makePdfaStreamReferenceCases(xml),
        ...makePdfaLexicalCases(xml), ...makePdfaLexicalReferenceCases(xml),
        ...makePdfaObjectBoundaryNameCases(xml), ...makePdfaObjectBoundaryNameReferenceCases(xml),
        ...makePdfaScalarLimitCases(xml), ...makePdfaScalarLimitReferenceCases(xml)];
    for (const { name, bytes, expect, profile = '3b' } of cases) {
        await t.test(name, async () => {
            const sourceSha256 = await sha256(bytes);
            const report = await validatePdfA(bytes, { profile });
            assert.equal(await sha256(bytes), sourceSha256);
            assert.equal(report.sourceSha256, sourceSha256);
            for (const [id, status] of Object.entries(expect)) {
                const rule = report.rules.find(finding => finding.id === id);
                assert.ok(rule, 'Missing expected rule ' + id);
                assert.equal(rule.status, status, JSON.stringify(rule));
                if (status === 'fail') {
                    assert.ok(rule.location, 'A violation needs a location');
                }
            }
            const hasExpectedFailure = Object.values(expect).includes('fail');
            assert.equal(report.status, hasExpectedFailure ? 'invalid' : 'partial');
            if (!hasExpectedFailure) {
                assert.deepEqual(report.rules.filter(rule => rule.status === 'fail'), []);
            }
        });
    }
});
