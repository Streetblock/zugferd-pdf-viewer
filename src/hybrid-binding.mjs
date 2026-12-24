// Factur-X §6.2.1 requires document-level association and a usable EmbeddedFiles
// name tree. Keep parser limits and unrelated attachment defects out of -12.
const structuralErrors = new Map([
    ['invalid-names-dictionary', 'Das /Names-Verzeichnis ist kein Wörterbuch.'],
    ['invalid-name-tree-node', 'Ein Knoten im Namensbaum ist kein Wörterbuch.'],
    ['repeated-name-tree-node', 'Der Namensbaum enthält einen wiederholten oder zyklischen Knoten.'],
    ['mixed-name-tree-node', 'Ein Knoten im Namensbaum enthält gleichzeitig /Kids und /Names.'],
    ['invalid-name-tree-entries', 'Die Einträge im Namensbaum bilden kein Array.'],
    ['odd-name-tree-entries', 'Im Namensbaum fehlt ein Wert zu einem Schlüssel.'],
    ['invalid-name-tree-key', 'Ein Schlüssel im Namensbaum ist keine PDF-Zeichenfolge.'],
    ['invalid-name-tree-kids', 'Die untergeordneten Knoten im Namensbaum bilden kein Array.'],
    ['empty-name-tree-node', 'Ein Knoten im Namensbaum enthält weder /Kids noch /Names.'],
    ['invalid-associated-files', 'Der /AF-Eintrag im Dokumentkatalog ist kein Array.'],
    ['invalid-file-specification', 'Ein Verweis im Namensbaum oder Katalog-/AF führt zu keinem Dateiwörterbuch.'],
]);

export function inspectBinding(evidence, primary) {
    const problems = new Set();
    const unreadable = new Set(evidence.issues.filter(i => i.code === 'unreadable-object').map(i => i.path));
    for (const { code, path } of evidence.issues) {
        // A failed key lookup can also yield invalid-name-tree-key at the same path.
        if (unreadable.has(path)) continue;
        const message = structuralErrors.get(code);
        if (message) problems.add(message);
    }

    // Aliases are allowed. A repeated key is different from two distinct keys
    // pointing to one Filespec. Cross-file collisions are reported separately.
    const keys = new Set();
    for (const { key, fileId } of evidence.nameTreeEntries) {
        if (fileId !== primary.id || key?.type !== 'string') continue;
        if (keys.has(key.value)) problems.add('Ein Namensbaumschlüssel der Rechnung ist mehrfach vergeben.');
        keys.add(key.value);
    }

    // The tolerant parser can reuse a cached object by number. Its fileId
    // cannot override contradictory original object and generation numbers.
    const refs = new Set(primary.ref ? [primary.ref] : []);
    for (const { fileId, ref } of [...evidence.nameTreeEntries, ...(evidence.associatedFiles ?? [])]) {
        if (fileId === primary.id && ref) refs.add(ref);
    }
    if (refs.size > 1) {
        problems.add('Die Verweise zur Rechnungsdatei unterscheiden sich in Objektnummer oder Generation.');
    }
    return { problems: [...problems], ambiguous: problems.size > 0 };
}
