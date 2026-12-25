// Optional real-browser test. Reuses the PDF.js checkout's existing Puppeteer;
// no new dependency is added to the viewer.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server.mjs';
import { cenAsset, historicalArchives, planAsset } from '../src/xml-validator/historical-profiles.mjs';
import { assertCleared, readViewerReport, testFrenchXRechnung, testGermanVat, testHistoricalXml, testHybridApplication, testHybridCompatibility, testInvoiceDisplay, testReleaseComparison, testSelectionChanges } from '../tests/viewer-browser-cases.mjs';
import { launchTestBrowser } from './launch-test-browser.mjs';
import { testUblViewer } from '../tests/ubl-browser-cases.mjs';
import { testAttachments } from '../tests/attachment-browser-cases.mjs';
import { makeHybridPdf as makePdf, makeXRechnungPdf, xmpFor } from '../tests/pdf-fixtures.mjs';
import { makeTextPdf } from '../tests/hybrid-text-fixtures.mjs';
import { pdfaCases } from '../tests/pdfa-cases.mjs';
import { makePdfaStructureCases } from '../tests/pdfa-structure-cases.mjs';
import { makePdfaPermissionsGraphicsCases } from '../tests/pdfa-permissions-graphics-cases.mjs';
import { makePdfaXObjectCases } from '../tests/pdfa-xobject-cases.mjs';
import { makePdfaFontDictionaryCases } from '../tests/pdfa-font-dictionary-cases.mjs';
import { makePdfaFontWidthCases } from '../tests/pdfa-font-width-cases.mjs';
import { makePdfaApplicabilityCases } from '../tests/pdfa-applicability-cases.mjs';
import { makePdfaSignatureRulesCases, makePdfaSignatureExceptionCases } from '../tests/pdfa-signature-rules-cases.mjs';
import { makePdfaCidLimitCases, makePdfaCidLimitExceptionCases } from '../tests/pdfa-cid-limit-cases.mjs';
import { makePdfaType1WidthCases } from '../tests/pdfa-type1-width-cases.mjs';
import { makePdfaFontCmapCases } from '../tests/pdfa-font-cmap-cases.mjs';
import { makePdfaFontSubsetCases } from '../tests/pdfa-font-subset-cases.mjs';
import { makePdfaDocumentCases, makePdfaDocumentFixture, makePdfaDocumentReferenceCases } from '../tests/pdfa-document-cases.mjs';
import { makePdfaFormCases, makePdfaFormReferenceCases } from '../tests/pdfa-form-cases.mjs';
import { makePdfaOperatorCases, makePdfaOperatorReferenceCases } from '../tests/pdfa-operator-cases.mjs';
import { makePdfaResourceCases, makePdfaResourceReferenceCases } from '../tests/pdfa-resource-cases.mjs';
import { makePdfaPageBoxCases, makePdfaPageBoxReferenceCases } from '../tests/pdfa-page-box-cases.mjs';
import { makePdfaMetadataStreamCases, makePdfaMetadataStreamReferenceCases } from '../tests/pdfa-metadata-stream-cases.mjs';
import {
    makePdfaOptionalContentCases, makePdfaOptionalContentReferenceCases,
    makePdfaOptionalContentOrderCases, makePdfaOptionalContentOrderReferenceCases,
} from '../tests/pdfa-optional-content-cases.mjs';
import {
    makePdfaXmpPacketCases, makePdfaXmpPacketReferenceCases,
    makePdfaXmpSerializationCases, makePdfaXmpSerializationReferenceCases,
} from '../tests/pdfa-xmp-packet-cases.mjs';
import { makePdfaStreamCases, makePdfaStreamReferenceCases } from '../tests/pdfa-stream-cases.mjs';
import { makePdfaLexicalCases, makePdfaLexicalReferenceCases } from '../tests/pdfa-lexical-cases.mjs';
import { makePdfaObjectBoundaryNameCases, makePdfaObjectBoundaryNameReferenceCases } from '../tests/pdfa-object-boundary-name-cases.mjs';
import { makePdfaScalarLimitCases, makePdfaScalarLimitReferenceCases } from '../tests/pdfa-scalar-limit-cases.mjs';
import { makePdfaEmbeddingCases } from '../tests/pdfa-embedding-cases.mjs';
import { makePdfaAssociatedFilesCases } from '../tests/pdfa-associated-files-cases.mjs';
import {
    makePdfaCjkBoundaryCases, makePdfaCjkReferenceCases, makePdfaCMapBoundaryCases,
    makePdfaCMapReferenceCases, makePdfaEncodingBoundaryCases,
    makePdfaEncodingReferenceCases, makePdfaFontCases, makePdfaFontFixture, makePdfaNativeFontCases,
    makePdfaOriginalGlyphCases, makePdfaRepertoireCases, makePdfaReservedFlagCases, makePdfaTrueTypeBoundaryCases,
    makePdfaType1BoundsCases, makePdfaType1CompositionCases, makePdfaType1ConditionalOtherSubrCases,
    makePdfaType1OtherSubrProofCases,
    makePdfaType1OutlineCases,
} from '../tests/pdfa-font-cases.mjs';
import { makePdfaColorRulesCases } from '../tests/pdfa-color-rules-cases.mjs';
import { makePdfaColorCases, makePdfaColorFixture } from '../tests/pdfa-color-cases.mjs';
import { makePdfaTransparencyCases, makePdfaTransparencyFixture } from '../tests/pdfa-transparency-cases.mjs';
import { makePdfaAnnotationTransparencyCases, makePdfaAnnotationTransparencyFixture } from '../tests/pdfa-annotation-transparency-cases.mjs';
import { makePdfaMaskTransferCases, makePdfaMaskTransferFixture } from '../tests/pdfa-mask-transfer-cases.mjs';
import { makePdfaMaskSampledCases, makePdfaMaskSampledFixture } from '../tests/pdfa-mask-sampled-cases.mjs';
import { makePdfaMaskStitchingCases, makePdfaMaskStitchingFixture } from '../tests/pdfa-mask-stitching-cases.mjs';
import { makePdfaMaskCalculatorCases, makePdfaMaskCalculatorFixture } from '../tests/pdfa-mask-calculator-cases.mjs';
import { makePdfaJpxAlphaCases, makePdfaJpxAlphaFixture } from '../tests/pdfa-jpx-alpha-cases.mjs';
import { makePdfaJpxRulesCases } from '../tests/pdfa-jpx-rules-cases.mjs';
import { makePdfaJpxCodestreamCases, makePdfaJpxCodestreamFixture } from '../tests/pdfa-jpx-codestream-cases.mjs';
import { makePdfaJpxOpenEndedCases, makePdfaJpxOpenEndedFixture } from '../tests/pdfa-jpx-open-ended-cases.mjs';
import { sha256, validatePdfA } from '../src/pdfa-validation.mjs';
const [fork, browserPath, option, snapshotPath] = process.argv.slice(2);
const executablePath = browserPath || process.env.PDFJS_TEST_BROWSER;
if (!fork || !executablePath || (option && (option !== '--snapshot' || !snapshotPath)) || process.argv.length > 6) {
    throw new Error('Usage: node tools/test-pdf-browser.mjs PDFJS_CHECKOUT CHROME_EXECUTABLE [--snapshot OUTPUT.jsonl]');
}
const root = new URL('../', import.meta.url);
const artifactDir = new URL('.test-artifacts/pdf-browser/', root);
await mkdir(artifactDir, { recursive: true });
const xml = await readFile(new URL('tests/fixtures/invoice.xml', root), 'utf8');
const invalidXrefEol = Buffer.from(Buffer.from(makePdf(xml)).toString('latin1').replace('\nxref\n', '\nxref \n'), 'latin1');
const catalogRequirements = makePdfaDocumentReferenceCases(xml).find(({ file }) => file === 'catalog-requirements.pdf');
const formCases = makePdfaFormReferenceCases(xml);
const wrongButtonAppearance = formCases.find(({ file }) => file === 'form-button-inherited-type-stream.pdf');
const operatorCases = makePdfaOperatorReferenceCases(xml);
const unknownCompatibilityOperator = operatorCases.find(({ file }) => file === 'operators-unknown-bx-ex.pdf');
const resourceCases = makePdfaResourceReferenceCases(xml);
const inheritedPageResources = resourceCases.find(({ file }) => file === 'resources-page-inherited-only.pdf');
const pageBoxCases = makePdfaPageBoxReferenceCases(xml);
const undersizedTrimBox = pageBoxCases.find(({ file }) => file === 'page-box-trim-too-small.pdf');
const metadataCases = makePdfaMetadataStreamReferenceCases(xml);
const optionalContentCases = makePdfaOptionalContentReferenceCases(xml);
const layerOrderCases = makePdfaOptionalContentOrderReferenceCases(xml);
const xmpPacketCases = makePdfaXmpPacketReferenceCases(xml);
const xmpSerializationCases = makePdfaXmpSerializationReferenceCases(xml);
const streamCases = makePdfaStreamReferenceCases(xml);
const lexicalCases = makePdfaLexicalReferenceCases(xml);
const objectBoundaryNameCases = makePdfaObjectBoundaryNameReferenceCases(xml);
const scalarLimitCases = makePdfaScalarLimitReferenceCases(xml);
const missingMetadata = metadataCases.find(({ file }) => file === 'metadata-catalog-missing.pdf');
const forbiddenLayerState = optionalContentCases.find(({ file }) => file === 'optional-content-null-as.pdf');
const missingLayerOrderGroup = layerOrderCases.find(({ file }) => file === 'optional-content-order-default-missing-group.pdf');
const forbiddenPagePacketEncoding = xmpPacketCases.find(({ file }) => file === 'xmp-packet-encoding-on-page.pdf');
const malformedPageXmp = xmpSerializationCases.find(({ file }) => file === 'xmp-serialization-malformed-xml.pdf');
const utf16PageXmp = xmpSerializationCases.find(({ file }) => file === 'xmp-serialization-utf16be.pdf');
const wrongStreamLength = streamCases.find(({ file }) => file === 'stream-wrong-encoded-length.pdf');
const forbiddenStreamFilter = streamCases.find(({ file }) => file === 'stream-unreferenced-with-unknown-filter.pdf');
const oddHexString = lexicalCases.find(({ file }) => file === 'lexical-hex-content-stream.pdf');
const forbiddenInlineFilter = lexicalCases.find(({ file }) => file === 'lexical-inline-crypt-identity.pdf');
const badObjectBoundary = objectBoundaryNameCases.find(({ expect }) => expect['6.1.9-1'] === 'fail');
const invalidName = objectBoundaryNameCases.find(({ expect }) => expect['6.1.8-1'] === 'fail');
const oversizedName = scalarLimitCases.find(({ file }) => file === 'scalar-name-value-overflow.pdf');
const cmapCases = makePdfaCMapReferenceCases(xml);
const inheritedForbidden = cmapCases.find(({ file }) => file === 'cmap-inherited-forbidden-target.pdf');
const encodingCases = makePdfaEncodingReferenceCases(xml);
const simpleForbidden = encodingCases.find(({ file }) => file === 'encoding-simple-forbidden.pdf');
const cjkCases = makePdfaCjkReferenceCases(xml);
const cjkFallback = cjkCases.find(({ file }) => file === 'cjk-japan1-named-mixed-width.pdf');
const cjkForbidden = cjkCases.find(({ file }) => file === 'cjk-explicit-forbidden-overrides-table.pdf');
const customParent = encodingCases.find(({ file }) => file === 'encoding-cid-three-byte-inherited.pdf');
const nonstandardName = cjkCases.find(({ file }) => file === 'cjk-japan1-named-four-byte.pdf');
const boundaryCases = makePdfaTrueTypeBoundaryCases(xml);
const noSymbolFlags = boundaryCases.find(({ file }) => file === 'ttf-zero-flags-win.pdf');
const reservedFlags = makePdfaReservedFlagCases(xml).find(({ flags }) => flags === 48);
const unusedOmega = makePdfaRepertoireCases(xml).find(({ file }) => file === 'type1-unused-omega.pdf');
const symbolicEncoding = boundaryCases.find(({ file }) => file === 'ttf-both-flags-win.pdf');
const symbolicCmap = boundaryCases.find(({ file }) => file === 'ttf-both-flags-native.pdf');
const outsideGlyph = boundaryCases.find(({ file }) => file === 'ttf-outside-win.pdf');
const nativeFontCases = makePdfaNativeFontCases(xml);
const missingTrueTypeBase = nativeFontCases.find(({ file }) => file === 'native-ttf-unicode-cmap.pdf');
const missingTrueTypeGlyph = nativeFontCases.find(({ file }) => file === 'native-ttf-declared-differences-coverage.pdf');
const nativeFallback = nativeFontCases.find(({ file }) => file === 'native-type1-custom.pdf');
const nativeForbidden = nativeFontCases.find(({ file }) => file === 'native-type1c-explicit-forbidden.pdf');
const originalGlyphCases = makePdfaOriginalGlyphCases(xml);
const symbolicMissingUnicode = originalGlyphCases.find(({ file }) => file === 'glyph-symbolic-ttf-missing-unicode.pdf');
const encryptedType1Glyph = originalGlyphCases.find(({ file }) => file === 'glyph-encrypted-type1-native-glyph.pdf');
const type1OutlineCases = makePdfaType1OutlineCases(xml);
const validType1Outline = type1OutlineCases.find(({ file }) => file === 'outline-type1-nested-subrs.pdf');
const invalidType1Outline = type1OutlineCases.find(({ file }) => file === 'outline-type1-missing-subr.pdf');
const type1CompositionCases = makePdfaType1CompositionCases(xml);
const validType1Composition = type1CompositionCases.find(({ file }) => file === 'composition-type1-seac.pdf');
const invalidType1Flex = type1CompositionCases.find(({ file }) => file === 'composition-type1-flex-bad-endpoint.pdf');
const type1BoundsCases = makePdfaType1BoundsCases(xml);
const type1OtherSubrProofCases = makePdfaType1OtherSubrProofCases(xml);
const validType1Bounds = type1BoundsCases.find(({ file }) => file === 'bounds-type1-seac-curve-touching-edge.pdf');
const invalidType1Bounds = type1BoundsCases.find(({ file }) => file === 'bounds-type1-ordinary-curve-outside.pdf');
const type1ConditionalOtherSubrCases = makePdfaType1ConditionalOtherSubrCases(xml);
const exactOtherSubrReturn = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-returns-prefix.pdf');
const uncertainOtherSubrBranch = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-arm-discards-argument.pdf');
const exactOtherSubrRepeat = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-nested-conditional-repeat.pdf');
const uncertainOtherSubrRepeat = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-empty-repeat-budget.pdf');
const exactOtherSubrFor = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-descending-for-negative-endpoint.pdf');
const uncertainOtherSubrFor = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-for-endpoint-changes-argument.pdf');
const exactOtherSubrRealFor = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-real-descending-endpoint.pdf');
const uncertainOtherSubrRealFor = type1ConditionalOtherSubrCases.find(({ file }) => file === 'conditional-othersubr-type1-real-for-terminating-step-rounds.pdf');
const reviewedFontUploads = [cjkFallback, cjkForbidden, nativeFallback, nativeForbidden,
    customParent, nonstandardName, noSymbolFlags, symbolicEncoding, symbolicCmap, outsideGlyph,
    missingTrueTypeBase, missingTrueTypeGlyph,
    symbolicMissingUnicode, encryptedType1Glyph, validType1Outline, invalidType1Outline, validType1Composition, invalidType1Flex,
    validType1Bounds, invalidType1Bounds, exactOtherSubrReturn, uncertainOtherSubrBranch, exactOtherSubrRepeat, uncertainOtherSubrRepeat,
    exactOtherSubrFor, uncertainOtherSubrFor, exactOtherSubrRealFor, uncertainOtherSubrRealFor];
