// Compare the JP2 subset of an agreed browser/Node snapshot with veraPDF.
// The local structural checks and veraPDF's profile verdict have distinct scopes.
import { readFile } from 'node:fs/promises';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';
import { makePdfaJpxAlphaCases } from '../tests/pdfa-jpx-alpha-cases.mjs';
import { makePdfaJpxCodestreamCases } from '../tests/pdfa-jpx-codestream-cases.mjs';
import { makePdfaJpxOpenEndedCases } from '../tests/pdfa-jpx-open-ended-cases.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-jpx-reference.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const inputs = [...makePdfaJpxAlphaCases(xml), ...makePdfaJpxCodestreamCases(xml), ...makePdfaJpxOpenEndedCases(xml)];
const result = await comparePdfASubset({
    inputs, snapshot, veraPdf, profile: '3b',
    includeRule: id => id.startsWith('PDF-JPX-'),
});
console.log(JSON.stringify(result, null, 2));
