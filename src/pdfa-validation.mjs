import { inspectPdfAXmp } from './pdfa-xmp.mjs';
import { inspectXmpBytes, inspectXmpSerialization } from './pdfa-xml.mjs';
import { inspectXmpPacketHeaders } from './pdfa-xmp-packet.mjs';
import { PDF_A_RULESET } from './pdfa-profiles.mjs';

const MAX_PDF_BYTES = 20 * 1024 * 1024;
const textDecoder = new TextDecoder('latin1');
const PDF_A_SPEC = 'ISO 19005-3:2012';
const PDF_SPEC = 'ISO 32000-1:2008';
const lexicalRules = [
    { id: '6.1.6-1', clause: '6.1.6', label: 'Gerade Zeichenanzahl in PDF-Hexadezimalstrings' },
    { id: '6.1.6-2', clause: '6.1.6', label: 'Hexadezimalziffern und zulässige PDF-Leerzeichen' },
    { id: '6.1.8-1', clause: '6.1.8', label: 'UTF-8 in Schrift-, Farbmittel- und Strukturtypnamen' },
    { id: '6.1.10-1', clause: '6.1.10', label: 'Zulässige Filter in Inline-Bildern' },
    { id: '6.1.13-1', clause: '6.1.13', label: 'Wertebereich ganzer PDF-Zahlen' },
    { id: '6.1.13-2', clause: '6.1.13', label: 'Höchstbetrag reeller PDF-Zahlen' },
    { id: '6.1.13-3', clause: '6.1.13', label: 'Höchstens 32.767 dekodierte Bytes pro PDF-String' },
    { id: '6.1.13-4', clause: '6.1.13', label: 'Höchstens 127 dekodierte Bytes pro PDF-Namen' },
    { id: '6.1.13-5', clause: '6.1.13', label: 'Mindestbetrag reeller PDF-Zahlen ungleich null' },
    { id: '6.1.13-8', clause: '6.1.13', label: 'Höchstens 28 verschachtelte Grafikzustände (q/Q)' },
    { id: '6.2.2-1', clause: '6.2.2', label: 'Nur definierte PDF-Operatoren in Inhaltsströmen' },
    { id: '6.2.2-2', clause: '6.2.2', label: 'Verwendete Ressourcen im lokal zugeordneten /Resources-Dictionary' },
    { id: '6.2.5-1', clause: '6.2.5', label: 'Kein /TR im Grafikzustand' },
    { id: '6.2.5-2', clause: '6.2.5', label: 'Nur /Default als /TR2 im Grafikzustand' },
    { id: '6.2.5-3', clause: '6.2.5', label: 'Kein /HTP im Grafikzustand' },
    { id: '6.2.5-4', clause: '6.2.5', label: 'Nur Halbtonraster vom Typ 1 oder 5' },
    { id: '6.2.5-5', clause: '6.2.5', label: 'Keine benannten Halbtonraster (/HalftoneName)' },
    { id: '6.2.5-6', clause: '6.2.5', label: 'Transferfunktion passend zum Farbmittel des Halbtonrasters' },
    { id: '6.2.6-1', clause: '6.2.6', label: 'Zulässige Farbwiedergabeabsicht (Rendering Intent)' },
    { id: '6.2.8-1', clause: '6.2.8', label: 'Keine alternativen Bilddarstellungen (/Alternates)' },
    { id: '6.2.8-2', clause: '6.2.8', label: 'Keine OPI-Daten in Bildern' },
    { id: '6.2.8-3', clause: '6.2.8', label: 'Keine aktivierte Bildinterpolation' },
    { id: '6.2.8-4', clause: '6.2.8', label: 'Zulässige Bittiefe von Bildern' },
    { id: '6.2.8-5', clause: '6.2.8', label: 'Ein Bit pro Komponente bei Bildmasken' },
    { id: '6.2.9-1', clause: '6.2.9', label: 'Keine PostScript- oder OPI-Einträge in Form-XObjects' },
    { id: '6.2.9-2', clause: '6.2.9', label: 'Keine externen Referenzen in Form-XObjects' },
    { id: '6.2.9-3', clause: '6.2.9', label: 'Keine PostScript-XObjects' },
];
const xrefRules = [
    { id: '6.1.13-7', clause: '6.1.13', label: 'Höchstens 8.388.607 indirekte Objekte' },
    { id: '6.1.4-2', specification: PDF_A_SPEC, clause: '6.1.4',
        label: 'Zeilenumbruch nach dem xref-Schlüsselwort' },
    { id: '6.1.7.1-1', clause: '6.1.7.1', label: 'Deklarierte Byteanzahl der kodierten PDF-Streams' },
    { id: '6.1.7.1-2', clause: '6.1.7.1', label: 'Zeilenumbrüche an den PDF-Streamgrenzen' },
    { id: '6.1.7.1-3', clause: '6.1.7.1', label: 'Keine externen Datenquellen in PDF-Streams' },
    { id: '6.1.7.2-1', clause: '6.1.7.2', label: 'Zulässige PDF-Streamfilter und /Crypt-Parameter' },
    { id: '6.1.9-1', clause: '6.1.9', label: 'Leerzeichen und Zeilenenden an indirekten PDF-Objekten' },
    { id: 'PDF-XREF-TARGET', specification: PDF_SPEC, clause: '7.5.5',
        label: 'startxref und Beginn des letzten Querverweisabschnitts' },
    { id: 'PDF-XREF-TABLE', specification: PDF_SPEC, clause: '7.5.4',
        label: 'Abschnitte und Einträge klassischer Querverweistabellen' },
    { id: 'PDF-XREF-STREAM', specification: PDF_SPEC, clause: '7.5.8',
        label: 'Querverweisstreams mit /W, /Index und /Size' },
    { id: 'PDF-XREF-ENTRY', specification: PDF_SPEC, clause: '7.5.4, 7.5.8',
        label: 'Objektnummer und Generation am angegebenen Byteoffset' },
    { id: 'PDF-XREF-PREV', specification: PDF_SPEC, clause: '7.5.6, 7.5.8.4',
        label: 'Verkettung der Revisionen und Zuordnung hybrider Querverweise' },
    { id: 'PDF-OBJECT-STREAM', specification: PDF_SPEC, clause: '7.5.7, 7.5.8',
        label: 'Kopf und Zuordnung komprimierter Objekte in Objektstreams' },
];
const documentRules = [
    { id: '6.1.12-1', clause: '6.1.12', label: 'Nur /DocMDP und /UR3 im Berechtigungsdictionary' },
    { id: '6.1.12-2', clause: '6.1.12', label: 'Keine Digest-Einträge in Signaturreferenzen bei /DocMDP' },
    { id: 'PDF-CATALOG', specification: PDF_SPEC, clause: '7.7.2', label: 'Dokumentkatalog und Verweis auf den Seitenbaum' },
    { id: 'PDF-PAGE-TREE', specification: PDF_SPEC, clause: '7.7.3', label: 'Seitenbaum mit Kind- und Elternverweisen sowie Seitenanzahl' },
    { id: '6.1.13-11', clause: '6.1.13', label: 'Seitenrahmen von 3 bis 14.400 PDF-Einheiten je Achse' },
    { id: 'PDF-ANNOTATION', specification: PDF_SPEC, clause: '12.5.2', label: 'Anmerkungsverweise und Anmerkungsdictionaries' },
    { id: '6.3.1-1', clause: '6.3.1', label: 'Zulässige Anmerkungstypen' },
    { id: '6.3.2-1', clause: '6.3.2', label: 'Erforderliche Flags an Anmerkungen' },
    { id: '6.3.2-2', clause: '6.3.2', label: 'Druckbarkeit und Sichtbarkeit der Anmerkungen' },
    { id: '6.3.3-1', clause: '6.3.3', label: 'Erforderliche Darstellung von Anmerkungen (/AP)' },
    { id: '6.3.3-2', clause: '6.3.3', label: 'Nur normale Darstellung im /AP-Dictionary' },
    { id: '6.3.3-3', clause: '6.3.3', label: 'Darstellungszustände von Schaltflächen unter /AP /N' },
    { id: '6.3.3-4', clause: '6.3.3', label: 'Darstellungsstream unter /AP /N bei anderen Anmerkungen' },
    { id: '6.4.1-1', clause: '6.4.1', label: 'Keine /A- oder /AA-Einträge in Widget-Anmerkungen' },
    { id: '6.4.1-2', clause: '6.4.1', label: 'Keine /A- oder /AA-Einträge in Formularfeldern' },
    { id: '6.4.1-3', clause: '6.4.1', label: 'Fehlendes oder auf false gesetztes Formularflag /NeedAppearances' },
    { id: '6.4.2-1', clause: '6.4.2', label: 'Keine XFA-Formulare im /AcroForm-Dictionary' },
    { id: '6.4.2-2', clause: '6.4.2', label: 'Kein /NeedsRendering-Eintrag im Dokumentkatalog' },
    { id: 'PDF-SIGNATURE-HEX', specification: PDF_SPEC, clause: '12.8.1, Tabelle 252',
        label: 'Signaturwert /Contents als Hexadezimalstring bei vorhandenem /ByteRange' },
    { id: '6.5.1-1', clause: '6.5.1', label: 'Zulässige Aktionstypen' },
    { id: '6.5.1-2', clause: '6.5.1', label: 'Zulässige Namen für Navigationsaktionen' },
    { id: '6.5.2-1', clause: '6.5.2', label: 'Keine zusätzlichen Aktionen im Dokumentkatalog (/AA)' },
    { id: '6.5.2-2', clause: '6.5.2', label: 'Keine zusätzlichen Aktionen auf Seiten (/AA)' },
    { id: '6.6.2.1-1', clause: '6.6.2.1', label: 'Metadatenstrom im Dokumentkatalog mit /Type /Metadata und /Subtype /XML' },
    { id: '6.9-1', clause: '6.9', label: 'Nichtleere Namen der Ebenenkonfigurationen' },
    { id: '6.9-2', clause: '6.9', label: 'Eindeutige Namen der Ebenenkonfigurationen' },
    { id: '6.9-3', clause: '6.9', label: 'Alle optionalen Inhaltsgruppen in vorhandenen /Order-Listen' },
    { id: '6.9-4', clause: '6.9', label: 'Kein /AS-Schlüssel in Ebenenkonfigurationen' },
    { id: '6.10-1', clause: '6.10', label: 'Keine alternativen Präsentationen im Namensverzeichnis (/AlternatePresentations)' },
    { id: '6.10-2', clause: '6.10', label: 'Keine Präsentationsschritte auf Seiten (/PresSteps)' },
    { id: '6.11-1', clause: '6.11', label: 'Keine zusätzlichen Dokumentanforderungen im Katalog (/Requirements)' },
];
const embeddedFileRules = [
    { id: 'PDF-EMBEDDED-FILE', specification: PDF_SPEC, clause: '7.11.3, 7.11.4', label: 'Dateispezifikationen und eingebettete Streams' },
    { id: '6.8-1', clause: '6.8', label: 'MIME-Typ eingebetteter Dateien' },
    { id: '6.8-2', clause: '6.8', label: 'Dateinamen /F und /UF eingebetteter Dateien' },
    { id: '6.8-3', clause: '6.8', label: 'Beziehung /AFRelationship eingebetteter Dateien' },
    { id: '6.8-4', clause: '6.8', label: 'Zuordnung eingebetteter Dateien zum Dokument oder einem PDF-Objekt' },
];
const fontRules = [
    { id: '6.2.11.2-1', clause: '6.2.11.2', label: 'Schriftdictionary mit /Type /Font' },
    { id: '6.2.11.2-2', clause: '6.2.11.2', label: 'Zulässiger Schriftuntertyp' },
    { id: '6.2.11.2-3', clause: '6.2.11.2', label: 'Schriftname für Schriften außer Type 3' },
    { id: '6.2.11.2-4', clause: '6.2.11.2', label: 'Erster Zeichencode (/FirstChar) einfacher Schriften' },
    { id: '6.2.11.2-5', clause: '6.2.11.2', label: 'Letzter Zeichencode (/LastChar) einfacher Schriften' },
    { id: '6.2.11.2-6', clause: '6.2.11.2', label: 'Numerische Zeichenbreiten passend zum Zeichencodebereich' },
    { id: '6.2.11.2-7', clause: '6.2.11.2', label: 'Zulässiger /Subtype eingebetteter Schriftprogramme' },
    { id: '6.2.11.3.2-1', clause: '6.2.11.3.2', label: 'CID-zu-Glyphen-Zuordnung eingebetteter CIDFontType2-Schriften' },
    { id: 'PDF-FONT-FLAGS', specification: PDF_SPEC, clause: '9.8.2, Tabelle 123',
        label: 'Im Schriftdeskriptor muss genau eines der Kennzeichen Symbolic und Nonsymbolic gesetzt sein' },
    { id: 'PDF-FONT-FLAGS-RESERVED', specification: PDF_SPEC, clause: '9.8.2, Tabelle 123',
        label: 'Reservierte Bits in /Flags des Schriftdeskriptors müssen null sein' },
    { id: 'PDF-FONT-REPERTOIRE', specification: PDF_SPEC, clause: '9.6.6.1, 9.8.2, Anhang D.2',
        label: 'Symbolic oder Nonsymbolic muss zum Zeichenvorrat der eingebetteten Schrift passen' },
    { id: '6.2.11.3.1-1', clause: '6.2.11.3.1', label: 'Übereinstimmung der Zeichensammlungen von CIDFont und CMap' },
    { id: '6.2.11.3.3-1', clause: '6.2.11.3.3', label: 'Einbettung nicht vordefinierter Encoding-CMaps' },
    { id: '6.2.11.3.3-2', clause: '6.2.11.3.3', label: 'Übereinstimmende Schreibrichtung in CMap und Dictionary' },
    { id: 'PDF-CMAP-WMODE', specification: PDF_SPEC, clause: '9.7.5, Tabelle 120',
        label: 'Zulässige Schreibrichtung der CMap (/WMode 0 oder 1)' },
    { id: '6.2.11.3.3-3', clause: '6.2.11.3.3', label: 'Zulässige Basis-CMaps für UseCMap' },
    { id: '6.2.11.4.1-1', clause: '6.2.11.4.1', label: 'Einbettung verwendeter Schriftprogramme' },
    { id: '6.2.11.4.1-2', clause: '6.2.11.4.1', label: 'Vorhandensein der verwendeten Glyphen im eingebetteten Schriftprogramm' },
    { id: '6.2.11.4.2-1', clause: '6.2.11.4.2', label: 'Vollständige Glyphennamen in /CharSet bei Type-1-Teilschriften' },
    { id: '6.2.11.4.2-2', clause: '6.2.11.4.2', label: 'Übereinstimmung von /CIDSet und eingebetteter CID-Teilschrift' },
    { id: '6.2.11.5-1', clause: '6.2.11.5', label: 'Übereinstimmung der Zeichenbreiten in PDF und eingebetteter Schrift' },
    { id: '6.2.11.6-1', clause: '6.2.11.6', label: 'Nichtsymbolische Kodierungstabelle für nichtsymbolische TrueType-Schriften' },
    { id: '6.2.11.6-2', clause: '6.2.11.6', label: 'Kodierung nichtsymbolischer TrueType-Schriften' },
    { id: '6.2.11.6-3', clause: '6.2.11.6', label: 'Keine PDF-Kodierung für symbolische TrueType-Schriften' },
    { id: '6.2.11.6-4', clause: '6.2.11.6', label: 'Kodierungstabellen symbolischer TrueType-Schriften' },
    { id: '6.2.11.7.2-1', clause: '6.2.11.7.2', label: 'Unicode-Zuordnung verwendeter Zeichencodes', profiles: ['3a', '3u'] },
    { id: '6.2.11.7.2-2', clause: '6.2.11.7.2', label: 'Zulässige Unicode-Zielwerte verwendeter Zeichencodes', profiles: ['3a', '3u'] },
    { id: '6.2.11.8-1', clause: '6.2.11.8', label: 'Keine Verwendung der Ersatzglyphe .notdef' },
];
const colorRules = [
    { id: 'PDF-OUTPUT-INTENT', specification: PDF_SPEC, clause: '14.11.5', label: 'Struktur der Output Intents' },
    { id: 'PDF-ICC-STRUCTURE', specification: PDF_SPEC, clause: '8.6.5.5, 14.11.5',
        label: 'ICC-Profilkopf, Tag-Grenzen und Komponentenanzahl' },
    { id: '6.2.3-1', clause: '6.2.3', label: 'Klasse, Farbraum und Version der ICC-Ausgabeprofile' },
    { id: '6.2.3-2', clause: '6.2.3', label: 'Gemeinsame ICC-Profilreferenz bei mehreren Output Intents' },
    { id: '6.2.3-3', clause: '6.2.3', label: 'Kein externes Zielprofil in PDF/X-Output-Intents' },
    { id: '6.2.4.2-1', clause: '6.2.4.2', label: 'Klasse, Farbraum und Version von ICCBased-Farbräumen' },
    { id: '6.2.4.3-2', clause: '6.2.4.3', label: 'Verwendung von DeviceRGB mit passendem Standardfarbraum oder Ausgabeprofil' },
    { id: '6.2.4.3-3', clause: '6.2.4.3', label: 'Verwendung von DeviceCMYK mit passendem Standardfarbraum oder Ausgabeprofil' },
    { id: '6.2.4.3-4', clause: '6.2.4.3', label: 'Verwendung von DeviceGray mit Standardfarbraum oder PDF/A-Output-Intent' },
];
const transparencyRules = [
    { id: '6.2.10-1', clause: '6.2.10', label: 'Zulässige Blend-Modi' },
    { id: '6.2.10-2', clause: '6.2.10', label: 'PDF/A-Output-Intent oder Seiten-Blendfarbraum bei Transparenz' },
    { id: 'PDF-TRANSPARENCY-GROUP', specification: PDF_SPEC, clause: '11.6.6', label: 'Struktur und Blendfarbraum von Transparenzgruppen' },
    { id: 'PDF-SOFT-MASK', specification: PDF_SPEC, clause: '7.10.1–7.10.5, 11.6.5',
        label: 'Soft Masks und ihre Transferfunktionen' },
    { id: 'PDF-JPX-ALPHA', specification: PDF_SPEC + ', ITU-T T.800', clause: '7.4.9, 8.9.5.1 und Anhang I',
        label: 'JPEG-2000-Header und Zuordnung des eingebetteten Alphakanals' },
    { id: 'PDF-JPX-CODESTREAM', specification: PDF_SPEC + ', ITU-T T.800', clause: '7.4.9 und T.800 Anhang A',
        label: 'JPEG-2000-Codestream: Header, Tile-Grenzen und Abschlussmarker' },
    { id: 'PDF-TRANSPARENCY-STATE', specification: PDF_SPEC, clause: '8.4.5, 11.6.4', label: 'Deckkraft und weitere Transparenzparameter' },
];
const xmpPacketRules = [
    { id: '6.6.2.1-2', clause: '6.6.2.1', label: 'Kein bytes-Attribut im XMP-Paketkopf' },
    { id: '6.6.2.1-3', clause: '6.6.2.1', label: 'Kein encoding-Attribut im XMP-Paketkopf' },
    { id: '6.6.2.1-4', clause: '6.6.2.1', label: 'Wohlgeformtes XML und zulässige XMP/RDF-Serialisierung' },
    { id: '6.6.2.1-5', clause: '6.6.2.1', label: 'UTF-8-Kodierung der XMP-Pakete' },
];
const xmpRules = [
    { id: '6.6.4-1', clause: '6.6.4', label: 'PDF/A-Identifikationsschema in den Dokumentmetadaten' },
    { id: '6.6.4-2', clause: '6.6.4', label: 'PDF/A-Teilnummer passend zum Prüfprofil' },
    { id: '6.6.4-3', clause: '6.6.4', label: 'PDF/A-Konformitätsstufe passend zum Prüfprofil' },
    { id: '6.6.4-4', clause: '6.6.4', label: 'PDF/A-Kennung mit Präfix pdfaid an part' },
    { id: '6.6.4-5', clause: '6.6.4', label: 'PDF/A-Kennung mit Präfix pdfaid an conformance' },
    { id: '6.6.4-6', clause: '6.6.4', label: 'PDF/A-Kennung mit Präfix pdfaid an amd' },
    { id: '6.6.4-7', clause: '6.6.4', label: 'PDF/A-Kennung mit Präfix pdfaid an corr' },
    { id: '6.6.2.3.1-1', clause: '6.6.2.3.1', label: 'Definition der verwendeten XMP-Eigenschaften' },
    { id: '6.6.2.3.1-2', clause: '6.6.2.3.1', label: 'Wertetypen verwendeter XMP-Eigenschaften' },
    { id: '6.6.2.3.2-1', clause: '6.6.2.3.2', label: 'Zulässige Felder der XMP-Erweiterungsdefinitionen' },
    ...[
        'Container für XMP-Erweiterungsschemata',
        'Name des XMP-Erweiterungsschemas',
        'Namensraum des XMP-Erweiterungsschemas',
        'Präfix des XMP-Erweiterungsschemas',
        'Liste der XMP-Eigenschaftsdefinitionen',
        'Liste der benutzerdefinierten XMP-Wertetypen',
        'Name der XMP-Eigenschaft',
        'Wertetyp der XMP-Eigenschaft',
        'Kategorie der XMP-Eigenschaft',
        'Beschreibung der XMP-Eigenschaft',
        'Name des benutzerdefinierten XMP-Wertetyps',
        'Namensraum des benutzerdefinierten XMP-Wertetyps',
        'Präfix des benutzerdefinierten XMP-Wertetyps',
        'Beschreibung des benutzerdefinierten XMP-Wertetyps',
        'Feldliste des benutzerdefinierten XMP-Wertetyps',
        'Name des XMP-Typfeldes',
        'Wertetyp des XMP-Typfeldes',
        'Beschreibung des XMP-Typfeldes',
    ].map((label, index) => ({ id: `6.6.2.3.3-${index + 1}`, clause: '6.6.2.3.3', label })),
];
let runtimePromise;

