// Run explicitly with an independently curated, anonymized local corpus.
import test from 'node:test';
import { verifyPracticeCorpus } from './practice-corpus.mjs';

test('Local anonymized XML from multiple producers agrees with recorded technical decisions', async t => {
    const { cases, vendors } = await verifyPracticeCorpus(process.env.PRACTICE_XML_DIR);
    t.diagnostic(cases + ' XML-Fälle mit ' + vendors + ' anonymen Herstellerkürzeln geprüft.');
});
