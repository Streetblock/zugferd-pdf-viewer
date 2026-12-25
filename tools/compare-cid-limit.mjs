// Compare the CID rule separately from the other font and rendering results.
import { readFile } from 'node:fs/promises';
import { makePdfaCidLimitCases } from '../tests/pdfa-cid-limit-cases.mjs';
import { makePdfaCmapApplicabilityCases } from '../tests/pdfa-cmap-applicability-cases.mjs';
import { comparePdfARulePairs } from './compare-pdfa-subset.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-cid-limit.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const inputs = [...makePdfaCmapApplicabilityCases(xml).filter(c => c.referenceCounts), ...makePdfaCidLimitCases(xml)];
const result = await comparePdfARulePairs({ inputs, snapshot, veraPdf, profile: '3u', ids: ['6.1.13-10'] });
console.log(JSON.stringify(result, null, 2));