export function loadPdfRuntime() {
    return runtimePromise ||= import('../vendor/pdfjs/pdf.mjs').then(pdfjs => {
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.mjs', import.meta.url).href;
        return pdfjs;
    }).catch(error => { runtimePromise = null; throw error; });
}

export function openPdfDocument(pdfjs, data, { stopAtErrors = false, maxImageSize = -1, preview = false } = {}) {
    const cmaps = new URL('../vendor/pdfjs/cmaps/', import.meta.url);
    // The Node factory reads from the filesystem. Browsers fetch from the viewer's origin.
    const nodeUrl = cmaps.protocol === 'file:' && globalThis.process?.getBuiltinModule?.('node:url');
    const cMapUrl = nodeUrl ? nodeUrl.fileURLToPath(cmaps).replace(/\\$/, '/') : cmaps.href;
    const options = { data, isEvalSupported: false, cMapUrl, stopAtErrors, maxImageSize };
    if (preview && !nodeUrl) {
        // The attachment renderer needs local scan decoders and colour profiles.
        // The PDF/A and hybrid inspectors retain their original loading options.
        options.wasmUrl = new URL('../vendor/pdfjs/wasm/', import.meta.url).href;
        options.iccUrl = new URL('../vendor/pdfjs/iccs/', import.meta.url).href;
        options.useWorkerFetch = true;
    }
    return pdfjs.getDocument(options);
}

