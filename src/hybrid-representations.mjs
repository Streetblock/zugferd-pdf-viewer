// BR-HYBRID-16 concerns representations of one invoice, not the validity of
// the secondary syntax. Keep all identifiers transient, outside the report.
const CII = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
const RAM = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
const UDT = 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100';
const UBL = 'urn:oasis:names:specification:ubl:schema:xsd:';
const CBC = UBL + 'CommonBasicComponents-2';

function one(parent, ns, ...names) {
    if (!parent) return null;
    let found = null;
    for (const child of parent.children) {
        if (child.namespaceURI !== ns || !names.includes(child.localName)) continue;
        if (found) return null;
        found = child;
    }
    return found;
}

function value(node) {
    return node && !node.children.length ? node.textContent.trim() || null : null;
}

function date(iso) {
    if (!iso || !/^\d{4}-\d\d-\d\d$/.test(iso) || iso.startsWith('0000-')) return null;
    const time = Date.parse(iso + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === iso ? iso : null;
}

export function invoiceIdentity(doc) {
    const header = one(one(doc, CII, 'CrossIndustryInvoice'), CII, 'ExchangedDocument');
    const issued = one(one(header, RAM, 'IssueDateTime'), UDT, 'DateTimeString');
    const digits = issued?.getAttribute('format') === '102' ? value(issued) : null;
    return {
        kind: 'cii', id: value(one(header, RAM, 'ID')), type: value(one(header, RAM, 'TypeCode')),
        date: /^\d{8}$/.test(digits) ? date(digits.slice(0, 4) + '-' + digits.slice(4, 6) + '-' + digits.slice(6)) : null,
    };
}

// EN 16931 UBL BR-02 to BR-04 and BR-CL-01. The same number alone
// cannot establish even a consistent invoice header.
const ublTypes = {
    Invoice: new Set(('71 80 81 82 84 102 130 202 203 204 211 218 219 295 325 326 331 380 382 383 384 385 386 '
        + '387 388 389 390 393 394 395 456 457 471 472 473 500 501 502 503 527 553 575 623 633 751 780 817 870 875 876 877 935').split(' ')),
    CreditNote: new Set('81 83 261 262 296 308 381 396 420 458 532'.split(' ')),
};

export function ublIdentity(doc) {
    const root = doc?.documentElement;
    const tag = root?.localName;
    if (!Object.hasOwn(ublTypes, tag) || root.namespaceURI !== UBL + tag + '-2') return null;
    const code = one(root, CBC, 'InvoiceTypeCode', 'CreditNoteTypeCode');
    const type = value(code);
    return {
        kind: 'ubl', id: value(one(root, CBC, 'ID')), date: date(value(one(root, CBC, 'IssueDate'))),
        type: code?.localName === tag + 'TypeCode' && ublTypes[tag].has(type) ? type : null,
    };
}

// Read a bounded subset of UN/EDIFACT. UNA and release characters must
// be interpreted before looking for tags or counting segments (UNT 0074).
function* segments(text) {
    let pos = text.startsWith('UNA') ? 9 : 0;
    const advice = pos ? text.slice(3, 9) : ":+.? '";
    const [component, field, decimal, release, repeat, end] = advice;
    if (advice.length !== 6 || new Set(advice).size !== 6 || !/[.,]/.test(decimal)
        || /[\s\w]/.test(component + field + release + end) || repeat !== ' ') {
        yield null;
        return;
    }
    let count = 0;
    while (pos < text.length) {
        if (++count > 10000) { yield null; return; }
        while (text[pos] === '\r' || text[pos] === '\n') pos++;
        const start = pos;
        const parts = [];
        let current = '', components = [];
        while (pos < text.length) {
            const ch = text[pos++];
            if (pos - start > 8192 || parts.length > 64 || components.length > 16 || ch === '\r' || ch === '\n') { yield null; return; }
            if (ch === release) {
                if (![component, field, release, end].includes(text[pos])) { yield null; return; }
                current += text[pos++];
            } else if (ch === field || ch === end) {
                parts.push(components.length ? [...components, current] : current);
                current = '';
                components = [];
                if (ch === end) break;
            } else if (ch === component) {
                components.push(current);
                current = '';
            } else current += ch;
        }
        if (text[pos - 1] !== end || current || components.length || parts.length < 2 || !/^[A-Z]{3}$/.test(parts[0])) {
            yield null;
            return;
        }
        yield parts;
    }
}

// D.96A / D.01B INVOIC: UNH, then BGM (1004), then UNT with matching 0062.
// Accept only unambiguous single identifiers. Compound or repeated values,
// other messages, and incomplete or malformed framing stay inconclusive.
export function edifactIdentity(text) {
    const open = { kind: 'edifact', id: null };
    if (typeof text !== 'string' || text.length > 1048576 || /[^\x20-\x7e\r\n]/.test(text)) return open;
    let envelope, ref, id, first;
    let count = 0, different = false, closed = false;
    const messages = new Set();
    for (const fields of segments(text.trim())) {
        if (!fields || closed) return open;
        const [tag, a, b] = fields;
        if (tag === 'UNB' && !messages.size && !envelope && !ref) {
            envelope = fields[5];
            if (!Array.isArray(a) || !/^UNO[ABC]$/.test(a[0]) || !['1', '2', '3'].includes(a[1])
                || !b || !fields[3] || !Array.isArray(fields[4]) || typeof envelope !== 'string' || !envelope) return open;
        } else if (tag === 'UNZ' && envelope && !ref) {
            if (fields.length !== 3 || !/^\d{1,6}$/.test(a) || Number(a) !== messages.size || b !== envelope) return open;
            closed = true;
        } else if (tag === 'UNH' && !ref) {
            if (fields.length !== 3 || typeof a !== 'string' || !a.trim() || a.length > 14 || messages.has(a) || !Array.isArray(b)
                || b[0] !== 'INVOIC' || b[1] !== 'D' || !['96A', '01B'].includes(b[2]) || b[3] !== 'UN'
                || b.length > 5 || b.length === 5 && !/^[A-Z0-9]{1,6}$/.test(b[4])) return open;
            ref = a;
            count = 1;
        } else if (!ref || ['UNH', 'UNB', 'UNZ', 'UNG', 'UNE', 'UNA'].includes(tag)) return open;
        else if (++count === 2) {
            // Only rely on simple original invoices and credit notes.
            if (tag !== 'BGM' || fields.length > 4 || (fields.length === 4 && fields[3] !== '9')
                || !['380', '381'].includes(a) || typeof b !== 'string'
                || !b || b.length > 35 || b !== b.trim() || b.includes('*')) return open;
            id = b;
        } else if (tag === 'BGM') return open;
        else if (tag === 'UNT') {
            if (fields.length !== 3 || !/^\d{1,10}$/.test(a) || Number(a) !== count || b !== ref) return open;
            first ??= id;
            different ||= first !== id;
            messages.add(ref);
            ref = null;
        }
    }
    if (ref || !messages.size || (envelope && !closed)) return open;
    return { kind: 'edifact', id: first, different };
}

export function compareRepresentation(primary, secondary) {
    const edi = secondary?.kind === 'edifact';
    const format = edi ? 'EDIFACT' : 'UBL';
    if (edi && secondary.different) {
        return { status: 'fail', message: 'Die ergänzende EDIFACT-Datei enthält INVOIC-Nachrichten mit unterschiedlichen Rechnungsnummern.' };
    }
    if (!primary?.id || !secondary?.id) {
        return { status: 'unknown', message: 'Die Rechnungsnummern in CII und ' + format + ' lassen sich nicht eindeutig vergleichen.' };
    }
    if (primary.id !== secondary.id) {
        return { status: 'fail', message: 'Die ergänzende ' + format + '-Darstellung trägt eine andere Rechnungsnummer (BT-1).' };
    }
    if (edi) {
        return { status: 'unknown', message: 'Die EDIFACT-Rechnungsnummer stimmt überein. Für die Zuordnung sind weitere Angaben zu prüfen.' };
    }
    if (!primary.date || !primary.type || !secondary.date || !secondary.type) {
        return { status: 'unknown', message: 'Rechnungsdatum (BT-2) oder Rechnungsart (BT-3) lassen sich in CII und UBL nicht eindeutig feststellen.' };
    }
    const differences = [];
    if (primary.date !== secondary.date) differences.push('Rechnungsdatum (BT-2)');
    if (primary.type !== secondary.type) differences.push('Rechnungsart (BT-3)');
    if (differences.length) {
        return { status: 'unknown', message: 'Abweichung zwischen CII und UBL bei ' + differences.join(' und ') + '. Bitte prüfen Sie die Zuordnung.' };
    }
    return { status: 'pass', message: 'Rechnungsnummer, Rechnungsdatum und Rechnungsart stimmen zwischen CII und UBL überein.' };
}
