// Reproduce both the rule outcomes and the known differences in veraPDF 1.30.2.
import { readFile } from 'node:fs/promises';
import { makePdfaColorApplicabilityCases } from '../tests/pdfa-color-applicability-cases.mjs';
import { colorRuleIds, makePdfaColorRulesCases } from '../tests/pdfa-color-rules-cases.mjs';
import { comparePdfARulePairs } from './compare-pdfa-subset.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-color-rules.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const inputs = [...makePdfaColorApplicabilityCases(xml), ...makePdfaColorRulesCases(xml)];
const result = await comparePdfARulePairs({ inputs, snapshot, veraPdf, profile: '3b', ids: colorRuleIds });
console.log(JSON.stringify(result, null, 2));