export async function sha256(bytes) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

function checkInput(bytes, profile) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_PDF_BYTES) {
        throw new TypeError('PDF muss als Uint8Array mit 1 Byte bis 20 MiB übergeben werden.');
    }
    if (profile !== null && !['3b', '3u', '3a'].includes(profile)) {
        throw new TypeError('Als PDF/A-Zielprofil sind 3b, 3u oder 3a zulässig.');
    }
}

function rule(id, status, location, detail) {
    return { id, status, location, detail };
}

function lineEndingLength(bytes, offset) {
    if (bytes[offset] === 0x0d) return bytes[offset + 1] === 0x0a ? 2 : 1;
    return bytes[offset] === 0x0a ? 1 : 0;
}

function hasAscii(bytes, offset, marker) {
    if (offset + marker.length > bytes.length) return false;
    for (let i = 0; i < marker.length; i++) {
        if (bytes[offset + i] !== marker.charCodeAt(i)) return false;
    }
    return true;
}

function inspectFileHeader(bytes) {
    const eol = lineEndingLength(bytes, 8);
    const validHeader = hasAscii(bytes, 0, '%PDF-1.') && bytes[7] >= 0x30 && bytes[7] <= 0x37 && eol > 0;
    const header = rule('6.1.2-1', validHeader ? 'pass' : 'fail', 'Byte 0',
        validHeader ? 'Der PDF-Header beginnt bei Byte 0 und endet mit einem Zeilenumbruch.'
            : 'Bei Byte 0 muss %PDF-1.n mit einer Versionsziffer von 0 bis 7 und einem Zeilenumbruch stehen.');
    if (!validHeader) {
        return [header, rule('6.1.2-2', 'unknown', 'PDF-Header', 'Ohne gültigen Header ist der anschließende Binärkommentar nicht eindeutig zugeordnet.')];
    }
    const offset = 8 + eol;
    const comment = bytes.subarray(offset + 1, offset + 5);
    const validComment = bytes[offset] === 0x25 && comment.length === 4 && comment.every(value => value > 0x7f);
    return [header, rule('6.1.2-2', validComment ? 'pass' : 'fail', `Byte ${offset}`,
        validComment ? 'Der Binärkommentar steht direkt nach dem Header.'
            : 'Direkt nach dem Header müssen % und mindestens vier Bytes größer als 127 folgen.')];
}

