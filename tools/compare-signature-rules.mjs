// Compare all three signature rules independently of other PDF/A diagnostics.
import { readFile } from 'node:fs/promises';
import { makePdfaSignatureApplicabilityCases } from '../tests/pdfa-signature-applicability-cases.mjs';
import { makePdfaSignatureRulesCases, signatureRuleIds } from '../tests/pdfa-signature-rules-cases.mjs';
import { comparePdfARulePairs } from './compare-pdfa-subset.mjs';

const [snapshot, veraPdf] = process.argv.slice(2);
if (!snapshot || !veraPdf) throw new Error('Usage: node tools/compare-signature-rules.mjs SNAPSHOT_JSONL VERAPDF');
const xml = await readFile(new URL('../tests/fixtures/invoice.xml', import.meta.url), 'utf8');
const inputs = [...makePdfaSignatureApplicabilityCases(xml).filter(c => c.referenceCounts),
    ...makePdfaSignatureRulesCases(xml)];
const result = await comparePdfARulePairs({ inputs, snapshot, veraPdf, profile: '3u', ids: signatureRuleIds });
console.log(JSON.stringify(result, null, 2));
