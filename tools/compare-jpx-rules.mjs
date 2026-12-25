// Compare each JPEG 2000 rule with the successful and failed checks of the
// pinned veraPDF PDF/A-3b profile. Zero checks do not constitute a pass.
import { readFile } from 'node:fs/promises';
import { jpxIds, makePdfaJpxReferenceCases } from '../tests/pdfa-jpx-reference-cases.mjs';
import { comparePdfARulePairs } from './compare-pdfa-subset.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-jpx-rules.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const inputs = makePdfaJpxReferenceCases(xml);
const result = await comparePdfARulePairs({ inputs, snapshot, veraPdf, profile: '3b', ids: jpxIds });
console.log(JSON.stringify(result, null, 2));