function inspectEof(bytes) {
    for (let offset = bytes.length - 5; offset > 0; offset--) {
        if (bytes[offset] !== 0x25 || ![0x0d, 0x0a].includes(bytes[offset - 1]) || !hasAscii(bytes, offset, '%%EOF')) continue;
        // Recognize a footer, rather than an arbitrary %%EOF substring in a stream or appended text.
        const prefix = textDecoder.decode(bytes.subarray(Math.max(0, offset - 128), offset));
        const pointer = /[\r\n]startxref[ \t]*(?:\r\n|\r|\n)[ \t]*([0-9]+)[ \t]*(?:\r\n|\r|\n)$/.exec(prefix);
        if (!pointer) continue;
        const xref = Number(pointer[1]);
        const target = Number.isSafeInteger(xref) && xref > 0 && xref < offset
            ? textDecoder.decode(bytes.subarray(xref, Math.min(xref + 64, offset))) : '';
        // Validating the xref entries and revision boundaries is a separate step.
        if (!/^(?:xref[ \t\r\n]|\d+[ \t\r\n]+\d+[ \t\r\n]+obj[ \t\r\n<])/.test(target)) {
            return rule('6.1.3-3', 'unknown', 'Dateiende', 'Der letzte erkennbare Abschluss verweist auf keine lesbare Querverweisstruktur.');
        }
        const end = offset + 5;
        const trailingOffset = end + lineEndingLength(bytes, end);
        const hasTrailingData = bytes.length !== trailingOffset;
        return rule('6.1.3-3', hasTrailingData ? 'fail' : 'pass', `Byte ${hasTrailingData ? trailingOffset : offset}`,
            hasTrailingData ? 'Nach dem letzten erkennbaren %%EOF steht mehr als der optionale Zeilenumbruch.'
                : 'Nach dem letzten erkennbaren %%EOF folgen keine weiteren Daten.');
    }
    return rule('6.1.3-3', 'unknown', 'Dateiende', 'Ein eindeutiger Abschluss mit startxref und %%EOF war nicht erkennbar.');
}