const cases = [
    ['good.pdf', makePdf(xml, { compressed: true, objectStream: true }), 'unknown', 'pass', 'pass'],
    ['declared-2b.pdf', makePdf(xml, { xmp: xmpFor().replace('pdfaid:part="3"', 'pdfaid:part="2"') }),
        'fail', 'pass', 'fail'],
    ['declared-4f.pdf', makePdf(xml, { xmp: xmpFor().replace('pdfaid:part="3"', 'pdfaid:part="4" pdfaid:rev="2020"')
        .replace('pdfaid:conformance="B"', 'pdfaid:conformance="F"') }), 'unknown', 'pass', 'pass'],
    ['text.pdf', makeTextPdf(xml, 'visible'), 'fail', 'pass', 'pass', '6.2.11.4.1-1'],
    ['scan.pdf', makeTextPdf(xml, 'scan'), 'unknown', 'pass', 'pass'],
    ['catalog-only.pdf', makePdf(xml, { afOnly: true }), 'fail', 'fail', 'pass'],
    ['application-xml.pdf', makePdf(xml, { mime: 'application#2fxml' }), 'unknown', 'unknown', 'pass'],
    ['supplement.pdf', makePdf(xml, { extraMime: 'text#2fplain' }), 'unknown', 'pass', 'pass'],
    ['png-supplement.pdf', makePdf(xml, { extraMime: 'image#2fpng', extraName: 'angebot.png',
        extraContent: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') }),
        'unknown', 'unknown', 'pass'],
    ['wrong-edi-name.pdf', makePdf(xml, { extraMime: 'text#2fplain', extraName: 'rechnung.txt',
        extraContent: "UNH+1+INVOIC:D:96A:UN'BGM+380+TEST-2026-001'UNT+3+1'" }), 'fail', 'fail', 'pass'],
    ['generic-name.pdf', makePdf(xml, { extraMime: 'text#2fplain', extraName: 'file-1.txt' }), 'unknown', 'unknown', 'pass'],
    ['incremental.pdf', makePdf(xml, { incremental: true, compressed: true }), 'unknown', 'pass', 'pass'],
    ['missing-af.pdf', makePdf(xml, { missingAF: true }), 'fail', 'fail', 'pass', '6.8-4'],
    ['wrong-xmp.pdf', makePdf(xml, { xmp: xmpFor('EXTENDED') }), 'unknown', 'pass', 'unknown'],
    ['xmp-profile-code.pdf', makePdf(xml, { xmp: xmpFor('EN16931') }), 'unknown', 'pass', 'unknown'],
    ['xmp-prefix.pdf', makePdf(xml, { xmp: xmpFor().replace('>fx<', '>FX<') }), 'unknown', 'pass', 'unknown'],
    ['source.pdf', makePdf(xml, { relationship: 'Source' }), 'unknown', 'unknown', 'pass'],
    ['xmp-name.pdf', makePdf(xml, { xmp: xmpFor().replace('factur-x.xml', 'other.xml') }), 'unknown', 'pass', 'unknown'],
    ['trailing-data.pdf', Buffer.concat([makePdf(xml), Buffer.from('trailing data')]), 'fail', 'pass', 'pass', '6.1.3-3'],
    ['bad-xref-eol.pdf', invalidXrefEol, 'fail', 'pass', 'pass', '6.1.4-2'],
    ['invalid-other-attachment.pdf', makePdf(xml, { extraMime: 'unknown' }), 'fail', 'fail', 'pass', '6.8-1'],
    ['missing-xmp-schema.pdf', makePdf(xml, { xmp: xmpFor('EN 16931', { extension: false }) }),
        'fail', 'pass', 'unknown', '6.6.2.3.1-1'],
    ['invoice.xml', new TextEncoder().encode(xml), 'pass', null, null],
];
// The pinned PDF/A fixtures use application/xml. Their expected embedding
// result below covers the 2.6.0 binding. The release comparison must stay open.
const isoCases = [
    ['document-objects.pdf', makePdfaDocumentFixture(xml), 'unknown', 'pass', 'pass'],
    ['forbidden-action.pdf', makePdfaDocumentFixture(xml, { action: '<< /S /Launch /F (x.exe) >>' }),
        'fail', 'pass', 'pass', '6.5.1-1'],
    [catalogRequirements.file, catalogRequirements.bytes, 'fail', 'pass', 'pass', '6.11-1'],
    [wrongButtonAppearance.file, wrongButtonAppearance.bytes, 'fail', 'pass', 'pass', '6.3.3-3'],
    [unknownCompatibilityOperator.file, unknownCompatibilityOperator.bytes, 'fail', 'pass', 'pass', '6.2.2-1'],
    [inheritedPageResources.file, inheritedPageResources.bytes, 'fail', 'pass', 'pass', '6.2.2-2'],
    [undersizedTrimBox.file, undersizedTrimBox.bytes, 'fail', 'pass', 'pass', '6.1.13-11'],
    [missingMetadata.file, missingMetadata.bytes, 'fail', 'pass', 'fail', '6.6.2.1-1'],
    [forbiddenLayerState.file, forbiddenLayerState.bytes, 'fail', 'pass', 'pass', '6.9-4'],
    [missingLayerOrderGroup.file, missingLayerOrderGroup.bytes, 'fail', 'pass', 'pass', '6.9-3'],
    [forbiddenPagePacketEncoding.file, forbiddenPagePacketEncoding.bytes, 'fail', 'pass', 'pass', '6.6.2.1-3'],
    [malformedPageXmp.file, malformedPageXmp.bytes, 'fail', 'pass', 'pass', '6.6.2.1-4'],
    [utf16PageXmp.file, utf16PageXmp.bytes, 'fail', 'pass', 'pass', '6.6.2.1-5'],
    [wrongStreamLength.file, wrongStreamLength.bytes, 'fail', 'pass', 'pass', '6.1.7.1-1'],
    [forbiddenStreamFilter.file, forbiddenStreamFilter.bytes, 'fail', 'pass', 'pass', '6.1.7.2-1'],
    [oddHexString.file, oddHexString.bytes, 'fail', 'pass', 'pass', '6.1.6-1'],
    [forbiddenInlineFilter.file, forbiddenInlineFilter.bytes, 'fail', 'pass', 'pass', '6.1.10-1'],
    [badObjectBoundary.file, badObjectBoundary.bytes, 'fail', 'pass', 'pass', '6.1.9-1'],
    [invalidName.file, invalidName.bytes, 'fail', 'pass', 'pass', '6.1.8-1'],
    [oversizedName.file, oversizedName.bytes, 'fail', 'pass', 'pass', '6.1.13-4'],
    ['unembedded-font.pdf', makePdfaFontFixture(xml), 'fail', 'pass', 'pass', '6.2.11.4.1-1'],
    ['missing-unicode.pdf', makePdfaFontFixture(xml, { font: 'cid', conformance: 'U', unicodeMappings: null }),
        'fail', 'pass', 'pass', '6.2.11.7.2-1'],
    ['forbidden-unicode.pdf', makePdfaFontFixture(xml, { font: 'cid', conformance: 'U', unicodeMappings: [['0001', 'FEFF']] }),
        'fail', 'pass', 'pass', '6.2.11.7.2-2'],
    [inheritedForbidden.file, inheritedForbidden.bytes, 'fail', 'pass', 'pass', '6.2.11.7.2-2'],
    [simpleForbidden.file, simpleForbidden.bytes, 'fail', 'pass', 'pass', '6.2.11.7.2-2'],
    [cjkFallback.file, cjkFallback.bytes, 'unknown', 'pass', 'pass'],
    [customParent.file, customParent.bytes, 'fail', 'pass', 'pass', '6.2.11.3.3-3'],
    [nonstandardName.file, nonstandardName.bytes, 'fail', 'pass', 'pass', '6.2.11.3.3-1'],
    [noSymbolFlags.file, noSymbolFlags.bytes, 'fail', 'pass', 'pass', 'PDF-FONT-FLAGS'],
    [reservedFlags.file, reservedFlags.bytes, 'fail', 'pass', 'pass', 'PDF-FONT-FLAGS-RESERVED'],
    [unusedOmega.file, unusedOmega.bytes, 'fail', 'pass', 'pass', 'PDF-FONT-REPERTOIRE'],
    [symbolicEncoding.file, symbolicEncoding.bytes, 'fail', 'pass', 'pass', '6.2.11.6-3'],
    [symbolicCmap.file, symbolicCmap.bytes, 'fail', 'pass', 'pass', '6.2.11.6-4'],
    [outsideGlyph.file, outsideGlyph.bytes, 'fail', 'pass', 'pass', '6.2.11.4.1-2'],
    [cjkForbidden.file, cjkForbidden.bytes, 'fail', 'pass', 'pass', '6.2.11.7.2-2'],
    [nativeFallback.file, nativeFallback.bytes, 'unknown', 'pass', 'pass'],
    [nativeForbidden.file, nativeForbidden.bytes, 'fail', 'pass', 'pass', '6.2.11.7.2-2'],
    [missingTrueTypeBase.file, missingTrueTypeBase.bytes, 'fail', 'pass', 'pass', '6.2.11.6-2'],
    [missingTrueTypeGlyph.file, missingTrueTypeGlyph.bytes, 'fail', 'pass', 'pass', '6.2.11.4.1-2'],
    [symbolicMissingUnicode.file, symbolicMissingUnicode.bytes, 'fail', 'pass', 'pass', '6.2.11.7.2-1'],
    [encryptedType1Glyph.file, encryptedType1Glyph.bytes, 'unknown', 'pass', 'pass'],
    [validType1Outline.file, validType1Outline.bytes, 'unknown', 'pass', 'pass'],
    [invalidType1Outline.file, invalidType1Outline.bytes, 'fail', 'pass', 'pass', '6.2.11.4.1-2'],
    [validType1Composition.file, validType1Composition.bytes, 'unknown', 'pass', 'pass'],
    [invalidType1Flex.file, invalidType1Flex.bytes, 'fail', 'pass', 'pass', '6.2.11.4.1-2'],
    [validType1Bounds.file, validType1Bounds.bytes, 'unknown', 'pass', 'pass'],
    [invalidType1Bounds.file, invalidType1Bounds.bytes, 'fail', 'pass', 'pass', '6.2.11.4.1-2'],
    [exactOtherSubrReturn.file, exactOtherSubrReturn.bytes, 'unknown', 'pass', 'pass'],
    [uncertainOtherSubrBranch.file, uncertainOtherSubrBranch.bytes, 'unknown', 'pass', 'pass'],
    [exactOtherSubrRepeat.file, exactOtherSubrRepeat.bytes, 'unknown', 'pass', 'pass'],
    [uncertainOtherSubrRepeat.file, uncertainOtherSubrRepeat.bytes, 'unknown', 'pass', 'pass'],
    [exactOtherSubrFor.file, exactOtherSubrFor.bytes, 'unknown', 'pass', 'pass'],
    [uncertainOtherSubrFor.file, uncertainOtherSubrFor.bytes, 'unknown', 'pass', 'pass'],
    [exactOtherSubrRealFor.file, exactOtherSubrRealFor.bytes, 'unknown', 'pass', 'pass'],
    [uncertainOtherSubrRealFor.file, uncertainOtherSubrRealFor.bytes, 'unknown', 'pass', 'pass'],
    ['embedded-form-font.pdf', makePdfaFontFixture(xml, { font: 'cid', placement: 'form', compressed: true }),
        'unknown', 'pass', 'pass'],
    ['missing-font-glyph.pdf', makePdfaFontFixture(xml, { font: 'cid', cid: 3 }),
        'fail', 'pass', 'pass', '6.2.11.4.1-2'],
    ['rgb-output-intent.pdf', makePdfaColorFixture(xml, { intent: 'rgb' }), 'unknown', 'pass', 'pass'],
    ['uncalibrated-rgb.pdf', makePdfaColorFixture(xml), 'fail', 'pass', 'pass', '6.2.4.3-2'],
    ['icc-components.pdf', makePdfaColorFixture(xml, { icc: 'mismatch', paint: '/Icc cs 1 sc 0 0 10 10 re f' }),
        'fail', 'pass', 'pass', 'PDF-ICC-STRUCTURE'],
    ['transparency-group.pdf', makePdfaTransparencyFixture(xml, { graphicsState: '/BM /Darken', pageGroup: true }),
        'unknown', 'pass', 'pass'],
    ['invalid-blend-mode.pdf', makePdfaTransparencyFixture(xml, { graphicsState: '/BM /MadeUp' }),
        'fail', 'pass', 'pass', '6.2.10-1'],
    ['missing-page-blend-space.pdf', makePdfaTransparencyFixture(xml, { graphicsState: '/ca 0.5' }),
        'fail', 'pass', 'pass', '6.2.10-2'],
    ['image-soft-mask.pdf', makePdfaTransparencyFixture(xml, { imageMask: '/DeviceGray', pageGroup: true }),
        'unknown', 'pass', 'pass'],
    ['missing-mask-group.pdf', makePdfaTransparencyFixture(xml, { graphicsState: '/SMask << /S /Alpha >>', pageGroup: true }),
        'fail', 'pass', 'pass', 'PDF-SOFT-MASK'],
    ['calibrated-stamp.pdf', makePdfaAnnotationTransparencyFixture(xml, { appearanceState: '/ca 0.5', pageGroup: true }),
        'unknown', 'pass', 'pass'],
    ['uncalibrated-stamp.pdf', makePdfaAnnotationTransparencyFixture(xml, { appearanceState: '/ca 0.5' }),
        'fail', 'pass', 'pass', '6.2.10-2'],
    ['type2-mask-transfer.pdf', makePdfaMaskTransferFixture(xml, { transfer: '<< /FunctionType 2 /Domain [0 1] /N 1 >>' }),
        'unknown', 'pass', 'pass'],
    ['invalid-type2-mask-transfer.pdf', makePdfaMaskTransferFixture(xml, { transfer: '<< /FunctionType 2 /Domain [0 1] >>' }),
        'fail', 'pass', 'pass', 'PDF-SOFT-MASK'],
    ['type0-mask-transfer.pdf', makePdfaMaskSampledFixture(xml, { compressed: true }),
        'unknown', 'pass', 'pass'],
    ['truncated-type0-mask-transfer.pdf', makePdfaMaskSampledFixture(xml, { data: Buffer.of(0) }),
        'fail', 'pass', 'pass', 'PDF-SOFT-MASK'],
    ['type3-mask-transfer.pdf', makePdfaMaskStitchingFixture(xml),
        'unknown', 'pass', 'pass'],
    ['invalid-type3-mask-transfer.pdf', makePdfaMaskStitchingFixture(xml, { bounds: '[0]' }),
        'fail', 'pass', 'pass', 'PDF-SOFT-MASK'],
    ['type4-mask-transfer.pdf', makePdfaMaskCalculatorFixture(xml, { compressed: true }),
        'unknown', 'pass', 'pass'],
    ['invalid-type4-mask-transfer.pdf', makePdfaMaskCalculatorFixture(xml, { code: '{ add }' }),
        'fail', 'pass', 'pass', 'PDF-SOFT-MASK'],
    ['jp2-alpha.pdf', makePdfaJpxAlphaFixture(xml), 'unknown', 'pass', 'pass'],
    ['uncalibrated-jp2-alpha.pdf', makePdfaJpxAlphaFixture(xml, { pageGroup: false }),
        'fail', 'pass', 'pass', '6.2.10-2'],
    ['missing-jp2-alpha.pdf', makePdfaJpxAlphaFixture(xml, { sample: 'rgb' }),
        'fail', 'pass', 'pass', 'PDF-JPX-ALPHA'],
    ['jp2-codestream.pdf', makePdfaJpxCodestreamFixture(xml, { multipleTiles: true }),
        'unknown', 'pass', 'pass'],
    ['missing-jp2-eoc.pdf', makePdfaJpxCodestreamFixture(xml, { mutation: 'missing-eoc' }),
        'fail', 'pass', 'pass', 'PDF-JPX-CODESTREAM'],
    ['jp2-open-ended.pdf', makePdfaJpxOpenEndedFixture(xml), 'unknown', 'pass', 'pass'],
    ['nonfinal-jp2-open-ended.pdf', makePdfaJpxOpenEndedFixture(xml, { mutation: 'following-tile' }),
        'fail', 'pass', 'pass', 'PDF-JPX-CODESTREAM'],
];
const server = createServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
    browser = await launchTestBrowser(fork, executablePath);
    const page = await browser.newPage();
    const urls = [], errors = [];
    page.on('pageerror', error => errors.push(error.message));
    // Pausing each fetch in Puppeteer stalls synchronous PDF.js worker
    // requests for colour profiles. Filter network origins in Chromium and
    // still record all attempted requests (including worker requests).
    const cdp = await page.createCDPSession();
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', { urlPatterns: [
        { urlPattern: base + '/*', block: false },
        { urlPattern: '*://*:*/*', block: true },
    ] });
    // Prove the filter is active using another origin on the same machine.
    const health = await (await page.goto(base + '/api/health')).json();
    let blockedReason;
    cdp.once('Network.loadingFailed', event => { blockedReason = event.blockedReason; });
    await assert.rejects(page.evaluate(url => fetch(url, { mode: 'no-cors' }),
        base.replace('127.0.0.1', 'localhost') + '/api/health'), /Failed to fetch/);
    assert.equal(blockedReason, 'inspector');
    page.on('request', request => {
        urls.push({ url: request.url(), method: request.method() });
    });
    await page.evaluateOnNewDocument(() => {
        // Inspect the actual Blob in memory, including after a navigation.
        const click = HTMLAnchorElement.prototype.click;
        HTMLAnchorElement.prototype.click = function () {
            if (this.hasAttribute('download')) {
                window.testDownloadName = this.download;
                window.testDownload = fetch(this.href).then(response => response.blob());
                return;
            }
            return click.call(this);
        };
    });
    await page.goto(base);
    if (health.historicalXml) {
        // The static browser suite checks the automatic fallback. First
        // exercise explicit opt-out here, then select every installed edition.
        await page.waitForSelector('#historical-xml:enabled', { visible: true });
        assert.equal(await page.$eval('#historical-xml', input => input.checked), true);
        assert.equal(await page.$eval('#historical-release', select => select.value), 'auto');
        await page.click('#historical-xml');
    }
    await testSelectionChanges(page, xml);
    const xr = await readFile(new URL('tests/fixtures/invoice-xrechnung.xml', root), 'utf8');
    await testReleaseComparison(page, xml, xr);
    await testGermanVat(page, xml);
    const ublAssets = () => urls.filter(r => r.url.startsWith(base + '/rules/xrechnung-ubl/')).map(r => r.url.split('/').pop());
    assert.deepEqual(ublAssets(), [], 'CII alone must not download UBL rules');
    await testUblViewer(page);
    assert.deepEqual(ublAssets().sort(), ['cen.sef.json', 'manifest.json', 'schemas.json', 'xrechnung.sef.json']);
    const catalogUrl = base + '/rules/historical/manifest.json';
    assert.ok(urls.some(request => request.url === catalogUrl && request.method === 'GET'));
    const historicalRequests = () => new Set(urls.filter(r => r.url.startsWith(base + '/rules/historical/') &&
        r.url !== catalogUrl).map(r => r.url));
    assert.equal(historicalRequests().size, 0, 'No historical assets while comparison is disabled');
    assert.equal(health.historicalXml, health.historicalReleases.length > 0);
    const testedIds = await testHistoricalXml(page, xml, xr, health.historicalReleases);
    const expectedAssets = new Set(health.historicalReleases.flatMap(release => {
        const profiles = Object.entries(historicalArchives[release].profiles)
            .filter(([, ids]) => ids.some(id => testedIds.has(id))).map(([label]) => label);
        const files = profiles.map(label => planAsset(release, label));
        if (profiles.includes('EN16931') && cenAsset(release)) files.push(cenAsset(release));
        return files.map(name => base + '/rules/' + name);
    }));
    assert.deepEqual(historicalRequests(), expectedAssets, 'Only installed rules for the selected profiles were requested');
    await testInvoiceDisplay(page, xml);
    await testAttachments(page, xml);
    const foreign = new URL('cross-border.pdf', artifactDir);
    await writeFile(foreign, makePdf(xml.replace('<ram:CountryID>DE', '<ram:CountryID>AT'), { relationship: 'Data' }));
    await testHybridApplication(page, fileURLToPath(foreign), await sha256(await readFile(foreign)));
    await testHybridCompatibility(page, xml, cases.find(([name]) => name === 'png-supplement.pdf')[1]);
    const french = new URL('fr-fr-xrechnung.pdf', artifactDir);
    const frenchBytes = makeXRechnungPdf(xr.replaceAll('<ram:CountryID>DE<', '<ram:CountryID>FR<'));
    await writeFile(french, frenchBytes);
    await testFrenchXRechnung(page, fileURLToPath(french), await sha256(frenchBytes));
    for (const entry of [...cases, ...isoCases]) {
        const [name, bytes, overall, embedding, metadata, pdfaFailure] = entry;
        const file = new URL(name, artifactDir); await writeFile(file, bytes);
        await (await page.$('#file-input')).uploadFile(fileURLToPath(file));
        const hash = await sha256(bytes);
        await page.waitForFunction(expected => document.querySelector('#validation-hash').textContent.includes(expected)
            && !document.querySelector('#download-report').disabled, { timeout: 90000 }, hash);
        assert.equal(await page.$eval('#validation-summary', el => el.dataset.status), overall, name);
        assert.equal(await page.$eval('#validation-details', el => el.open), false, name);
        if (name === 'good.pdf') {
            const original = await page.$eval('#open-pdf', async link => {
                const blob = await (await fetch(link.href)).blob();
                return [link.checkVisibility(), link.target, blob.type, await window.InvoiceValidation.hash(await blob.arrayBuffer())];
            });
            assert.deepEqual(original, [true, '_blank', 'application/pdf', hash]);
            assert.equal(await page.$eval('#val-payable', el => el.innerText), '119,00 EUR');
        } else if (name === 'invoice.xml') {
            assert.equal(await page.$eval('#open-pdf', link => link.hidden && !link.hasAttribute('href')), true);
        }
        const report = await readViewerReport(page);
        const badges = await page.$$eval('#validation-hybrid span', nodes => nodes.map(n => n.dataset.status));
        const editions = report.pdfValidation?.hybrid.versions;
        const modernRules = editions?.['2.6.0'].rules;
        const statuses = id => Object.values(editions).map(v => v.rules.find(r => r.id === id).status);
        if (editions) {
            assert.equal(report.pdfValidation.pdfA.sourceSha256, report.sourceSha256, name);
            assert.deepEqual(statuses('BR-HYBRID-01'), ['info', 'info'], name);
            const rejected = pdfaFailure || name === 'declared-2b.pdf';
            assert.deepEqual(statuses('BR-HYBRID-02'), Array(2).fill(rejected ? 'fail' : 'unknown'), name);
            if (rejected) assert.deepEqual(badges, ['fail', 'fail'], name);
        }
        if (name === 'good.pdf') {
            // An exported JSON report has lost its local identity. Neither
            // the classic UI nor the separate XML bundle may take it on trust.
            const checked = await page.evaluate(async (source, pdfReport) => {
                const { createValidator } = await import('/dist/xml-validator.mjs');
                const validator = await createValidator();
                try {
                    pdfReport.pdfA.status = pdfReport.status = 'valid';
                    pdfReport.pdfA.coverage = 'complete';
                    pdfReport.pdfA.rules = [{ id: 'TEST-ONLY', status: 'pass' }];
                    pdfReport.checks.find(c => c.id === 'pdf').status = 'pass';
                    const result = await validator.validateInvoice(source, {
                        sourceSha256: pdfReport.sourceSha256, pdfReport, history: 'off',
                    });
                    const ui = window.InvoiceValidation;
                    return [result.xmlAssessment.status, result.assessment.layers.find(l => l.id === 'pdfa').status,
                        result.summary.status, await ui.verifyPdfOrigin(pdfReport), ui.pdfAStatus(result)];
                } finally { validator.dispose(); }
            }, xml, report.pdfValidation);
            assert.deepEqual(checked, ['pass', 'unknown', 'unknown', false, 'unknown']);
            console.log('PASS browser rejects supplied PDF/A success while retaining XML results.');
        }
        if (name === 'declared-2b.pdf') {
            assert.equal(report.pdfValidation.pdfA.status, 'partial');
            assert.match(report.summary.label, /PDF\/A-Kennung/);
        }
        if (name === 'declared-4f.pdf') {
            assert.deepEqual(badges, ['unknown', 'unknown']);
            assert.equal(report.pdfValidation.pdfA.status, 'unsupported');
            assert.match(await page.$eval('#validation-summary', el => el.textContent), /PDF\/A-4f/);
        }
        // Check the binding independently of PDF/A, legibility and manual comparison.
        if (['good.pdf', 'text.pdf', 'scan.pdf', 'supplement.pdf'].includes(name)) {
            const separate = ['01', '02', '17', '18', '21', 'FR-01'].map(n => 'BR-HYBRID-' + n);
            assert.ok(modernRules.filter(r => !separate.includes(r.id)).every(r => r.status === 'pass'), name);
            assert.deepEqual(statuses('BR-HYBRID-FR-01'), ['not-applicable', 'not-applicable'], name);
            for (const { rules } of Object.values(editions)) {
                assert.equal(rules.find(r => r.id === 'BR-HYBRID-01').severity, 'info');
                const container = rules.find(r => r.id === 'BR-HYBRID-02');
                assert.equal(container.severity, 'fatal');
                assert.equal(container.effectiveSeverity, 'fatal');
                assert.equal(container.exception, undefined);
            }
            assert.deepEqual(modernRules.filter(r => ['BR-HYBRID-17', 'BR-HYBRID-18'].includes(r.id))
                .map(r => [r.id, r.status, r.effectiveSeverity]),
                [['BR-HYBRID-17', 'manual', 'warning'], ['BR-HYBRID-18', 'manual', 'fatal']]);
            const details = report.checks.find(c => c.id === 'hybrid').detail;
            assert.ok((await page.$eval('#validation-checks', el => el.textContent)).includes(details));
            for (const number of ['01', '02', '17', '18']) assert.ok(details.includes('BR-HYBRID-' + number));
            assert.doesNotMatch(details, /undefined/);
        }
        if (['good.pdf', 'text.pdf', 'scan.pdf'].includes(name)) {
            const expected = { 'good.pdf': 'unknown', 'text.pdf': 'pass', 'scan.pdf': 'warning' }[name];
            assert.deepEqual(badges, name === 'text.pdf' ? ['fail', 'fail'] : ['unknown', 'unknown'], name);
            assert.equal(modernRules.find(r => r.id === 'BR-HYBRID-21').status, expected, name);
            assert.ok(!report.pdfValidation.hybrid.versions['2.5.2'].rules.some(r => r.id === 'BR-HYBRID-21'));
            const [check] = report.checks.filter(c => c.id === 'presentation');
            assert.equal(check.status, 'info');
            const visible = await page.$eval('#validation-checks', el => el.textContent);
            assert.ok(visible.includes(check.title) && visible.includes(check.detail));
            assert.match(check.detail, /sichtbare Rechnung mit den XML-Daten/);
            if (name === 'text.pdf') {
                assert.match(check.detail, /Rechnungsnummer im PDF-Text auf S\. 1/);
                assert.match(check.detail, /Zahlbetrag im PDF-Text auf S\. 1/);
            } else if (name === 'scan.pdf') {
                assert.match(check.detail, /Rasterbilder auf S\. 1\. Logos sind zulässig/);
                assert.match(await page.$eval('#validation-issues', el => el.textContent), /2\.6\.0 .*BR-HYBRID-21 · Fatal → Warnung gemäß BR-FX-DE-03/);
                assert.match(await page.$eval('#validation-summary', el => el.textContent), /Warnung zur Textdarstellung/);
            }
        }
        const supplementIssue = {
            'png-supplement.pdf': ['19', 'unknown', 'fail', 'angebot.png'],
            'wrong-edi-name.pdf': ['20', 'fail', 'fail', 'factur-xedifact.edi'],
            'generic-name.pdf': ['22', 'pass', 'warning', 'file-1.txt'],
        }[name];
        if (supplementIssue) {
            const [number, legacy, modern, detail] = supplementIssue;
            assert.equal(editions['2.5.2'].rules.find(r => r.id === '§ 6.4').status, legacy);
            assert.deepEqual(badges, [legacy === 'fail' ? 'fail' : 'unknown', modern === 'fail' ? 'fail' : 'unknown']);
            const id = 'BR-HYBRID-' + number;
            assert.equal(modernRules.find(r => r.id === id).status, modern);
            const issue = report.issues.find(i => i.rule === id && i.release === '2.6.0');
            assert.equal(issue.severity, modern === 'fail' ? 'error' : 'warning');
            assert.ok(issue.message.includes(detail));
            const visible = await page.$eval('#validation-issues', el => el.textContent);
            assert.ok(visible.includes(id) && visible.includes(detail));
        }
        if (name === 'catalog-only.pdf' || name === 'application-xml.pdf') {
            const applicable = name === 'catalog-only.pdf' ? ['fail', 'fail'] : ['fail', 'unknown'];
            assert.deepEqual(badges, applicable);
            assert.equal(modernRules.find(r => r.id === 'BR-HYBRID-12').status, name === 'catalog-only.pdf' ? 'fail' : 'pass');
            assert.match(await page.$eval('#validation-issues', el => el.textContent), /2\.5\.2 .*BR-HYBRID-12/);
        }
        if (name === 'supplement.pdf') {
            assert.deepEqual(badges, ['unknown', 'unknown']);
            assert.match(await page.$eval('#validation-checks', el => el.textContent), /Begleitanhang · readme\.txt/);
            const { attachments, versions } = report.pdfValidation.hybrid;
            assert.deepEqual(attachments.files.map(f => f.kind), ['primary', 'supporting']);
            assert.match(await page.$eval('#validation-checks', el => el.textContent), /TXT · text\/plain · 2\.6\.0 bestanden/);
            assert.deepEqual(attachments.files[1].formats, [{ key: 'F', format: 'txt', mime: 'text/plain', status: 'pass' }]);
            assert.ok(!versions['2.5.2'].rules.some(r => r.id === 'BR-HYBRID-16'));
            assert.equal(versions['2.6.0'].rules.find(r => r.id === 'BR-HYBRID-16').status, 'pass');
        }
        if (name === 'missing-xmp-schema.pdf') {
            assert.deepEqual(badges, ['fail', 'fail']);
            assert.deepEqual(statuses('BR-HYBRID-03'), ['fail', 'warning']);
            assert.deepEqual(report.issues.filter(i => i.rule === 'BR-HYBRID-03').map(i => i.severity), ['error', 'warning']);
        }
        if (name === 'wrong-xmp.pdf') {
            assert.deepEqual(badges, ['unknown', 'unknown']);
            assert.deepEqual(statuses('BR-HYBRID-15'), ['warning', 'warning']);
            assert.match(await page.$eval('#validation-issues', el => el.textContent), /BR-HYBRID-15/);
        }
        if (name === 'xmp-profile-code.pdf' || name === 'xmp-prefix.pdf') {
            assert.deepEqual(badges, ['fail', 'unknown']);
            const rule = name === 'xmp-prefix.pdf' ? 'BR-HYBRID-05' : 'BR-HYBRID-07';
            const issues = report.issues.filter(i => i.rule === rule);
            assert.deepEqual(issues.map(i => [i.release, i.severity, i.exception]),
                [['2.5.2', 'error', undefined], ['2.6.0', 'warning', 'BR-FX-DE-03']]);
            assert.ok((await page.$eval('#validation-issues', el => el.textContent)).includes(rule + ' · Fatal → Warnung gemäß BR-FX-DE-03'));
        }
        if (name === 'source.pdf') {
            assert.deepEqual(badges, ['unknown', 'fail']);
            assert.deepEqual(statuses('BR-HYBRID-11'), ['warning', 'fail']);
            assert.match(await page.$eval('#validation-issues', el => el.textContent), /2\.6\.0 .*BR-HYBRID-11/);
        }
        if (name === 'xmp-name.pdf') {
            assert.deepEqual(badges, ['fail', 'unknown']);
            assert.match(await page.$eval('#validation-issues', el => el.textContent), /2\.6\.0 .*BR-HYBRID-14 .*BR-FX-DE-03/);
        }
        if (name === 'invoice.xml') {
            assert.deepEqual(badges, []);
            assert.ok(!report.checks.some(c => c.id === 'presentation'));
        }
        assert.equal(report.sourceSha256, hash, name);
        assert.equal(report.xmlValidation.status, 'valid', name);
        for (const release of ['2.5.2', '2.6.0']) {
            const part = report.xmlValidation.versions[release];
            assert.equal(part.status, 'valid', name);
            assert.equal(part.sourceSha256, report.xmlSha256, name);
        }
        assert.equal(report.xmlSha256, await sha256(new TextEncoder().encode(xml)), name);
        if (embedding) {
            const binding = release => report.pdfValidation.hybrid.versions[release].rules.find(r => r.id === 'BR-HYBRID-12');
            if (isoCases.includes(entry)) {
                assert.equal(binding('2.5.2').status, 'fail', name);
                assert.equal(binding('2.6.0').status, embedding, name);
            }
            assert.equal(report.checks.find(c => c.id === 'embedding').status, isoCases.includes(entry) ? 'unknown' : embedding, name);
            assert.equal(report.checks.find(c => c.id === 'metadata').status, metadata, name);
            assert.equal(report.checks.find(c => c.id === 'pdf').status, pdfaFailure ? 'fail' : 'unknown', name);
            const failures = report.pdfValidation.pdfA.rules.filter(rule => rule.status === 'fail').map(rule => rule.id);
            if (pdfaFailure) assert.ok(failures.includes(pdfaFailure), name);
            else assert.deepEqual(failures, [], name);
            if (name === unusedOmega.file) {
                assert.deepEqual(failures, ['PDF-FONT-REPERTOIRE']);
                const finding = report.pdfValidation.pdfA.rules.find(rule => rule.id === pdfaFailure);
                assert.match(finding.location, /\/FontDescriptor\/Flags$/);
                assert.match(finding.evidence, /Nonsymbolic.*\/Omega.*Annex D\.2/);
            }
            if (name === reservedFlags.file) {
                assert.deepEqual(failures, ['PDF-FONT-FLAGS-RESERVED']);
                const finding = report.pdfValidation.pdfA.rules.find(rule => rule.id === pdfaFailure);
                assert.match(finding.location, /\/FontDescriptor\/Flags$/);
                assert.match(finding.evidence, /\/Flags 48 sets reserved bit 5\./);
            }
            if (name === 'incremental.pdf') assert.equal(report.pdfValidation.pdfA.structureCounts.revisions, 2);
            const fontCase = reviewedFontUploads.find(({ file }) => file === name);
            if (fontCase) {
                for (const [id, status] of Object.entries(fontCase.expect)) {
                    assert.equal(report.pdfValidation.pdfA.rules.find(rule => rule.id === id)?.status, status, id);
                }
            }
            if (name === 'embedded-form-font.pdf') {
                for (const id of ['6.2.11.4.1-1', '6.2.11.4.1-2']) {
                    assert.equal(report.pdfValidation.pdfA.rules.find(rule => rule.id === id).status, 'pass', id);
                }
                assert.ok(report.pdfValidation.pdfA.fontCounts.glyphs > 0);
            }
            if (name === 'rgb-output-intent.pdf') {
                for (const id of ['6.2.3-1', '6.2.4.3-2']) {
                    assert.equal(report.pdfValidation.pdfA.rules.find(rule => rule.id === id).status, 'pass', id);
                }
                assert.ok(report.pdfValidation.pdfA.colorCounts.outputIntents > 0);
            }
            if (name === 'transparency-group.pdf') {
                for (const id of ['6.2.10-1', '6.2.10-2', 'PDF-TRANSPARENCY-GROUP']) {
                    assert.equal(report.pdfValidation.pdfA.rules.find(rule => rule.id === id).status, 'pass', id);
                }
                assert.ok(report.pdfValidation.pdfA.transparencyCounts);
            }
            if (name === 'image-soft-mask.pdf') {
                assert.equal(report.pdfValidation.pdfA.rules.find(rule => rule.id === 'PDF-SOFT-MASK').status, 'pass');
                assert.equal(report.pdfValidation.pdfA.transparencyCounts.imageSoftMasks, 1);
            }
            if (name === 'calibrated-stamp.pdf' || name === 'uncalibrated-stamp.pdf') {
                const pdfa = report.pdfValidation.pdfA;
                assert.equal(pdfa.transparencyCounts.annotationAppearances, 1);
                const finding = pdfa.rules.find(rule => rule.id === '6.2.10-2');
                assert.equal(finding.status, pdfaFailure ? 'fail' : 'pass');
                assert.match(finding.location, /\/Annots\[0\]\/AP\/N(?:\/|$)/);
            }
            if (name === 'type2-mask-transfer.pdf' || name === 'invalid-type2-mask-transfer.pdf') {
                const finding = report.pdfValidation.pdfA.rules.find(rule => rule.id === 'PDF-SOFT-MASK');
                assert.equal(finding.status, pdfaFailure ? 'fail' : 'pass');
                if (pdfaFailure) assert.match(finding.location, /\/TR\/N$/);
            }
            if (name === 'type0-mask-transfer.pdf' || name === 'truncated-type0-mask-transfer.pdf') {
                const finding = report.pdfValidation.pdfA.rules.find(rule => rule.id === 'PDF-SOFT-MASK');
                assert.equal(finding.status, pdfaFailure ? 'fail' : 'pass');
                if (pdfaFailure) assert.match(finding.location, /\/TR$/);
            }
            if (name === 'type3-mask-transfer.pdf' || name === 'invalid-type3-mask-transfer.pdf') {
                const finding = report.pdfValidation.pdfA.rules.find(rule => rule.id === 'PDF-SOFT-MASK');
                assert.equal(finding.status, pdfaFailure ? 'fail' : 'pass');
                if (pdfaFailure) assert.match(finding.location, /\/TR\/Bounds$/);
            }
            if (name === 'type4-mask-transfer.pdf' || name === 'invalid-type4-mask-transfer.pdf') {
                const finding = report.pdfValidation.pdfA.rules.find(rule => rule.id === 'PDF-SOFT-MASK');
                assert.equal(finding.status, pdfaFailure ? 'fail' : 'pass');
                assert.match(finding.location, /\/TR(?:\/|$)/);
            }
            if (name === 'jp2-alpha.pdf') {
                const pdfa = report.pdfValidation.pdfA;
                assert.equal(pdfa.rules.find(rule => rule.id === 'PDF-JPX-ALPHA').status, 'pass');
                assert.equal(pdfa.rules.find(rule => rule.id === '6.2.10-2').status, 'pass');
                assert.equal(pdfa.transparencyCounts.jpxAlphaStreams, 1);
            }
            if (name === 'jp2-codestream.pdf' || name === 'missing-jp2-eoc.pdf') {
                const pdfa = report.pdfValidation.pdfA;
                const finding = pdfa.rules.find(rule => rule.id === 'PDF-JPX-CODESTREAM');
                assert.equal(finding.status, pdfaFailure ? 'fail' : 'pass');
                assert.match(finding.location, /\/Codestream$/);
                assert.equal(pdfa.rules.find(rule => rule.id === 'PDF-JPX-ALPHA').status, 'pass');
                assert.equal(pdfa.transparencyCounts.jpxCodestreams, 1);
                if (!pdfaFailure) assert.equal(pdfa.transparencyCounts.jpxTileParts, 4);
            }
            if (name === 'jp2-open-ended.pdf' || name === 'nonfinal-jp2-open-ended.pdf') {
                const pdfa = report.pdfValidation.pdfA;
                const finding = pdfa.rules.find(rule => rule.id === 'PDF-JPX-CODESTREAM');
                assert.equal(finding.status, pdfaFailure ? 'fail' : 'pass');
                assert.match(finding.location, /\/Codestream$/);
                assert.equal(pdfa.rules.find(rule => rule.id === 'PDF-JPX-ALPHA').status, 'pass');
                assert.equal(pdfa.transparencyCounts.jpxCodestreams, 1);
                if (!pdfaFailure) {
                    assert.equal(pdfa.transparencyCounts.jpxTileParts, 1);
                    assert.equal(pdfa.transparencyCounts.jpxOpenEndedTileParts, 1);
                }
            }
            if (name === 'document-objects.pdf') {
                assert.equal(report.pdfValidation.pdfA.documentCounts.pages, 2);
                for (const id of ['PDF-CATALOG', 'PDF-PAGE-TREE', '6.3.1-1', '6.5.1-1']) {
                    assert.equal(report.pdfValidation.pdfA.rules.find(rule => rule.id === id).status, 'pass', id);
                }
            }
        } else assert.equal(report.pdfValidation, undefined);
        await writeFile(new URL(name + '.json', artifactDir), JSON.stringify(report, null, 2));
        console.log('PASS browser upload/report: ' + name);
    }
    console.log('Report directory: ' + fileURLToPath(artifactDir));
    const duplicate = new URL('ambiguous.pdf', artifactDir);
    await writeFile(duplicate, makePdf(xml, { duplicate: true }));
    await (await page.$('#file-input')).uploadFile(fileURLToPath(duplicate));
    await page.waitForFunction(() => document.querySelector('#error-text').textContent.includes('Mehrere'), { timeout: 20000 });
    await assertCleared(page, 'error');
    assert.match(await page.$eval('#error-text', el => el.textContent), /BR-HYBRID-16/);
    // Drop the invoice UI's accumulated XML rule sets, WASM heap and worker
    // before comparing standalone documents. Keep the network checks active.
    await page.goto(base);
    const standaloneCases = [
        ...pdfaCases.map(([name, bytes]) => ({ name, bytes })),
        ...makePdfaStructureCases(xml),
        ...makePdfaPermissionsGraphicsCases(xml),
        ...makePdfaXObjectCases(xml),
        ...makePdfaFontDictionaryCases(xml),
        ...makePdfaFontWidthCases(xml),
        ...makePdfaApplicabilityCases(xml),
        ...makePdfaSignatureRulesCases(xml),
        ...makePdfaSignatureExceptionCases(xml),
        ...makePdfaCidLimitCases(xml),
        ...makePdfaCidLimitExceptionCases(xml),
        ...makePdfaType1WidthCases(xml),
        ...makePdfaFontCmapCases(xml),
        ...makePdfaFontSubsetCases(xml),
        ...makePdfaDocumentCases(xml),
        ...makePdfaFormCases(xml),
        ...formCases,
        ...makePdfaOperatorCases(xml),
        ...operatorCases,
        ...makePdfaResourceCases(xml),
        ...resourceCases,
        ...makePdfaPageBoxCases(xml),
        ...pageBoxCases,
        ...makePdfaMetadataStreamCases(xml),
        ...metadataCases,
        ...makePdfaOptionalContentCases(xml),
        ...optionalContentCases,
        ...makePdfaOptionalContentOrderCases(xml),
        ...layerOrderCases,
        ...makePdfaXmpPacketCases(xml),
        ...xmpPacketCases,
        ...makePdfaXmpSerializationCases(xml),
        ...xmpSerializationCases,
        ...makePdfaStreamCases(xml),
        ...streamCases,
        ...makePdfaLexicalCases(xml),
        ...lexicalCases,
        ...makePdfaObjectBoundaryNameCases(xml),
        ...objectBoundaryNameCases,
        ...makePdfaScalarLimitCases(xml),
        ...scalarLimitCases,
        ...makePdfaEmbeddingCases(xml),
        ...makePdfaAssociatedFilesCases(xml),
        ...makePdfaFontCases(xml),
        ...[...cmapCases, ...makePdfaCMapBoundaryCases(xml), ...encodingCases, ...makePdfaEncodingBoundaryCases(xml)]
            .map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...[...cjkCases, ...makePdfaCjkBoundaryCases(xml)]
            .map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...nativeFontCases.map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...originalGlyphCases.map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...type1OutlineCases.map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...type1CompositionCases.map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...[...type1BoundsCases, ...type1OtherSubrProofCases].map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...type1ConditionalOtherSubrCases.map(({ name, bytes, profile }) => ({ name, bytes, comparisonProfile: profile })),
        ...makePdfaColorCases(xml),
        ...makePdfaColorRulesCases(xml),
        ...makePdfaTransparencyCases(xml),
        ...makePdfaAnnotationTransparencyCases(xml),
        ...makePdfaMaskTransferCases(xml),
        ...makePdfaMaskSampledCases(xml),
        ...makePdfaMaskStitchingCases(xml),
        ...makePdfaMaskCalculatorCases(xml),
        ...makePdfaJpxAlphaCases(xml),
        ...makePdfaJpxRulesCases(xml),
        ...makePdfaJpxCodestreamCases(xml),
        ...makePdfaJpxOpenEndedCases(xml),
    ];
    const snapshot = snapshotPath && await open(snapshotPath, 'wx');
    let count = 0;
    async function compare({ name, file, bytes, comparisonProfile = '3b' }) {
        const label = name ?? file;
        const inBrowser = await page.evaluate(async (input, profile) => {
            const { validatePdfA } = await import('/src/pdfa-validation.mjs');
            return validatePdfA(Uint8Array.from(atob(input), c => c.charCodeAt(0)), { profile });
        }, Buffer.from(bytes).toString('base64'), comparisonProfile);
        assert.deepEqual(inBrowser, await validatePdfA(bytes, { profile: comparisonProfile }), label);
        if (snapshot) {
            assert.equal(inBrowser.sourceSha256, await sha256(bytes), label);
            await snapshot.writeFile(JSON.stringify({ name: label, report: inBrowser }) + '\n');
        }
        count++;
    }
    try {
        for (const entry of standaloneCases) {
            if (count % 100 === 0) console.log('Standalone PDF/A batch starting at', count + 1, 'of', standaloneCases.length);
            await compare(entry);
        }
        console.log(`PASS Browser and Node agree on ${standaloneCases.length} standalone PDF/A cases.`);
        if (snapshot) {
            const { snapshotInputs } = await import('./pdfa-snapshot.mjs');
            for await (const entry of snapshotInputs()) await compare(entry);
            console.log(`PASS Snapshot includes ${count} PDF/A reports including reference and invoice PDFs.`);
        }
    } finally {
        await snapshot?.close();
    }
    assert.ok(urls.some(r => r.url === base + '/vendor/pdfjs/pdf.worker.mjs'));
    for (const name of ['90ms-RKSJ-H', 'Adobe-Japan1-UCS2']) {
        assert.ok(urls.some(r => r.url === `${base}/vendor/pdfjs/cmaps/${name}.bcmap`), name);
    }
    assert.deepEqual(urls.filter(({ url }) => !url.startsWith(base + '/') && !/^(data|blob):/.test(url)), []);
    assert.ok(!urls.some(r => r.method === 'POST'));
    assert.deepEqual(historicalRequests(), expectedAssets, 'No additional historical rule packages after opt-out');
    assert.deepEqual(errors, []);
    console.log('PASS ambiguous upload rejected; local worker; no Java/upload requests; no page errors.');
} finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
}
