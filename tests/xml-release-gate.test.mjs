import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildValidatorBundle } from '../tools/validator-bundle.mjs';
import { completedTests, releaseFiles } from '../tools/xml-release-gate.mjs';

test('Release run never accepts empty, partial, duplicated, failed or skipped TAP summaries', () => {
    const ok = '# tests 2\n# pass 2\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';
    assert.equal(completedTests(ok), 2);
    assert.equal(completedTests(ok.replaceAll('\n', '\r\n')), 2);
    for (const bad of ['', ok + ok, ok.replaceAll('2', '0'), ok.replace('pass 2', 'pass 1'),
        ok.replace('# todo 0', ''), ...['fail', 'cancelled', 'skipped', 'todo'].map(k => ok.replace(k + ' 0', k + ' 1'))]) {
        assert.throws(() => completedTests(bad));
    }
});

test('Release scope includes pinned publishers, third-party oracles and explicit optional practice data', async () => {
    const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
    const files = releaseFiles(scripts, false);
    for (const name of ['ferd-profiles-reference', 'historical-201', 'kosit-historical-reference',
        'kosit-plausibility-reference', 'kosit-variants-reference', 'cen-reference', 'en16931-reference',
        'reference', 'mustang-profiles-reference', 'practice-corpus', 'xml-release-gate']) {
        assert.ok(files.includes('tests/' + name + '.test.mjs'), name);
    }
    assert.ok(!files.includes('tests/practice-reference.test.mjs'));
    assert.deepEqual(releaseFiles(scripts, true), files.concat('tests/practice-reference.test.mjs'));
    assert.throws(() => releaseFiles({ ...scripts, 'test:cen': 'node --test' }, false));
    assert.throws(() => releaseFiles({ ...scripts, 'test:cen': scripts['test:kosit'] }, false));
});

test('The distributed browser validator is byte-identical to a clean in-memory build', async () => {
    const { outputFiles } = await buildValidatorBundle({ write: false });
    assert.equal(outputFiles.length, 1);
    const shipped = await readFile(new URL('../dist/xml-validator.mjs', import.meta.url));
    assert.ok(shipped.equals(outputFiles[0].contents), 'Browser bundle out of date. Run npm run build.');
});