function inspectTrailerId(id) {
    if (!['array', 'missing', 'null', 'other'].includes(id?.type) ||
        id.type === 'array' && (!Number.isSafeInteger(id.length) || id.length < 0)) {
        return rule('6.1.3-1', 'unknown', 'Trailer /ID', 'Die Datei-ID im letzten Trailer konnte nicht sicher gelesen werden.');
    }
    const pair = id.type === 'array' && id.length === 2;
    if (pair && (!Array.isArray(id.entries) || id.entries.length !== 2 ||
        ![...id.entries].every(entry => ['reference', 'other'].includes(entry?.type) ||
            entry?.type === 'string' && Number.isSafeInteger(entry.byteLength) && entry.byteLength >= 0))) {
        return rule('6.1.3-1', 'unknown', 'Trailer /ID', 'Die Prüfdaten zur Datei-ID sind unvollständig.');
    }
    if (pair && id.entries.some(entry => entry.type === 'reference')) {
        return rule('6.1.3-1', 'unknown', 'Trailer /ID', 'Indirekte Einträge in der Datei-ID sind in dieser Prüfstufe offen.');
    }
    const valid = pair && id.entries.every(entry => entry.type === 'string' && entry.byteLength > 0);
    return rule('6.1.3-1', valid ? 'pass' : 'fail', 'Trailer /ID',
        valid ? 'Die Datei-ID enthält zwei nichtleere PDF-Strings.'
            : 'Im letzten Trailer fehlt eine Datei-ID mit zwei nichtleeren PDF-Strings.');
}

