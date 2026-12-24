// Treat absent results, incomplete reports and skipped references as failures.
// Each test file is launched separately so a zero-test file cannot hide behind
// a successful suite. Only Node's top-level TAP summary counts.
export function completedTests(tap) {
    const number = name => {
        const matches = [...tap.matchAll(new RegExp('^# ' + name + ' ([0-9]+)\\r?$', 'gm'))];
        if (matches.length !== 1) throw new Error('Unvollständige Testzusammenfassung bei ' + name);
        return Number(matches[0][1]);
    };
    const total = number('tests');
    if (!Number.isSafeInteger(total) || total < 1 || number('pass') !== total
        || ['fail', 'cancelled', 'skipped', 'todo'].some(key => number(key) !== 0)) {
        throw new Error('Leere, fehlgeschlagene, abgebrochene oder ausgelassene Tests');
    }
    return total;
}

export function releaseFiles(scripts, practice) {
    // All toolchain and rule builds are separate setup steps. No implicit
    // downloads or regeneration of reference data during a release check.
    const groups = ['test:ferd:profiles', 'test:ferd:historical', 'test:kosit:historical', 'test:ferd:all',
        'test:kosit', 'test:kosit:variants', 'test:cen', 'test:en16931', 'test:reference', 'test:mustang:profiles', 'test'];
    if (practice) groups.push('test:practice');
    const files = groups.flatMap(name => {
        const command = scripts[name]?.split(' && ').at(-1);
        if (!/^node --test( tests\/[a-z0-9-]+\.test\.mjs)+$/.test(command)) {
            throw new Error('Testliste prüfen für ' + name);
        }
        return command.split(' ').slice(2);
    });
    if (new Set(files).size !== files.length) throw new Error('Doppelte Testdatei im Freigabelauf');
    return files;
}
