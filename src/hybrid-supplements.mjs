// Factur-X 1.10.0 §6.4 and Annex 4.g, p.112. Keep evidence for each
// Filespec and EF mapping, but report a rule only once per release.
const names = { ubl: 'factur-xubl.xml', edifact: 'factur-xedifact.edi' };
const reserved = new Set(['factur-x.xml', 'zugferd-invoice.xml', 'xrechnung.xml', ...Object.values(names)]);
const label = item => '„' + (item.filename || 'Datei ohne Namen') + '“';

function indicative(text) {
    // Conservative hints for -22. A meaningful /Desc can explain a generic
    // file name. No particular description, relationship or XMP is required.
    const stem = text?.trim().toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[\s._()-]+/g, '');
    return !!stem && /\p{L}/u.test(stem)
        && !/^(?:attachment|anlage|anhang|datei|file|document|dokument|scan|img|image|bild|data|daten|unnamed|untitled|supplement)\d*$/.test(stem);
}

function roleHint(item, files) {
    if (item.representations.length) return null;
    const filename = item.filename.toLowerCase();
    if (item.xmpTarget || reserved.has(filename)) return 'Bezeichnung oder XMP verwechselt die Anlage mit einer Rechnungsdarstellung.';
    if (item.conflictingNames || files.some(other => other !== item && filename && other.filename.toLowerCase() === filename)) {
        return 'Widersprüchliche oder mehrfach vergebene Dateinamen erschweren die Zuordnung.';
    }
    if (!indicative(filename) && !indicative(item.description)) return 'Der Zweck ist aus Dateiname und Beschreibung nicht erkennbar.';
    return null;
}

function result() {
    return { errors: [], open: [] };
}

function report(record, id, finding, success, compatibility) {
    const { errors, open } = finding;
    const satisfied = errors.length ? false : open.length ? null : true;
    record(id, 'embedding', satisfied, [...errors, ...open].join(' ') || success, compatibility);
}

export function checkSupplements(record, modern, attachments, application) {
    const extra = attachments.files.filter(item => item.id !== attachments.primaryId);
    const format = result(), naming = result(), purpose = result();
    let pngErrors = 0;
    if (attachments.inventoryIncomplete) {
        for (const finding of [format, naming, purpose]) finding.open.push('Der Bestand der Anhänge ist nicht vollständig prüfbar.');
    }
    for (const item of extra) {
        const name = label(item);
        if (!item.readable || !item.formats.length || item.formats.some(s => s.format === 'unknown')) {
            format.open.push(name + ' · Dateiformat nicht sicher bestimmbar.');
            naming.open.push(name + ' · Weitere Rechnungsdarstellung nicht sicher auszuschließen.');
            purpose.open.push(name + ' · Funktion nicht sicher feststellbar.');
        }
        for (const { key, format: kind, mime, status } of item.formats) {
            if (status === 'pass') continue;
            const source = name + ' · /EF/' + key + ' · ';
            if (status === 'unknown') {
                if (kind !== 'unknown') format.open.push(source + 'MIME-Typ und Inhalt sind nicht eindeutig abgleichbar.');
                continue;
            }
            // In 2.5.2 p.36 mentions PNG and DWG as examples, but the
            // exhaustive list on pp.36–37 omits both. Do not invent a verdict.
            if (!modern && (kind === 'png' && mime?.toLowerCase() === 'image/png' || kind === 'dwg' && mime)) {
                format.open.push(source + kind.toUpperCase() + ' wird in 2.5.2 als Beispiel genannt, fehlt aber in der abschließenden Liste.');
            } else if (['png', 'dwg', 'unsupported'].includes(kind)) {
                if (kind === 'png' && mime?.toLowerCase() === 'image/png' && !item.conflictingNames
                    && item.formats.every(entry => entry.format === 'png' && entry.mime?.toLowerCase() === 'image/png')) pngErrors++;
                format.errors.push(source + (kind === 'unsupported' ? 'Dieses Format' : kind.toUpperCase()) + ' ist nach § 6.4 nicht zulässig.');
            } else {
                format.errors.push(source + kind.toUpperCase() + ' erkannt. ' + (mime ? 'Unpassender MIME-Typ ' + mime + '.' : 'MIME-Typ fehlt.'));
            }
        }
        for (const representation of item.representations) {
            const expected = names[representation];
            if (item.conflictingNames || item.filename !== expected) {
                naming.errors.push(name + ' · Die ergänzende ' + representation.toUpperCase() + '-Darstellung muss „' + expected + '“ heißen.');
            }
            if (modern && item.xmpTarget) naming.errors.push(name + ' · Die ergänzende Darstellung ist in XMP als primäre Rechnung bezeichnet.');
        }
        if (modern) {
            const hint = roleHint(item, attachments.files);
            if (hint) purpose.errors.push(name + ' · ' + hint);
        }
    }
    if (!modern) {
        // The earlier edition contains mandatory prose but none of the three
        // new rule IDs. Keep this chapter finding separate from their severity.
        if (extra.length) report(record, '§ 6.4', {
            errors: [...format.errors, ...naming.errors], open: [...format.open, ...naming.open],
        }, 'Formate, MIME-Typen und Namen ergänzender Rechnungsdarstellungen geprüft.');
        return;
    }
    if (extra.length && application !== 'DE') {
        format.open.push('Weitere nationale Formatbeschränkungen außerhalb der deutschen Anwendung sind nicht geprüft.');
    }
    const empty = !extra.length && 'Keine weiteren Anhänge vorhanden.';
    // A waiver applies to the whole rule only if all of its findings are
    // unambiguous PNG cases. Never mask additional failures or missing evidence.
    const pngOnly = pngErrors > 0 && pngErrors === format.errors.length && !format.open.length;
    report(record, '19', format, empty || 'Die erkannten Formate und MIME-Typen entsprechen § 6.4.', pngOnly ? 'PNG' : undefined);
    report(record, '20', naming, empty || 'Keine falsche Benennung oder Primärzuordnung einer erkannten UBL- oder EDIFACT-Darstellung.');
    report(record, '22', purpose, empty || 'Die Begleitdateien sind anhand von Namen oder Beschreibung unterscheidbar. Bitte den Zweck inhaltlich prüfen.');
}