function inspectEncryption(hasEncrypt) {
    if (typeof hasEncrypt !== 'boolean') {
        return rule('6.1.3-2', 'unknown', 'Trailer /Encrypt', 'Der letzte Trailer konnte nicht sicher auf /Encrypt geprüft werden.');
    }
    return rule('6.1.3-2', hasEncrypt ? 'fail' : 'pass', 'Trailer /Encrypt',
        hasEncrypt ? 'Der Trailer enthält das für PDF/A unzulässige Feld /Encrypt.'
            : 'Im letzten Trailer ist /Encrypt nicht vorhanden.');
}

const rank = new Map([['not-applicable', 0], ['pass', 1], ['unknown', 2], ['fail', 3]]);
const text = value => typeof value === 'string' && value.trim().length > 0;
const implicitAbsence = new Set([...lexicalRules, ...xmpPacketRules].map(rule => rule.id));

function consistentCheck(check, scoped) {
    const { id, status, location, detail, applicability } = check;
    if (!rank.has(status) || typeof location !== 'string') return false;
    if (status !== 'not-applicable' && !text(location)) return false;
    // The local XMP reader returns a location alone for checked packet headers.
    // Content streams may also have an empty "not applicable" result.
    const optional = !scoped && (status === 'not-applicable' && implicitAbsence.has(id) ||
        status === 'pass' && (id === '6.6.2.1-2' || id === '6.6.2.1-3'));
    if (!text(detail) && !(optional && detail === undefined)) return false;
    if (!scoped && applicability === undefined) return true;
    if (status === 'not-applicable') {
        // A signature may exist without a ByteRange, so its separate hex
        // requirement can be inapplicable even when the field was found.
        return applicability === 'not-applicable' || id === 'PDF-SIGNATURE-HEX' && applicability === 'applicable';
    }
    return applicability === 'applicable' || status === 'unknown' && applicability === 'unknown';
}

