import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { loadFerdSamples } from '../tests/ferd-samples.mjs';
import { makePdfaDocumentReferenceCases } from '../tests/pdfa-document-cases.mjs';
import { makePdfaFormReferenceCases } from '../tests/pdfa-form-cases.mjs';
import { makePdfaOperatorReferenceCases } from '../tests/pdfa-operator-cases.mjs';
import { makePdfaResourceReferenceCases } from '../tests/pdfa-resource-cases.mjs';
import { makePdfaPageBoxReferenceCases } from '../tests/pdfa-page-box-cases.mjs';
import { makePdfaIdentificationPrefixCases } from '../tests/pdfa-identification-cases.mjs';
import { makePdfaMetadataStreamReferenceCases } from '../tests/pdfa-metadata-stream-cases.mjs';
import { makePdfaOptionalContentOrderReferenceCases, makePdfaOptionalContentReferenceCases } from '../tests/pdfa-optional-content-cases.mjs';
import { makePdfaXmpPacketReferenceCases, makePdfaXmpSerializationReferenceCases } from '../tests/pdfa-xmp-packet-cases.mjs';
import { makePdfaStreamReferenceCases } from '../tests/pdfa-stream-cases.mjs';
import { makePdfaLexicalReferenceCases } from '../tests/pdfa-lexical-cases.mjs';
import { makePdfaObjectBoundaryNameReferenceCases } from '../tests/pdfa-object-boundary-name-cases.mjs';
import { makePdfaScalarLimitReferenceCases } from '../tests/pdfa-scalar-limit-cases.mjs';
import {
    makePdfaCjkReferenceCases,
    makePdfaCMapReferenceCases,
    makePdfaEncodingReferenceCases,
    makePdfaFontFixture,
    makePdfaImplicitTrueTypeCases,
    makePdfaMissingProgramCases,
    makePdfaNativeFontReferenceCases,
    makePdfaNotdefReferenceCases,
    makePdfaOriginalGlyphReferenceCases,
    makePdfaRepertoireCases, makePdfaReservedFlagCases,
    makePdfaTrueTypeBoundaryCases,
    makePdfaTrueTypeComparisonCases,
    makePdfaType1BoundsReferenceCases,
    makePdfaType1CompositionReferenceCases,
    makePdfaType1ConditionalOtherSubrReferenceCases,
    makePdfaType1OtherSubrReferenceCases,
    makePdfaType1OutlineReferenceCases,
    makePdfaUnicodeCases,
    makePdfaUnicodeRangeCases,
    makePdfaUnicodeValueCases,
} from '../tests/pdfa-font-cases.mjs';

const archive = process.env.FERD_SAMPLES_ZIP
    ?? new URL('../../Referenzen/FeRD/Beispiele-ZUGFeRD-2.6.0-2026-12-02.zip', import.meta.url);
const output = new URL('../.test-artifacts/pdfa-3u-reference/', import.meta.url);
const { pdfs } = await loadFerdSamples(archive);
const invoice = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');

function fromArchive(name) {
    const sample = pdfs.find(pdf => pdf.name === name);
    assert.ok(sample, `FeRD-Muster fehlt: ${name}`);
    return sample.bytes;
}

function replaceBytes(bytes, original, replacement) {
    assert.equal(original.length, replacement.length, 'Die PDF-Byteoffsets müssen identisch bleiben.');
    const offset = bytes.indexOf(original);
    assert.ok(offset !== -1 && bytes.indexOf(original, offset + 1) === -1, `Eindeutige PDF-Zeichenfolge erwartet: ${original}`);
    const changed = Buffer.from(bytes);
    changed.write(replacement, offset, 'ascii');
    return changed;
}

const basic = fromArchive('BASIC/B01_Einfach/BASIC_Einfach_fx.pdf');
const en16931 = fromArchive('EN_16931/E26_Bruttopreisrechnung_Hotel/E26_01_Bruttopreisrechnung Hotel _fx.pdf');
const levelU = 'pdfaid:conformance="U"';
const part3 = 'pdfaid:part="3"';
const identification = `${part3} ${levelU}`;

const cases = {
    'basic-3u.pdf': basic,
    'en16931-3u.pdf': en16931,
    'missing-identification.pdf': replaceBytes(basic, identification, ' '.repeat(identification.length)),
    'wrong-part.pdf': replaceBytes(basic, part3, 'pdfaid:part="2"'),
    'lower-level.pdf': replaceBytes(basic, levelU, 'pdfaid:conformance="B"'),
    'unembedded-font.pdf': makePdfaFontFixture(invoice, { conformance: 'U' }),
    ...Object.fromEntries(makePdfaUnicodeCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaUnicodeRangeCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaUnicodeValueCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaCMapReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaEncodingReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaCjkReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaNativeFontReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaOriginalGlyphReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaTrueTypeBoundaryCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaType1OutlineReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaType1CompositionReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaType1BoundsReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaType1OtherSubrReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaType1ConditionalOtherSubrReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaIdentificationPrefixCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaDocumentReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaFormReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaOperatorReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaResourceReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaPageBoxReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaMetadataStreamReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaOptionalContentReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaOptionalContentOrderReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaXmpPacketReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaXmpSerializationReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaStreamReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaLexicalReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaObjectBoundaryNameReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
    ...Object.fromEntries(makePdfaScalarLimitReferenceCases(invoice).map(({ file, bytes }) => [file, bytes])),
};

await mkdir(output, { recursive: true });
for (const [name, bytes] of Object.entries(cases)) await writeFile(new URL(name, output), bytes);

const extra = new URL('../.test-artifacts/pdfa-truetype-reference/', import.meta.url);
for (const dir of ['inputs/', 'more/']) await mkdir(new URL(dir, extra), { recursive: true });
for (const { file, bytes } of makePdfaTrueTypeComparisonCases(invoice)) await writeFile(new URL(file, extra), bytes);

const notdef = new URL('../.test-artifacts/pdfa-notdef-reference/', import.meta.url);
await mkdir(notdef, { recursive: true });
for (const { file, bytes } of makePdfaNotdefReferenceCases(invoice)) await writeFile(new URL(file, notdef), bytes);

const noProgram = new URL('../.test-artifacts/pdfa-no-program/', import.meta.url);
await mkdir(noProgram, { recursive: true });
for (const { file, bytes } of makePdfaMissingProgramCases(invoice)) await writeFile(new URL(file, noProgram), bytes);

const implicit = new URL('../.test-artifacts/pdfa-implicit-truetype/', import.meta.url);
await mkdir(implicit, { recursive: true });
for (const { file, bytes } of makePdfaImplicitTrueTypeCases(invoice)) await writeFile(new URL(file, implicit), bytes);

const reserved = new URL('../.test-artifacts/pdfa-reserved-flags/', import.meta.url);
await mkdir(reserved, { recursive: true });
for (const { file, bytes } of makePdfaReservedFlagCases(invoice)) await writeFile(new URL(file, reserved), bytes);
const repertoire = new URL('../.test-artifacts/pdfa-repertoire/', import.meta.url);
await mkdir(repertoire, { recursive: true });
for (const { file, bytes } of makePdfaRepertoireCases(invoice)) await writeFile(new URL(file, repertoire), bytes);
