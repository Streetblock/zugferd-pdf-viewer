// Include negative and inconclusive Type 1 cases outside the pinned 3u corpus.
import { readFile } from 'node:fs/promises';
import { comparePdfASubset } from './compare-pdfa-subset.mjs';
import {
    makePdfaType1BoundsCases, makePdfaType1CompositionCases,
    makePdfaType1ConditionalOtherSubrCases, makePdfaType1OtherSubrProofCases,
    makePdfaType1OutlineCases,
} from '../tests/pdfa-font-cases.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-type1-reference.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const inputs = [
    ...makePdfaType1OutlineCases(xml),
    ...makePdfaType1CompositionCases(xml),
    ...makePdfaType1BoundsCases(xml),
    ...makePdfaType1OtherSubrProofCases(xml),
    ...makePdfaType1ConditionalOtherSubrCases(xml),
];
const result = await comparePdfASubset({
    inputs, snapshot, veraPdf, profile: '3u',
    includeRule: id => id.startsWith('6.2.11.'),
});
console.log(JSON.stringify(result, null, 2));