// Each worker has already aggregated its own objects by ID. Duplicate
// conclusions cannot prove a pass or an exclusion. Preserve a documented
// failure in either order, even beside a malformed entry with the same ID.
function indexChecks(rows, scoped = false) {
    const checks = new Map();
    if (!Array.isArray(rows)) return checks;
    for (const row of rows) {
        const id = row?.id;
        if (typeof id !== 'string' || checks.get(id)?.status === 'fail') continue;
        const valid = consistentCheck(row, scoped);
        checks.set(id, valid && (!checks.has(id) || row.status === 'fail') ? row : null);
    }
    return checks;
}

function inspectChecks(definitions, inspection, defaultLocation, profile) {
    const checks = indexChecks(inspection?.checks);
    return definitions.map(({ id, specification = PDF_A_SPEC, clause, label, profiles }) => {
        const applicable = !profiles || profiles.includes(profile);
        const evidence = applicable ? checks.get(id) : undefined;
        const status = evidence?.status ?? (!applicable && profile ? 'not-applicable' : 'unknown');
        const suffix = {
            pass: 'geprüft, kein Verstoß festgestellt',
            fail: 'Verstoß festgestellt',
            unknown: 'nicht abschließend prüfbar',
            'not-applicable': 'nicht anwendbar',
        }[status];
        return {
            ...rule(id, status, evidence?.location || defaultLocation, `${label} – ${suffix}.`),
            specification,
            clause,
            ...(evidence?.detail ? { evidence: evidence.detail } : {}),
        };
    });
}

// Accept a verdict only for a confirmed occurrence from the responsible worker inspection.
const rulesWithApplicability = [
    ['6.1.13-9', 'colors', 'Höchstens 32 Farbkomponenten in DeviceN und NChannel'],
    ['6.1.13-10', 'fonts', 'CID-Werte bis 65535 in eingebetteten Kodierungs-CMaps'],
    ['6.2.4.2-2', 'colors', 'Kein Überdrucken im Modus 1 bei ICCBased-CMYK'],
    ['6.2.4.4-1', 'colors', 'Colorants-Einträge für Sonderfarben in DeviceN und NChannel'],
    ['6.2.4.4-2', 'colors', 'Übereinstimmende Ersatzfarbräume und Farbtonfunktionen gleichnamiger Separationen'],
    ['6.2.8.3-1', 'content', 'JPEG 2000 mit einem, drei oder vier Farbkanälen'],
    ['6.2.8.3-2', 'content', 'Eindeutige Farbraumauswahl in JPEG 2000 über colr und APPROX'],
    ['6.2.8.3-3', 'content', 'JPEG-2000-Farbraummethode METH 1, 2 oder 3'],
    ['6.2.8.3-4', 'content', 'Ausschluss von CIEJab (EnumCS 19) in JPEG 2000'],
    ['6.2.8.3-5', 'content', 'Einheitliche Bittiefe von 1 bis 38 Bit ohne bpcc in JPEG 2000'],
    ['6.4.3-1', 'document', 'Abdeckung der signierten PDF-Revision durch /ByteRange'],
    ['6.4.3-2', 'document', 'Passendes X.509-Signaturzertifikat im PKCS#7-Objekt'],
    ['6.4.3-3', 'document', 'Genau ein SignerInfo-Eintrag im PKCS#7-Objekt'],
];

function inspectApplicability(inspection) {
    const trusted = inspection?.version === 1 && inspection.parser?.recoveryMode === false
        && inspection.parser.xrefSectionsComplete === true && inspection.trailer?.hasEncrypt === false;
    const sources = new Map();
    return rulesWithApplicability.map(([id, owner, label]) => {
        if (trusted && !sources.has(owner)) sources.set(owner, indexChecks(inspection[owner]?.checks, true));
        const item = sources.get(owner)?.get(id);
        const applicability = item?.applicability ?? 'unknown';
        const status = item?.status ?? 'unknown';
        const suffix = {
            'not-applicable': 'nicht anwendbar',
            pass: 'geprüft, kein Verstoß festgestellt',
            fail: 'Verstoß festgestellt',
            unknown: applicability === 'applicable' ? 'anwendbar, inhaltliche Prüfung noch offen'
                : 'Anwendbarkeit nicht abschließend geklärt',
        }[status];
        return {
            ...rule(id, status, item?.location || 'PDF-Dokument', `${label} – ${suffix}.`),
            applicability, specification: PDF_A_SPEC, clause: id.split('-')[0],
            ...(item ? { evidence: item.detail } : {}),
        };
    });
}

// Hex strings and scalar limits must be inspected both in PDF objects
// and in content streams. Only these IDs have two independent owners.
const sharedLexical = new Set(['6.1.6-1', '6.1.6-2', '6.1.13-1', '6.1.13-2', '6.1.13-3', '6.1.13-4', '6.1.13-5']);
function lexicalChecks(xref, content, names) {
    const objects = indexChecks(xref?.checks);
    const streams = indexChecks(content?.checks);
    const nameChecks = indexChecks(names?.checks);
    const checks = [];
    for (const { id } of lexicalRules) {
        let item = id === '6.1.8-1' ? nameChecks.get(id) : streams.get(id);
        if (sharedLexical.has(id)) {
            const object = objects.get(id);
            if (!object || !item) {
                item = object ?? item;
                if (item?.status !== 'fail') continue;
            } else if (rank.get(object.status) >= rank.get(item.status)) item = object;
        }
        if (item) checks.push(item);
    }
    return { checks };
}

function buildReport(profile, fileRules, { inspection, xmpInspection, xmpSerialization = [], passwordRequired = false }) {
    const { trailer, xref, document: documentInspection, content, names, embeddedFiles, fonts, colors, transparency, metadata } =
        inspection?.version === 1 ? inspection : {};
    const packets = Array.isArray(metadata?.packets) ? metadata.packets : null;
    const readable = packets?.filter(packet => packet?.bytes instanceof Uint8Array && text(packet.path)) ?? [];
    const complete = metadata?.complete === true && readable.length === packets?.length;
    const xmpPackets = { checks: [...inspectXmpPacketHeaders(readable, complete),
        ...(Array.isArray(xmpSerialization) ? xmpSerialization : [])] };
    const rules = [
        ...fileRules.slice(0, 2),
        inspectTrailerId(trailer?.id),
        inspectEncryption(passwordRequired ? true : trailer?.hasEncrypt),
        fileRules[2],
        ...inspectChecks(xrefRules, xref, 'Querverweise'),
        ...inspectChecks(lexicalRules, lexicalChecks(xref, content, names), 'PDF-Objekte und Inhaltsströme'),
        ...inspectChecks(documentRules, documentInspection, 'Dokumentstruktur'),
        ...inspectChecks(embeddedFileRules, embeddedFiles, 'Eingebettete Dateien'),
        ...inspectChecks(fontRules, fonts, 'Schriften und Glyphen', profile),
        ...inspectChecks(colorRules, colors, 'Farbräume und Ausgabeprofile'),
        ...inspectChecks(transparencyRules, transparency, 'Transparenz und Blend-Modi'),
        ...inspectChecks(xmpPacketRules, xmpPackets, 'XMP-Metadatenströme'),
        ...inspectChecks(xmpRules, xmpInspection, 'XMP-Metadaten'),
        ...inspectApplicability(passwordRequired ? undefined : inspection),
    ];
    return {
        specification: PDF_A_SPEC,
        ruleset: PDF_A_RULESET,
        profile,
        coverage: 'file-structure-subset',
        status: rules.some(result => result.status === 'fail') ? 'invalid' : 'partial',
        rules,
        ...(xref?.counts ? { structureCounts: xref.counts } : {}),
        ...(documentInspection?.counts ? { documentCounts: documentInspection.counts } : {}),
        ...(content?.counts ? { contentCounts: content.counts } : {}),
        ...(names?.counts ? { nameCounts: names.counts } : {}),
        ...(embeddedFiles?.counts ? { embeddedFileCounts: embeddedFiles.counts } : {}),
        ...(fonts?.counts ? { fontCounts: fonts.counts } : {}),
        ...(colors?.counts ? { colorCounts: colors.counts } : {}),
        ...(transparency?.counts ? { transparencyCounts: transparency.counts } : {}),
        ...(xmpInspection?.counts ? { xmpCounts: xmpInspection.counts } : {}),
    };
}

export function assessPdfAFile(bytes, { inspection, xmpDocument, xmpSerialization, profile = '3b' } = {}) {
    checkInput(bytes, profile);
    return buildReport(profile, [...inspectFileHeader(bytes), inspectEof(bytes)], {
        inspection,
        xmpInspection: inspectPdfAXmp(xmpDocument, profile),
        xmpSerialization,
    });
}

export async function validatePdfA(bytes, { profile = '3b' } = {}) {
    checkInput(bytes, profile);
    const data = new Uint8Array(bytes);
    const fileRules = [...inspectFileHeader(data), inspectEof(data)];
    const sourceSha256 = await sha256(data);
    const pdfjs = await loadPdfRuntime();
    const task = openPdfDocument(pdfjs, data);
    let inspection;
    let xmpInspection;
    let passwordRequired = false;
    try {
        const pdf = await task.promise;
        try {
            inspection = await pdf.getPdfAFileInspection();
        } catch {
            // A file-structure inspection failure must not hide readable metadata.
        }
        try {
            const { metadata } = await pdf.getEmbeddedFileInspection({ metadataOnly: true });
            if (metadata?.bytes) xmpInspection = await inspectXmpBytes(metadata.bytes, profile);
        } catch {
            // Missing or unreadable XMP leaves its extension rules open.
        }
    } catch (error) {
        passwordRequired = error instanceof pdfjs.PasswordException;
    } finally {
        await task.destroy();
    }
    const xmpSerialization = await inspectXmpSerialization(inspection?.version === 1 ? inspection.metadata : undefined);
    return { ...buildReport(profile, fileRules, { inspection, xmpInspection, xmpSerialization, passwordRequired }), sourceSha256 };
}
