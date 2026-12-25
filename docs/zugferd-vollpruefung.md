# Vollständige technische ZUGFeRD-Prüfung

Stand der PDF/A-Prüfung vom 25. Dezember 2026 auf
[`feat/local-pdf-inspection`](https://github.com/Streetblock/zugferd-pdf-viewer/tree/feat/local-pdf-inspection).
Das erste Ziel ist eine vollständige technische Prüfung von ZUGFeRD 2.5.2 und 2.6.0
im Profil EN16931.

## Aktueller Stand

| Prüfbereich | Implementiert | Lücke für eine Bestätigung |
| --- | --- | --- |
| Erkennung und XML | Der Viewer prüft BASIC, EN16931 und EXTENDED nach 2.5.2 und 2.6.0. Optional vergleicht er dieselben XML-Bytes mit zehn älteren Regelständen ab 2.0.1. | Mehrere Ausgaben teilen XML- und XMP-Kennungen. Ein bestandener Vergleich belegt keine genaue Unterversion. Für ältere Ausgaben werden die vorbereiteten Regeldateien benötigt. |
| Hybrid-Einbettung | Der Viewer prüft Dokumentzuordnung, Namensbaum, MIME-Typ, XMP, Dateinamen und `AFRelationship` je Ausgabe. Er unterscheidet die primäre CII-Rechnung, weitere Darstellungen und Begleitdateien anhand ihres Inhalts. | Offen bleiben u. a. mehrdeutige Formate, nationale Zusatzvorgaben außerhalb der deutschen Anwendung, die inhaltliche Zuordnung, Einbettungen im Seiteninhalt und ältere Metadatenkonventionen. |
| PDF/A | Der PDF-Zweig prüft zahlreiche Datei-, Objekt-, Schrift-, Farb- und Transparenzregeln. | Der Bericht liefert `partial` oder `invalid`. Die vollständige PDF/A-Prüfung für die jeweilige Konformitätsstufe fehlt. |
| Sichtkontrolle | Der Viewer zeigt die technischen Urteile je Ausgabe und eine eigene Anleitung zum Vergleich mit Original-PDF, XML und Anlagen. | Die Sichtkontrolle führt der Anwender durch. Eine Bestätigung des Vergleichs wird nicht erfasst. |

[XML-Profilregister](../src/xml-validator/profiles.mjs) ·
[Herkunft der XML-Regeln](../rules/en16931/PROVENANCE.md) ·
[Versionsabhängige Hybridregeln](../src/hybrid-validation.mjs) ·
[PDF/A-Bericht im PDF-Zweig](../src/pdfa-validation.mjs)

### Muster und Regelabgleich

- Das deutsche **FNFE-MPE-Beispielpaket 2.5.2** enthält 61 PDFs und 61 separat
  gelieferte XML-Dateien. Alle Rechnungsanhänge lassen sich extrahieren. Die
  XMLs der 53 Muster für BASIC, EN16931 und EXTENDED bestehen die Prüfung.
  In 51 dieser PDFs fehlen die Factur-X-Rechnungsfelder im XMP. Die übrigen
  zwei verwenden `EN16931` statt `EN 16931`. Zwei EN16931-Paare unterscheiden
  sich zwischen eingebetteter und separat gelieferter XML, bei der
  Betriebskostenabrechnung auch inhaltlich. Das Archiv liefert damit
  Extraktions- und XML-Referenzen sowie definierte Metadatenfehler.
  [FNFE-MPE „Complete EXAMPLES DE“](https://fnfe-mpe.org/factur-x/factur-x_en/)
- Das **FeRD/AWV-Musterarchiv 2.6.0** vom 02.12.2026 enthält 57 Fälle, davon
  3 BASIC, 26 EN16931 und 28 EXTENDED. Extraktion, XML und XMP-Basisprüfung
  bestehen bei allen 57. Alle deklarieren PDF/A-3u und verwenden
  `/AFRelationship /Data`. Damit verletzen 54 deutsche Inlandsfälle
  `BR-HYBRID-11` (Warnung in 2.5.2, Fehler in 2.6.0). Drei Fälle mit
  Auslandsbezug bleiben bei automatischer Auswahl offen. Die Namen nach
  `BR-HYBRID-14` stimmen bei allen 57 überein.
  [FeRD-Musterseite](https://www.ferd-net.de/faqs/zugferd-beispielrechnungen)
- Das **FeRD-Komplettpaket 2.6.0 DE** enthält 65 Rechnungs-PDFs und 65
  separate XML-Dateien. Die 57 BASIC-, EN16931- und EXTENDED-Rechnungen
  verwenden `/Alternative`. Vier weitere sind XRechnungen, jeweils zwei
  gehören zu MINIMUM und BASIC-WL. Zehn zusätzliche PDF-Anlagen werden
  von den Rechnungen getrennt. [FeRD 2.6](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch)
- Im **XML-Abgleich** mit `xmllint` und Saxon HE stimmen für beide Stände
  XSD-Ergebnis, Gesamtentscheidung, Regel-IDs und Schweregrade mit dem Viewer
  überein. 334 XML-Eingaben der drei unterstützten Factur-X-Profile aus
  den drei Archiven und 24 Gegenproben ergeben 716 Einzelvergleiche.
  [Elf Unterschiede](../tests/xml-release.test.mjs) betreffen Prüfschritt,
  Schweregrad oder Zulässigkeit, acht davon ändern das XML-Gesamturteil.
  [Offizielles FeRD-Paket 2.5.2](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)

Die [Testanleitung](../README.md#ferd-regression-mit-originalmustern) zeigt
die drei reproduzierbaren Musterläufe. Die unveränderten Originalarchive und
die Inventare beider Regelpakete liegen in `../Referenzen/FeRD/`
neben dem Viewer-Repo.

### PDF.js-Fork

Der Viewer verwendet den `generic-legacy`-Build des PDF.js-Forks. Das
Build-Manifest nennt den zugehörigen Commit und die SHA-256-Werte der API- und
Worker-Dateien. Es hält auch die eingebundene Version von
[`Streetblock/pdfa-validator`](https://github.com/Streetblock/pdfa-validator)
und die Prüfsummen der einzelnen Module fest. Der Worker liefert die
Extraktion und die lokalen PDF/A-Befunde.
Für die Entwicklung liefert die veraPDF-Kommandozeile Vergleichsbefunde zu
ausgewählten Testdateien.
[Fork-Branch](https://github.com/Streetblock/pdf.js/tree/feat/pdfa-unicode-mapping) ·
[Build-Manifest](../vendor/pdfjs/manifest.json)

## Ziel und Bedeutung der Bestätigung

> Technisch gültige ZUGFeRD-E-Rechnung · geprüft gegen ZUGFeRD 2.5.2, Profil EN16931.
> Die angezeigten Daten stammen aus dem eingebetteten XML. Bitte gleichen Sie
> das PDF-Sichtbild mit diesen Daten ab.

Der Status setzt eine abgeschlossene XML-, Einbettungs- und PDF/A-Prüfung des
ursprünglichen Belegs voraus. Der Prüfbericht nennt die **geprüfte** Ausgabe
und das Profil. Eine im Dokument erklärte oder belegte konkrete Ausgabe kann
zusätzlich angegeben werden. Die Sichtkontrolle bleibt beim Nutzer.
Der Viewer verarbeitet Rechnungsdateien im Browser. Eine vollständige
Bestätigung setzt voraus, dass die erforderlichen Prüfungen dort für die
betreffende Datei ausgeführt werden können.

Für den deutschen B2B-Einsatz sind MINIMUM und BASIC-WL vom E-Rechnungsstatus
ausgenommen. Bei einem Hybridbeleg ist der strukturierte Teil für die
Umsatzsteuer maßgeblich. Technische Abweichungen des Containers, ein
Geschäftsregelfehler im XML und ein Fehler bei umsatzsteuerlichen Pflichtangaben
haben unterschiedliche Folgen. Der Viewer zeigt ausgewählte
[Umsatzsteuerangaben](german-vat.md) anhand der KoSIT-/FeRD-Zuordnung
gesondert an. Sie ändern das technische Ergebnis nicht. Tatsächlicher Umsatz, zutreffende
Steuerbehandlung und Vorsteuerabzug erfordern eine fachliche Prüfung.

[FeRD-FAQ](https://www.ferd-net.de/standards/zugferd-faq) ·
[BMF-FAQ 7 und 12a](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html) ·
[BMF-Schreiben 15.10.2026, Rn. 8–9 und 22–23](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.html) ·
[KoSIT-/FeRD-Zuordnung](https://xeinkauf.de/xrechnung/ustg/)

## Roadmap zur ersten Freigabe

| Schritt | Ergebnis | Stand |
| --- | --- | --- |
| 1. Testgrundlage | Wiederholbare Läufe mit drei Archiven und gezielten Negativfällen | Erledigt |
| 2. FeRD-Regelstand | Originalartefakte und XML-Prüfung für ZUGFeRD 2.5.2 und 2.6.0 | Erledigt. Die offenen Hybridregeln stehen in Schritt 4. |
| 3. PDF/A | Vollständige Browserprüfung je PDF/A-Stufe mit dokumentierter Regelabdeckung | In Arbeit. Der Referenzlauf deckt unter anderem XMP-Kennung, Unicode-Zuordnungen und ausgewählte Katalog- und Seitenregeln ab. |
| 4. EN16931 | XML- und Hybridprüfung gegen die FeRD-Originalregeln | XML-Vergleich erfolgt. Der Bericht weist alle Hybridregeln je Ausgabe aus. Die PDF/A-Vollprüfung bleibt offen. `BR-HYBRID-17` und `-18` erfordern eine Sichtprüfung. |
| 5. Freigabe im Viewer | Bestätigung, Prüfbericht und Sichtkontrolle für EN16931 | Nach 3 und 4 |
| 6. Weitere Profile und Ausgaben | Eigene Abnahmen für BASIC, EXTENDED und ältere ZUGFeRD-Ausgaben | Nach 5 |

### 1. Testgrundlage auf dem PDF-Zweig schaffen

`npm test` prüft die Baseline und die XMP-Korrekturen. `npm run test:ferd:all`
liest die lokalen, per SHA-256 festgelegten ZIPs
und prüft Extraktion, XML und bekannte Containerbefunde sowie gezielte
Negativfälle. Ein separater Chromium-Lauf der Basis `a3d83b2` ist im README
dokumentiert.

### 2. FeRD-Regelstand verbindlich festlegen

Das vollständige deutsche Paket 2.5.2 / Factur-X 1.09.2 vom 04.08.2026 ist
die erste Prüfgrundlage. Die Originale für XSD, Schematron, Codelisten und
Hybridregeln sind lokal mit ihren Prüfsummen erfasst. Anlage 3.d, Regel
`BR-HYBRID-02`, nennt PDF/A-3a, 3b und 3u sowie PDF/A-4f als Option.
Für 2.6.0 / Factur-X 1.10.0 enthält das vollständige deutsche Paket die
Regeln für CII D25A-1. Anhang 4.g (S. 110–113) beschreibt die Hybridregeln.
Die XML-Prüfung liefert für beide Stände einen eigenen Nachweis.
[Offizielles FeRD-Paket](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch) ·
[FeRD-Nutzungsrechte](https://www.ferd-net.de/ueber-uns/ressourcen-1/veroeffentlichungen/haftungsausschluss-und-nutzungsrechte)

### 3. PDF/A-Prüfung im Browser ausbauen

Der [PDF/A-3u-Referenzlauf](../README.md#pdfa-3u-mit-verapdf-abgleichen) prüft
388 Fälle mit Chromium und veraPDF 1.30.2. Beide Prüfer lehnen 197 Dateien ab.
Von den 191 durch veraPDF akzeptierten Dateien erhalten 174 im Viewer
`partial`. Neun lehnt der Viewer wegen des [Zeichenvorrats](#zeichenvorrat-der-eingebetteten-schrift)
ab und acht wegen `/Flags 0`. Eine dieser acht Dateien
enthält zusätzlich einen [unbenutzten `.notdef`-Eintrag](#notdef-bei-truetype).
Bei 335 Dateien stimmen sämtliche Fehlerkennungen überein. Die 53 Abweichungen
betreffen 36 Dateien mit [widersprüchlichen Schriftkennzeichen](#schriftkennzeichen-im-fontdescriptor),
14 mit einer unzutreffenden Kennzeichnung des Zeichenvorrats,
einen [impliziten Glyphennamen](#implizite-truetype-namen) und zwei defekte
XMP-Strukturen. Das Manifest legt die Einzelbefunde je Datei fest.

Die Browserregeln `6.6.4-1` bis
`6.6.4-3` erkennen fehlende PDF/A-Identifikation, falsche Teilnummer und eine
für das gewählte Ziel zu niedrige Stufe. Die reguläre Viewerprüfung verwendet
die deklarierte PDF/A-3-Stufe. Der Referenzlauf wählt 3u ausdrücklich.
`6.6.4-4` bis `6.6.4-7` prüfen die Präfixe der vier Eigenschaften im
Identifikationsnamensraum. Das Standardpräfix `pdfaid` und Elemente im
passenden Standardnamensraum bestehen den Abgleich. Bei mehrfach vorhandenen
Eigenschaften bleibt der Präfixbefund offen.

Die Regeln `6.1.7.1-1` und `6.1.7.1-2` prüfen die kodierte Byteanzahl
und die Zeilenumbrüche an den Grenzen von PDF-Streams. Der Worker verankert
`endstream` und `endobj` an der nächsten bekannten Objekt- oder
Querverweisgrenze. Enthält der Nutzinhalt beide Schlüsselwörter, bleibt
die tatsächliche Objektgrenze maßgeblich. Bei unvollständiger
Querverweiskette oder nicht eindeutigem Abschluss bleibt der Befund offen.
Die linearisierte Querverweisstruktur fällt unter diese Einschränkung.

Regel `6.1.7.1-3` prüft `/F`, `/FFilter` und `/FDecodeParms`. Regel
`6.1.7.2-1` prüft zugelassene Filter und `/Identity` als `/Crypt`-Parameter
an der richtigen Position der Filterliste. Der Viewer interpretiert
aufgelöste indirekte PDF-Nullwerte als fehlende Einträge und verwendet den
ISO-Standardwert `/Identity` bei fehlendem `/Name`. veraPDF 1.30.2 urteilt
bei einigen dieser Randfälle anders. Die Filter von Inline-Bildern haben
die eigene Regel `6.1.10-1`. Alle 57 FeRD/AWV-Rechnungs-PDFs bestehen die
vier Prüfungen.
[veraPDF-Streamregeln](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6171-1) ·
[ISO 32000-1, § 7.3.8](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=27)

Die Regeln `6.1.6-1` und `6.1.6-2` prüfen bei Hexadezimalstrings die gerade
Anzahl der Nicht-Leerzeichen und das Hexadezimalalphabet getrennt. Die
Erkennung findet vor der PDF.js-Korrektur statt. Sie erfasst aktive
PDF-Objekte, komprimierte Objekte, Trailer und dekodierte PDF-Inhalte.
Kommentare, Literalstrings und Bilddaten werden beim Tokenisieren als solche
übersprungen. Bei unvollständiger Struktur oder überschrittenem Prüflimit
bleibt der betroffene Befund offen.

Regel `6.1.10-1` prüft Inline-Bildfilter auf Seiten sowie in erreichbaren
Form-XObjects, Anmerkungsdarstellungen, Kachelmustern und Type-3-Glyphen.
Sie erkennt verbotene Filter wie `/LZW` und `/Crypt` auch in Filterlisten.
Bei einer unklaren Bildgrenze bleibt die Prüfung des nachfolgenden Inhalts
offen. Dazu gehören derzeit Inline-Bilder mit Flate- oder CCITT-Daten ohne
einen vorgeschalteten Filter, dessen Ende sich eindeutig bestimmen lässt.
Der Viewer beanstandet auch falsche Filterdatentypen, die veraPDF 1.30.2 in
einigen Gegenproben akzeptierte. Alle 57 FeRD/AWV-Rechnungs-PDFs bestehen
beide Hexadezimalregeln. In diesen Mustern gibt es keine Inline-Bilder.
[veraPDF-Regeln für Hexadezimalstrings](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-616-1) ·
[veraPDF-Regel für Inline-Bildfilter](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6110-1)

Regel `6.1.9-1` kontrolliert die Trennbytes im Kopf und die Zeilenenden
an den Grenzen indirekter PDF-Objekte. Zwischen den drei Teilen des
Objektkopfs ist je ein PDF-Leerzeichenbyte erforderlich. An den vorgesehenen
Zeilenenden sind LF, CR und CRLF zulässig. Der Worker prüft die aktiven
unkomprimierten Objekte und die Querverweisstreams der Revisionskette.
Bei eingebetteten `endobj`-Texten entscheidet der lexikalisch erkannte
Abschluss beziehungsweise das verifizierte Streamende. Ein nicht
eindeutig erkennbarer Abschluss lässt den Befund offen. In einer Gegenprobe
akzeptierte veraPDF 1.30.2 einen Kommentar zwischen Objektnummer und
Generation. Der Viewer verlangt dort das einzelne Trennbyte. Er prüft auch
einen älteren Querverweisstream, wenn `/Prev` weiterhin darauf zeigt.
[ISO 19005-3, § 6.1.9](https://cdn.standards.iteh.ai/samples/57229/c82288be2ba4477380a07c31c3818eef/ISO-19005-3-2012.pdf#page=13) ·
[veraPDF-Regel für indirekte Objekte](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-619-1)

Bei `6.1.8-1` validiert der Viewer die Bytefolgen von Schriftnamen,
Farbmitteln in Separation und DeviceN sowie Strukturtypnamen. Der
PDF-Parser löst zuvor die `#xx`-Escapes auf. Der Viewer interpretiert die
so erhaltenen Bytes als UTF-8, einschließlich der Bytes in komprimierten
PDF-Objekten. Die Rolle des jeweiligen Namens bestimmt seine Anwendbarkeit.
Farbmittel in Inline-Bildern können über die Farbressourcen referenziert
werden. Nicht auflösbare Verweise oder überschrittene Inspektionsgrenzen
lassen den betroffenen Befund offen. In separaten Schriftnamen-Gegenproben
meldet der Viewer ungültige Bytes, die veraPDF 1.30.2 akzeptiert hat.
Alle 57 FeRD/AWV-Rechnungs-PDFs bestehen beide Regeln.
[ISO 32000-1, § 7.3.5](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=26) ·
[veraPDF-Regel für UTF-8-Namen](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-618-1)

Die Regeln `6.1.13-1` bis `6.1.13-5` prüfen vorzeichenbehaftete 32-Bit-Ganzzahlen,
den Betrag reeller Zahlen von 1,175 × 10⁻³⁸ bis 3,403 × 10³⁸ sowie bis zu
32.767 dekodierte Bytes je String und 127 dekodierte Bytes je Name. Null
ist als reeller Wert zulässig. Der Worker vergleicht die Dezimalstellen
direkt und zählt die Bytes nach Auflösung der PDF-Syntax, einschließlich
`#xx` in Namen und Oktalescapes in Literalstrings. Er prüft Trailer,
aktive PDF-Objekte, komprimierte Objekte und die bereits erkannten
Inhaltsströme. Unauflösbare Inhalte und erreichte Inspektionsgrenzen
lassen den betroffenen Befund offen. In gezielten Gegenproben akzeptierte
veraPDF 1.30.2 zwei Werte außerhalb der reellen Grenzen durch
Gleitkommarundung. Bei einem Literalstring mit unmaskiertem CRLF am
Längenlimit meldete veraPDF einen Verstoß. Der Viewer zählt das CRLF als
ein LF-Byte gemäß ISO 32000-1, § 7.3.4.2.
Die 17 neuen Vergleichsfälle stimmen in den verglichenen Regeln überein.
[ISO 19005-3, § 6.1.13](https://cdn.standards.iteh.ai/samples/57229/c82288be2ba4477380a07c31c3818eef/ISO-19005-3-2012.pdf#page=14) ·
[veraPDF-Regeln für Implementierungsgrenzen](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6113-1)

Regel `6.2.2-1` prüft die PDF-Operatoren anhand von Anhang A der
ISO 32000-1. Auch innerhalb von `BX`/`EX` gelten die ursprünglichen
Tokengrenzen. Der Worker meldet etwa `qQ` als undefiniertes Token.
Strings, Kommentare und eindeutig begrenzte Inline-Bilddaten werden
bei der Operatorprüfung als solche behandelt. Bei einem undefinierten
Token in einer Ressource, deren Nutzung der Worker nicht bestätigen
kann, bleibt der Befund offen. Bei Form-XObjects verwendet er dafür
die im Grafikpfad ermittelten Aufrufe.

Regel `6.1.13-8` begrenzt die Verschachtelung von `q`/`Q`
auf 28. Die dekodierten Teile von `/Contents` bilden pro Seite einen
gemeinsamen Strom, Form-XObjects haben jeweils eine eigene Zählung.
Der Grenzwert gilt auch für unreferenzierte Ressourcen. In einer
Gegenprobe beanstandet der Viewer 29 verschachtelte `q` in einem
ungenutzten Form-XObject, das veraPDF 1.30.2 bei dieser Regel auslässt.
In einer weiteren Gegenprobe erkennt der Viewer einen undefinierten
Operator direkt nach einem bytegenau begrenzten Inline-Bild. veraPDF
findet dort das Bildende nicht und meldet keinen Operatorverstoß.
Bei unklarer Inhaltssyntax oder nicht eindeutig abgegrenzten
Inline-Bilddaten bleiben die betroffenen Befunde offen. Alle 57
FeRD/AWV-Rechnungs-PDFs bestehen beide Regeln. Die 15 neuen
Vergleichsfälle liefern in beiden Regeln übereinstimmende Befunde.
[veraPDF-Operatorregeln](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-622-1) ·
[PDF Association, TechNote 0010 A004](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=5) ·
[A010 zu unreferenzierten Ressourcen](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=14)

Regel `6.1.13-11` verlangt je Achse eine Ausdehnung von mindestens
3 und höchstens 14.400 PDF-Einheiten für `MediaBox`, `CropBox`,
`BleedBox`, `TrimBox` und `ArtBox`. Der Worker prüft die
deklarierten Ausdehnungen vor Anzeigezuschnitt, Rotation und
Umrechnung durch `/UserUnit`. Nur `MediaBox` und `CropBox` werden
im Seitenbaum geerbt. Die Standardwerte der übrigen Rahmen entsprechen
dem jeweils bereits geprüften Rahmen. Nicht zuverlässig bestimmbare
Rahmen lassen den Befund offen.

Der Worker löst auch einzeln referenzierte Koordinaten auf und
vergleicht die Dezimaldarstellung der vom PDF-Parser gelieferten Werte.
Damit vermeidet er Rundungsfehler bei der Subtraktion an den Grenzen.
Der Vergleich beruht auf der numerischen Präzision des Parsers.
Alle 57 FeRD/AWV-Rechnungs-PDFs bestehen die Regel. Die 24 neuen
Vergleichsfälle liefern übereinstimmende Befunde. Zusätzliche
Gegenproben dokumentieren Unterschiede bei Dezimalgrenzen, einzeln
referenzierten Koordinaten und nicht sicher auflösbaren Werten.
[ISO 19005-3, § 6.1.13](https://cdn.standards.iteh.ai/samples/57229/c82288be2ba4477380a07c31c3818eef/ISO-19005-3-2012.pdf#page=14) ·
[ISO 32000-1, Tabelle 30](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=85) ·
[veraPDF-Seitenrahmenregel](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6113-11)

Regel `6.2.2-2` prüft die lokale Definition benannter Schriften,
XObjects, Grafikzustände, Farbräume, Muster, Schattierungen und
Eigenschaftslisten. Bei Inline-Bildern prüft der Worker auch einen
benannten Farbraum. Maßgeblich ist das Ressourcenwörterbuch der
jeweiligen Seite, des Form-XObjects einschließlich
Anmerkungsdarstellungen, des Kachelmusters oder der Type-3-Schrift.
Der Worker prüft einen gemeinsam genutzten Stream je nach
zugehörigem Wörterbuch. Bei Type-3-Prozeduren ermittelt der bestehende
Schriftprüfpfad die tatsächlich dargestellten Glyphen.

Fehlende Definitionen sind ein Verstoß. Bei nicht auflösbaren Verweisen
oder einer nicht belegbaren Verwendung bleibt der Befund offen.
Verwendete Standardfarbräume wie `DefaultGray` werden auf ihre lokale
Zuordnung geprüft, soweit der Grafikpfad die Verwendung feststellen kann.
Alle 57 FeRD/AWV-Rechnungs-PDFs bestehen die Regel. Die 17 neuen
Vergleichsfälle liefern übereinstimmende Befunde. Zusätzliche Gegenproben
halten Abweichungen bei vollständig undefinierten Namen, geerbten
Standardfarbräumen und gemeinsam genutzten Seitenstreams fest.
[PDF Association, TechNote 0010 A002](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=8) ·
[A028 zu Standardfarbräumen](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=9) ·
[A003 zur lokalen Zuordnung](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=10)

Die Regeln `6.3.3-3` und `6.3.3-4` prüfen die normale Darstellung
`/AP /N`. Bei Widget-Anmerkungen ermittelt der Worker `/FT` über die
`/Parent`-Kette. Buttons brauchen mindestens einen Darstellungszustand.
Jeder vorhandene Zustand muss ein Form-XObject-Stream sein. Für andere
Anmerkungen ist `/N` selbst ein Form-XObject-Stream. Ist der Feldtyp
wegen eines nicht auflösbaren Verweises, einer zyklischen Kette oder
der Inspektionsgrenze nicht bestimmbar, bleibt der Befund offen.
Dieser Block prüft die Objektart des Darstellungsstreams und seine
Zuordnung zum Feldtyp.
[ISO 32000-1, § 12.5.5](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/PDF32000_2008.pdf#page=395) ·
[veraPDF-Regeln zur Darstellung](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-633-3)

Regel `6.4.1-3` erlaubt bei `/NeedAppearances` im Formularwörterbuch
nur den booleschen Wert `false` oder einen fehlenden Eintrag.
`6.4.2-1` verbietet `/XFA` im Formular, `6.4.2-2` den
`/NeedsRendering`-Eintrag im Katalog. PDF-Nullwerte entsprechen einem
fehlenden Eintrag. veraPDF 1.30.2 akzeptierte in konkreten Gegenproben
`/NeedsRendering false`, einen Darstellungsstream ohne Form-Typ und
einen Button mit einem Form-Stream und einem numerischen Zustandswert.
Der Viewer beanstandet diese Fälle. veraPDF meldete außerdem Verstöße
bei indirekten Nullwerten für `/XFA` und `/NeedsRendering`.
[ISO 32000-1, § 7.3.9](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/PDF32000_2008.pdf#page=29) ·
[veraPDF-Regeln für Formulare](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-641-3)

Regel `6.6.2.1-1` prüft den Metadatenstrom im Dokumentkatalog sowie seine
Einträge `/Type /Metadata` und `/Subtype /XML`. Ein unauflösbarer Verweis
bleibt im Viewer offen. Der Referenzlauf meldet bei einem Verweis auf ein
fehlendes Objekt einen Verstoß. Die Regeln `6.6.2.1-2` und `6.6.2.1-3`
prüfen `bytes` und `encoding` im XMP-Paketkopf auch an erreichbaren
PDF-Objekten. Der Worker folgt indirekten Verweisen und liest `/Metadata`
auch an Seiten und Form-XObjects. Bei unauflösbaren Objekten, nicht lesbaren
Strömen oder Erreichen der Inspektionsgrenzen bleibt der betroffene Befund
offen. Der Viewer wertet die Attribute der `xpacket`-Verarbeitungsanweisung
aus. veraPDF 1.30.2 kann bei Namensfragmenten in anderen Attributwerten oder
bei einer `xpacket`-Anweisung innerhalb des XML-Elements anders urteilen.
[veraPDF-Regelreferenz für Metadatenströme](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6621-1) ·
[Adobe XMP-Spezifikation, Teil 3](https://developer.adobe.com/xmp/docs/xmp-specifications/)

Regel `6.6.2.1-4` prüft XML 1.0 und unterstützte XMP/RDF-Formen wie
`rdf:Description`, einfache Werte, Strukturen und Listen. Fehlendes
`rdf:RDF` und unvereinbare RDF-Attribute sind Verstöße. Bei DTDs, sonstigen
nicht ausgewerteten RDF-Formen und fehlender Strukturevidenz bleibt der Befund
offen. Regel `6.6.2.1-5` prüft die ursprüngliche Bytefolge und eine vorhandene
XML-Kodierungsdeklaration. Ein lesbares UTF-16-Paket kann die erste Regel
bestehen und die UTF-8-Regel verletzen. Bei fehlerhafter Serialisierung lässt
der Viewer die Kodierung offen, sofern weder Bytes noch Deklaration eine
abweichende Kodierung belegen. veraPDF 1.30.2 meldet hier teils beide Regeln
als Verstoß und akzeptiert in anderen Fällen nach einer Reparatur auch
ungültige UTF-8-Bytes. Alle 57 FeRD/AWV-Rechnungs-PDFs bestehen beide Regeln.
Bei E04 und E14 aus dem FNFE-Archiv 2.5.2 enthält dasselbe XMP-Paket zwei
benachbarte `rdf:RDF`-Elemente. Beide Dateien bestehen die Struktur- und
Kodierungsprüfung. Die Übersicht der [XMP-Spezifikation von September 2005](https://printtechnologies.org/standards/files/xmp-specification-sep05.pdf#page=21)
zeigt auf S. 21 einen einzelnen Block. Die Detailvorgabe auf S. 22
verwendet dafür „should“. Für [PDF/A-3](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6621-4)
werten wir das als Empfehlung. [RDF/XML 2004, Abschnitt 7.2.1](https://www.w3.org/TR/2004/REC-rdf-syntax-grammar-20040210/#start)
erlaubt mehrere unabhängige Anwendungen der Grammatik in einem XML-Dokument.

Der Viewer prüft jeden Block und verlangt für dieses Ergebnis eindeutige,
voneinander unabhängige Eigenschaften desselben Dokuments. Bei mehrfach
definierten Eigenschaften, unklaren Subjekten oder verschachtelten
Dokumentverweisen bleibt die gemeinsame Struktur offen.
Der Viewer setzt weder eine PDF/A-Kennung noch eine Erweiterung mit ihrer Definition
aus verschiedenen Blöcken zusammen. Die Warnung der Hybridprüfung bleibt erhalten.
Bei Gegenproben mit ungültiger Kategorie oder ungültigem `rdf:parseType` im
zweiten Block meldete veraPDF 1.30.2 den Fehler erst nach Zusammenführung
der beiden Blöcke. Der Viewer erkennt ihn bereits im Originalaufbau.
[XML 1.0, Abschnitt 4.3.3](https://www.w3.org/TR/2004/REC-xml-20040204/#charencoding) ·
[RDF/XML-Grammatik](https://www.w3.org/TR/2004/REC-rdf-syntax-grammar-20040210/#section-grammar) ·
[Adobe XMP für PDF](https://printtechnologies.org/standards/files/xmp-specification-sep05.pdf#page=100)

Die Regeln `6.9-1` bis `6.9-4` prüfen die Standard- und
Alternativkonfigurationen von PDF-Ebenen. Die Namen müssen vorhanden,
nichtleer und nach dem Dekodieren eindeutig sein. Schon die Anwesenheit des
Schlüssels `/AS` ist ein Verstoß. Bei vorhandenen `/Order`-Listen prüft der
Viewer, ob sie alle aktiven Gruppen der effektiven Querverweistabelle
referenzieren. Verschachtelte Arrays und ihre Texte als Gruppenbeschriftung
werden berücksichtigt. Der Vergleich erfolgt anhand der Objektverweise.
In Gegenproben mit gleich benannten Gruppen oder aktiven Gruppen außerhalb
der Katalogliste `/OCGs` hat veraPDF 1.30.2 fehlende Verweise akzeptiert.
Ohne Ebenenkonfigurationen sind die Regeln nicht anwendbar.
[veraPDF-Regelreferenz für optionale Inhalte](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-69-1) ·
[ISO 32000-1, Tabelle 101](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=238)

Die Regeln `6.10-1`, `6.10-2` und `6.11-1` prüfen unzulässige
Katalog- und Seiteneinträge. Direkte und aufgelöste indirekte PDF-Nullwerte
gelten als fehlender Eintrag. Bei unauflösbaren Verweisen bleibt der Befund
offen. Alle 57 FeRD/AWV-Rechnungs-PDFs bestehen diese drei Regeln und
die vier Präfixregeln im Viewer.
[veraPDF-Regelreferenz für Katalog und Seiten](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-610-1)

`6.2.11.7.2-1` prüft die Unicode-Zuordnung verwendeter Codes auch bei
unsichtbarem Text für Level A und U. Der Worker liest in Identity-H/V-CMaps
Einzelzuordnungen und Bereichszuordnungen. Bei `bfrange` unterstützt er
fortlaufende Ziele und Listen von Zielwerten. Eingebettete Basis-CMaps
liefert der `/UseCMap`-Verweis. Bis zu fünf Ebenen von Basis-CMaps
können die Codebereiche und fehlende Zuordnungen beisteuern. Ein optionaler
`usecmap`-Operator vor den Zuordnungen muss zur eingebetteten Basis passen.
Abweichende Codebereiche, zyklische oder unauflösbare Verweise und
`bfrange`-Quellbereiche über eine Bytegrenze lassen den
Befund offen. Bei einem Überlauf des letzten Zielbytes bleibt die Prüfung
ebenfalls offen.

`6.2.11.7.2-2` prüft U+0000, U+FEFF und U+FFFE in den wirksamen
Zielwerten verwendeter Zeichencodes, auch in längeren Unicode-Folgen.
Lokale Zuordnungen haben Vorrang vor geerbten. Bei Überlappungen innerhalb
einer Karte gilt je Quellcode die zuletzt definierte Zuordnung. Die
unveränderten Teile eines Bereichs behalten ihren Versatz zum ursprünglichen
Zielwert. Beide Prüfungen bestehen für alle 57 FeRD/AWV-Rechnungs-PDFs.
[ISO 32000-1, § 9.10.3](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=303) ·
[veraPDF-Unicode-Regeln](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-2)

Die 14 Vergleichsfälle zu Vererbung und Überschneidungen liefern
übereinstimmende Befunde. In weiteren
Gegenproben gibt veraPDF 1.30.2 einer geerbten Zuordnung den Vorrang oder
verwendet bei einer Überlappung einen früheren Wert. Diese Unterschiede
sind als eigene Tests für die PDF/A-Befunde dokumentiert.
[Adobe CMap-Spezifikation, Abschnitt 5.2](https://adobe-type-tools.github.io/font-tech-notes/pdfs/5014.CIDFont_Spec.pdf#page=52) ·
[Abschnitt 5.4 zur Vererbung](https://adobe-type-tools.github.io/font-tech-notes/pdfs/5014.CIDFont_Spec.pdf#page=56)

Für Type 1, MMType1, Type 3 und TrueType prüft der Worker `ToUnicode`
mit einem Byte je Quellcode. Bei fehlender Zuordnung kann ein belegter
Glyphenname aus MacRoman, MacExpert, WinAnsi oder aus den eindeutig
zuordenbaren `/Differences`-Einträgen die Zuordnung liefern. Dabei
verwendet der Worker die Adobe Glyph List einschließlich ihrer
Mehrzeichen-Namen. Eine vorhandene explizite Zuordnung wird weiterhin
auf unzulässige Zielwerte geprüft.

Für Type 0 bestimmt der Worker die Quellcodebreite aus einer belegten
eingebetteten oder benannten `/Encoding`-CMap. Er unterstützt dabei ein bis
vier Bytes und unterscheidet beispielsweise `<01>` von `<0001>`. Eingebettete
und benannte `/UseCMap`-Basen können die Codebereiche beisteuern.
21 Referenzfälle zu Schriftkodierungen stimmen in beiden Unicode-Regeln
mit veraPDF 1.30.2 überein. Abweichungen bei gleichem Zahlenwert
unterschiedlich breiter Quellcodes und bei vier Byte langen Codes
sind separat getestet.
[ISO 32000-1, § 9.10.2–3](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=301) ·
[Adobe Glyph List](https://github.com/adobe-type-tools/agl-aglfn/blob/master/glyphlist.txt)

Für Adobe-GB1, Adobe-CNS1, Adobe-Japan1 und Adobe-Korea1 sucht der Worker
eine fehlende `ToUnicode`-Zuordnung über die CID in der passenden lokalen
Adobe-Unicode-Tabelle. Explizite Zuordnungen haben Vorrang. Widersprüchliche
Angaben zur Zeichensammlung, fehlende Ressourcen und ausstehende Zuordnungen
in neueren Supplements lassen den Unicode-Befund offen. Fehlt eine belegbare
Zuordnung in einer vollständig abgedeckten Sammlung, meldet der Worker einen
Verstoß. 16 weitere Referenzfälle stimmen in den Unicode-Regeln mit veraPDF
1.30.2 überein. Separate Tests halten Unterschiede bei nicht zugewiesenen,
nur über `.notdef` definierten oder abgebrochenen Eingabecodes fest. Die
Prüfung der zulässigen CMap-Namen und der Kompatibilität der Supplements
gehört zu den separaten PDF/A-Strukturregeln.
[Adobe CMap-Ressourcen](https://github.com/adobe-type-tools/cmap-resources/) ·
[veraPDF-Unicode-Regeln](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-1)

Für einfache eingebettete Type-1-Schriften liest der Worker deklarative
PostScript-Kodierungen aus dem Klartextabschnitt vor `eexec`. Bei CFF1 und
namebasiertem OpenType-CFF ergibt sich der Glyphenname aus der Kodierung,
dem Zeichensatz und dem zugehörigen CharString-Index. Explizite PDF-
`/Differences` ersetzen den jeweiligen Eintrag. Der Worker gleicht den
ermittelten Namen mit der Adobe Glyph List ab. Für binäre Type-1-Programme
prüft der Worker auch die Originalabschnitte nach `/Length1`, `/Length2`
und `/Length3`. Er entschlüsselt den `eexec`-Abschnitt und liest die
darin definierten `CharStrings`. Ein belegter Eintrag bestätigt die
Glyphendefinition. Der Worker erkennt auch die verbreitete bedingte
StemSnap-Hinweisdeklaration in URW-Schriften anhand ihrer Syntax.
[Adobe Type 1 Font Format, Abschnitte 2.4 und 7](https://adobe-type-tools.github.io/font-tech-notes/pdfs/T1_SPEC.pdf#page=67)

Für sichtbare Type-1-Glyphen verfolgt der Worker den entschlüsselten
CharString bis zum Programmende. Er prüft Operandenstapel, Metrik- und
Pfadbefehle, lokale `callsubr`-Aufrufe und gültige Rücksprünge. Fehlende
aufgerufene Subroutinen, fehlerhafte Operanden und ungültige Abschlüsse
führen zu einem Glyphenbefund. Die Analyse bleibt bei mehrdeutigen
Operationen und überschrittenem Analysebudget offen. Sie folgt nur
Subroutinen, die beim Prüfen des verwendeten Glyphenprogramms erreicht werden.
Bei der erkannten URW-Hint-Ersetzung prüft der Worker beide möglichen
Subroutinen. Das angeforderte Ziel darf nur Hints setzen, die Ersatzroutine
kehrt ohne Änderung zurück.
[Adobe Type 1 Font Format, Kapitel 6 und 8](https://adobe-type-tools.github.io/font-tech-notes/pdfs/T1_SPEC.pdf#page=54)

Für Flex erkennt der Worker belegte Hilfsprozeduren und prüft die vier
festgelegten lokalen Subroutinen, die sieben Punktaufnahmen, den absoluten
Endpunkt und die Rückgabe des aktuellen Punkts. Die Adobe-Hilfsprozeduren
aus Version 1.1 erkennt er am SHA-256-Wert ihrer normalisierten Token.
Bei `seac` löst er die
Basis- und Akzentglyphe in der ursprünglichen Schriftkodierung auf und
prüft ihre Konturen und Metriken. Für gefüllte Type-1-Konturen prüft der
Worker die tatsächliche Ausdehnung kubischer Bézierkurven. Er grenzt
Extrempunkte durch Teilung der Kurve mit gerichteter Rundung ein. Liegt
die berechnete äußere Grenze innerhalb der `FontBBox`, ist die Kontur
vollständig eingeschlossen. Ein nachweislich außerhalb liegender
Konturpunkt ergibt einen Verstoß.
Die Prüfung erfasst auch Flex und die verschobene Akzentkontur bei `seac`.
Mehrdeutige Platzierungen und numerisch unentscheidbare Grenzen bleiben
offen. Bei gewöhnlichen Glyphen darf die Schrift eine Nullbox angeben.
[PostScript Language Reference, Tabelle 5.3](https://www.adobe.com/jp/print/postscript/pdfs/PLRM.pdf#page=339)

Weitere belegte Fälle sind die standardisierte Counter-Control-Folge
über `OtherSubrs` 12 und 13 sowie Erweiterungen ab Index 32. Der Worker
prüft leere Prozeduren, feste Stapeloperationen, neutrale Rechenschritte
und begrenzte `if`- und `ifelse`-Verzweigungen mit literalen Blöcken.
Bei einer unbestimmten Bedingung muss der Argumentstapel nach beiden
Zweigen nachweislich gleich sein. Der CharString muss sämtliche belegten
Rückgaben unmittelbar mit `pop` übernehmen. Die Prozedur darf dabei
genau die ersten Argumente in ihrer ursprünglichen Reihenfolge zurückgeben
und keine weiteren Werte auf dem PostScript-Stapel hinterlassen. Die
Anzeige folgt demselben Type-1-Ersatzverhalten und verwirft die übrigen
Argumente. Bei `repeat` prüft der Worker jeden Durchlauf eines literalen
Blocks, wenn sich seine Wiederholungszahl als feste nichtnegative Ganzzahl
nachweisen lässt. Auch Durchläufe eines leeren Blocks zählen zum
gemeinsamen Analysebudget. Bei `for` müssen Start, Schritt und Grenze
feststehen. Der Worker prüft ganzzahlige sowie auf- und absteigende
reelle Folgen mit binär exakt darstellbaren Werten. Die Analyse liest
einfache Dezimalliterale ohne Exponent. Reelle Operanden und
Rechenergebnisse müssen auf dem begrenzten
Binärraster liegen und in IEEE-754-Binär32 exakt darstellbar sein. Das
gilt auch für den Zählerwert, mit dem die Schleife endet. Ganzzahlen und
reelle Werte wie `1.0` bleiben auf dem Stapel typisiert. Bei ganzzahligem
Start und reellem Schritt müssen die Varianten mit ganzzahligem oder
reellem erstem Zähler zum selben Stapelergebnis führen. Schrittweite null,
Rundungsverluste, eine ausschließlich reelle Grenze bei ganzzahligem
Start und Schritt, unbestimmte Operanden und externe Abhängigkeiten
lassen den Befund offen.
[Adobe Type 1 Font Format, Abschnitte 6.4 und 8.3–8.4](https://adobe-type-tools.github.io/font-tech-notes/pdfs/T1_SPEC.pdf#page=55) ·
[Type 1 Font Format Supplement, Abschnitt 2](https://adobe-type-tools.github.io/font-tech-notes/pdfs/5015.Type1_Supp.pdf#page=7) ·
[PostScript Language Reference, `repeat`](https://www.adobe.com/jp/print/postscript/pdfs/PLRM.pdf#page=659) ·
[PostScript Language Reference, `for`](https://www.adobe.com/jp/print/postscript/pdfs/PLRM.pdf#page=610)

Sechs zusätzliche Referenzfälle stimmen in den verglichenen Regeln mit
veraPDF 1.30.2 überein. In separaten Gegenproben besteht die
Glyphenprüfung bei veraPDF trotz fehlender aufgerufener Subroutine,
falscher Operandenanzahl oder fehlendem `endchar`. Der Viewer meldet dafür
einen Verstoß.

Für Flex, `seac` und weitere `OtherSubrs` stimmen sechs zusätzliche
Referenzfälle in den verglichenen Regeln mit veraPDF 1.30.2 überein.
Separate Gegenproben erfassen unter anderem eine fehlende `seac`-Komponente
und einen inkonsistenten Flex-Endpunkt, bei denen veraPDF die Glyphenprüfung
bestehen ließ.

Zehn weitere Referenzfälle prüfen eng umschlossene Konturen und nachweislich
stapelneutrale Prozeduren. Separate Gegenproben erfassen einen Kurvenüberstand
zwischen den Endpunkten sowie veränderte oder nicht sicher bestimmbare
`OtherSubrs`-Rückgaben. veraPDF 1.30.2 meldete dort keinen Glyphenverstoß.

Neun weitere Referenzfälle prüfen belegbare Verzweigungen und vollständige,
teilweise oder leere Rückgaben. Separate Gegenproben halten den Befund unter
anderem bei abweichenden Argumenten, verzögerten `pop`-Befehlen und
überschrittenen Analysegrenzen offen.

Fünf weitere Referenzfälle prüfen `repeat` mit festen Wiederholungszahlen,
darunter verschachtelte Blöcke und Teilrückgaben. Separate Gegenproben halten
den Befund bei unbekannten oder unzulässigen Wiederholungszahlen und bei
überschrittenen Analysegrenzen offen.

Fünf Referenzfälle zu `for` decken auf- und absteigende Folgen mit
erreichter Grenze, leere Bereiche, verschachtelte Schleifen und
Teilrückgaben ab. Separate Gegenproben prüfen unbestimmte Schleifenwerte,
veränderte Stapelergebnisse und das gemeinsame Analysebudget der Schleifen.

Fünf weitere Referenzfälle prüfen exakte reelle `for`-Folgen, auch mit
gemischten Operanden und berechneten Schritten. Separate Gegenproben halten
den Befund bei Rundungsverlust, uneindeutiger Typumwandlung oder einem
reellen Wert an einer Stelle mit Ganzzahlpflicht offen.

Bei nichtsymbolischen TrueType-Schriften prüft der Worker Glyphenauswahl
und Textentnahme getrennt. Eine native Macintosh-Tabelle kann die
Glyphenauswahl belegen. Ohne PDF-`/Encoding` und ohne `ToUnicode` fehlt
die Unicode-Zuordnung. Eine ausdrücklich angegebene `/StandardEncoding`
ist keine zulässige Basiskodierung. Ein gültiges `ToUnicode`-Ziel bleibt
auch dann wirksam. Die Pflicht zur PDF-Kodierung fällt unter die separate
Regel `6.2.11.6-2`. Nicht lesbare Unicode-Zuordnungen bleiben offen.
Ein exakter Name in `post` kann die Glyphenabdeckung auch dann belegen,
wenn der Name keinem einzelnen Unicode-Wert entspricht.
[ISO 32000-1, Abschnitte 9.6.6 und 9.9](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=273) ·
[OpenType-`cmap`-Spezifikation](https://learn.microsoft.com/en-us/typography/opentype/spec/cmap) ·
[OpenType-`post`-Spezifikation](https://learn.microsoft.com/en-us/typography/opentype/spec/post)

Für symbolische TrueType-Schriften liest der Worker die ursprüngliche
Windows-Symboltabelle `(3,0)` mit einem belegten Präfix `0x00`, `0xF0`,
`0xF1` oder `0xF2`. Fehlt sie, kann er die Macintosh-Tabelle `(1,0)` verwenden.
Fehlen nachweislich beide Tabellen, meldet der Worker für sichtbaren Text
eine fehlende Glyphenzuordnung nach `6.2.11.4.1-2`. Das belegt keine
Auswahl von `.notdef`. Der Glyphenindex `0` löst dagegen einen
`.notdef`-Befund aus. Mehrdeutige oder
beschädigte Tabellen lassen den Glyphenbefund offen. Ein symbolischer
Quellcode braucht für die Unicode-Prüfung einen expliziten `ToUnicode`-Wert.
Das gilt auch bei unsichtbar verwendetem Text.
[ISO 32000-1, Abschnitt 9.6.6.4](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=274) ·
[veraPDF-Unicode-Regeln](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-1)

21 der 22 Referenzfälle zu nativen Schriftkodierungen stimmen in beiden
Unicode-Regeln mit veraPDF 1.30.2 überein. Der
[erweiterte TrueType-Vergleich](../README.md#erweiterter-truetype-vergleich)
prüft 246 Proben. Bei 69 unterscheiden sich die Einzelbefunde, bei zehn
auch die Ablehnungen. 38 Proben haben [widersprüchliche Schriftkennzeichen](#schriftkennzeichen-im-fontdescriptor).
Die übrigen Gruppen umfassen zwölf Fälle mit [StandardEncoding](#standardencoding-bei-truetype),
16 mit [`.notdef`](#notdef-bei-truetype), fünf mit [unzulässigen Namen ohne Schriftprogramm](#truetype-ohne-schriftprogramm)
und einen mit dem [impliziten Namen `A` ohne Schriftprogramm](#implizite-truetype-namen).
Drei davon weisen zugleich widersprüchliche Schriftkennzeichen auf.
Für `native-ttf-missing-code.pdf` stimmen jetzt auch die Einzelbefunde überein.

Bei den 17 Referenzfällen für symbolische TrueType- und verschlüsselte
Type-1-Schriften stimmen die bisherigen Glyphen- und Unicode-Befunde überein.
Für die elf TrueType-Dateien meldet der Viewer zusätzlich einen
[Widerspruch zum Zeichenvorrat](#zeichenvorrat-der-eingebetteten-schrift). In separaten
Gegenproben meldet veraPDF bei einem TrueType-Glyphenindex `0` die fehlende
Glyphe, während der Viewer auch `.notdef` beanstandet. In einer weiteren
Gegenprobe verwendet veraPDF eine PDF-`/Encoding`-Angabe zur Unicode-Zuordnung
einer symbolischen Schrift und beanstandet das Feld zugleich nach
`6.2.11.6-3`. Der Viewer verlangt in diesem Fall `ToUnicode`.

#### Abdeckung der PDF/A-Regeln

Der Viewer hat für alle 148 ISO-Regelkennungen des 3u-Profils von veraPDF
1.30.2 und alle 146 des 3b-Profils inhaltliche Prüfungen. Die Abdeckung
einzelner Regeln ist eingeschränkt. Die zwei Unicode-Regeln für 3u gelten
bei 3b nicht. Weitere 22 eigene Befunde betreffen etwa Querverweise und
Schriftkennzeichen. Die Gesamtbewertung bleibt bei nachgewiesenen Verstößen
`invalid`, andernfalls `partial`.

Das [Regelverzeichnis](../src/pdfa-profiles.mjs) trägt die Kennung
`streetblock-pdfa-3/2+verapdf-1.30.2`. Für 3u erwartet es 148 ISO-Regeln
und 22 Zusatzbefunde. Für 3b erwartet es 146 ISO-Regeln, dieselben 22
Zusatzbefunde und zwei ausdrücklich als nicht anwendbar markierte
Unicode-Regeln. Beide Berichte haben damit 170 Einträge. Die
[Profiltests](../tests/pdfa-profiles.test.mjs) sichern die Kennungen der
Referenzprofile über getrennte Prüfsummen ab und ersetzen oder entfernen
jede erwartete Regel einzeln. Bei 3a fehlen noch sieben Regeln der Stufe A.
4f hat kein unterstütztes Regelverzeichnis.

Für eine Bestätigung müssen genau die erwarteten Kennungen jeweils einmal
vorkommen. Anwendbarkeit, Ergebnis, Fundstelle und Nachweis müssen zusammenpassen.
Mehrdeutige oder lückenhafte Worker-Befunde lassen die jeweilige Prüfung offen.
Ein nachvollziehbarer Fehler des zuständigen Prüfers hat unabhängig von der
Reihenfolge Vorrang. Bei Regeln für PDF-Objekte und Inhaltsströme müssen
beide Quellen vorliegen, um einen Verstoß ausschließen zu können.

Ein künftiges positives Gesamturteil setzt außerdem den unveränderten,
im selben Viewer erzeugten Bericht voraus. Eine interne Objektzuordnung
geht beim Export oder Kopieren verloren. Sie ist keine digitale Signatur.
Der XML-Prüfer vergleicht die Prüfsummen, die Profilkennung BT-24 und den
nationalen Kontext aus BT-40 und BT-55. Importierte Berichte und Ergebnisse
aus frei übergebenen Parsern können weiterhin Fehler anzeigen. Die
[Gegenproben](../tests/pdf-report-trust.test.mjs) prüfen auch ein komplett
nachgebautes positives Ergebnis mit passenden Prüfsummen.

| Bereich im Profil 3u | Kennungen mit inhaltlicher Prüfung |
| --- | ---: |
| Dateistruktur (6.1) | 27 |
| Grafik, Farben und Schriften (6.2) | 58 |
| Anmerkungen und Formulare (6.3–6.4) | 15 |
| Aktionen (6.5) | 4 |
| Metadaten (6.6) | 33 |
| Eingebettete Dateien (6.8) | 4 |
| Weitere Dokumentmerkmale (6.9–6.11) | 7 |

Der [PDF.js-Worker](https://github.com/Streetblock/pdf.js/commit/e1a333d8080db39efd96779045b60d20f74de055)
ergänzt 26 Regeln aus dem [veraPDF-Profil](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules).

| Regeln | Gegenstand und Grenzen |
| --- | --- |
| `6.1.12-1/-2` | Im Katalog unter `/Perms` sind nur `/UR3` und `/DocMDP` erlaubt. Bei `/DocMDP` prüft der Worker auch Signaturreferenzen in weiteren Signaturfeldern auf verbotene Digest-Einträge. Die Echtheit der Signatur bleibt ungeprüft. |
| `6.1.13-7` | Die Grenze beträgt 8.388.607 aktive indirekte Objekte. Der Worker berücksichtigt Revisionen und komprimierte Objekte und lässt freie sowie ersetzte Einträge außer Betracht. Die maximale Objektnummer und `/Size` wären ungeeignet. Oberhalb des Leselimits von 100.000 Querverweiseinträgen bleibt die Prüfung offen. |
| `6.2.5-1…6`, `6.2.6-1` | Grafikzustände, Halbtonraster einschließlich Prozess- und Sonderfarben sowie Farbwiedergabeabsichten in `ri`, `/RI` und Bildern. Das Verbot von `/TR` auf der Ebene des Grafikzustands betrifft keine Transferfunktion innerhalb einer Soft Mask. |
| `6.2.8-1…5`, `6.2.9-1…3` | Verwendete Bilder und Masken, Inline-Bilder, Form- und PostScript-XObjects. Geprüft werden unter anderem Bittiefe, Interpolation, OPI, alternative Bilder und externe Form-Referenzen. Unbenutzte benannte Ressourcen lösen allein keinen Fehler aus. |
| `6.2.11.2-1…7`, `6.2.11.3.2-1` | Typ, Untertyp, Schriftname, einfacher Codebereich und Breitenarray, Schriftprogramm-Untertyp und explizite Zuordnung bei eingebetteten CIDFontType2-Schriften. Die Ausnahmen für Standardschriften gelten nur für die 14 kanonischen Type-1-Namen. Eine Schrift muss tatsächlich zur Textausgabe herangezogen werden. |

Der [nächste Worker-Stand](https://github.com/Streetblock/pdf.js/commit/0b7e52977265470c150dc70df3c1303bf4318048)
enthält die fünf übrigen Schriftregeln. Die
[Gegenproben](../tools/compare-pdfa-dictionaries.mjs) prüfen auch die Grenzen der Auswertung.

| Regel | Gegenstand und Grenzen |
| --- | --- |
| [`6.2.11.5-1`](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62115-1) | Die Breite einer verwendeten Glyphe darf höchstens um eine Einheit abweichen. Nur im Modus 3 ausgegebener Text ist ausgenommen. Ein späterer sichtbarer Aufruf wird erneut geprüft. Bei einfachen Schriften gelten `/Widths` und außerhalb des Intervalls die Ersatzbreite. Bei CID-Schriften liefern `/W` und `/DW` die horizontale Breite zum CID. Im TrueType-Programm erfolgt die Abfrage über die tatsächlich zugeordnete Glyphennummer. |
| `6.2.11.3.3-2` | Bei eingebetteten Encoding-CMaps müssen Dictionary und CMap dieselbe Schreibrichtung angeben. Ohne `/WMode` gilt 0. Unklare Zuweisungen bleiben offen. |
| `PDF-CMAP-WMODE` | Die beiden Werte müssen jeweils 0 oder 1 sein. Zwei identische Zweien bestehen die [Gleichheitsprüfung](pdfa-streng-schriften.md), verletzen aber die Wertvorgabe des PDF-Grundformats. |
| `6.2.11.4.2-1` | Bei eingebetteten Type-1-Teilschriften wird ein vorhandenes `/CharSet` mit allen ursprünglichen Glyphennamen verglichen. Auch unbenutzte Namen zählen. `.notdef` ist implizit. |
| `6.2.11.4.2-2` | Ein vorhandenes `/CIDSet` wird mit dem CID-Bestand der eingebetteten Teilschrift verglichen. Maßgeblich sind die CID-Werte des CFF-Programms oder die Zuordnung zu den TrueType-Glyphen. Eine widersprüchliche Zuordnung lässt die Prüfung offen. |
| `6.2.11.6-1` | Für gerenderten Text muss eine nichtsymbolische TrueType-Schrift mindestens einen anderen Kodierungseintrag als Microsoft Symbol haben. Doppelte Symbol-Einträge genügen nicht. Die konkrete Glyphenzuordnung bleibt eine eigene Prüfung. |

Die [TrueType-Bibliothek](https://github.com/Streetblock/pdfa-validator/tree/e47bc8f4efd9b52a2650ce5bc29905e70b951b76#truetype-api-v1)
rechnet den horizontalen Vorschub aus [`hmtx`](https://learn.microsoft.com/en-us/typography/opentype/spec/hmtx)
über [`unitsPerEm`](https://learn.microsoft.com/en-us/typography/opentype/spec/head)
ohne vorheriges Runden in PDF-Einheiten um. Type 1 nutzt die nachgewiesenen
Vorschübe aus `hsbw` oder `sbw` einschließlich der Schriftmatrix, Type 3 die
erste Anweisung `d0` oder `d1` des Zeichenprogramms. Breiten aus CFF-CharStrings,
mehrdeutige Zuordnungen und unlesbare Metriken können offen bleiben.

Die 183 Originale (171 × 3u, 12 × 3b) erhalten weiterhin `partial`.
Alle bestehen den Breitenvergleich. Für die anderen vier neuen Regeln
gibt es in diesen Dateien keine anwendbaren Fälle im Viewer.
Bei allen bleibt die zusätzliche Prüfung `PDF-FONT-REPERTOIRE` für
Adobe-Identity offen. Extraktionstext allein beweist die ursprünglichen
Glyphennamen nicht. Bei allen 183 Originalen ist dies der einzige offene Befund.
Die [FeRD-Tests](../tests/ferd-test-harness.mjs) prüfen für jedes Original
die genaue Liste dieser offenen Befunde.

Der [PDF.js-Worker](https://github.com/Streetblock/pdf.js/commit/19ab09da2faf0b98292aa2b66a17deffaaafff0a)
ermittelt für die vier Farbregeln, fünf JPEG-2000-Regeln, die CID-Obergrenze
und die drei Signaturregeln das Feld `applicability`.
Ein gesicherter Fund genügt für `applicable`, auch wenn ein anderer
Teilbaum unlesbar bleibt. Nur eine vollständige Suche ohne Fund liefert
`not-applicable`. Bei offenen Pfaden, überschrittenen Prüflimits oder
reparierten Querverweisen bleibt die Anwendbarkeit `unknown`, soweit
kein verlässlicher Fund vorliegt. Der Viewer übernimmt eine unklare oder
widersprüchliche Meldung niemals als Ausschluss.

Für verwendete JPEG-2000-Bilder prüft die
[Bibliothek](https://github.com/Streetblock/pdfa-validator/tree/f06c7489f128a48fc2b4bae4dfd6a57242696f23#jpeg-2000-api-v1)
die unveränderten JP2-Daten. Erfasst werden auch aufgerufene Forms,
Darstellungsströme, Bildmasken und Vorschaubilder. Ein belegter Verstoß
genügt je Regel für `fail`. Bei lückenhafter Suche oder unlesbaren Bildern
bleibt die jeweilige Regel ansonsten `unknown`. Erst wenn alle verwendeten
Bilder die Regel erfüllen, erhält sie `pass`.

| [JPEG-2000-Regel](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6283-1) | Inhaltliche Prüfung |
| --- | --- |
| `6.2.8.3-1` | Ein, drei oder vier Farbkanäle. Eindeutig durch `cdef` ausgewiesene Deckkraftkanäle zählen separat. |
| `6.2.8.3-2` | Eine Farbspezifikation oder bei mehreren `colr`-Boxen genau eine mit `APPROX = 1`. |
| `6.2.8.3-3` | Die ausgewählte Spezifikation verwendet `METH` 1, 2 oder 3. |
| `6.2.8.3-4` | Bei Methode 1 ist `EnumCS` 19 (CIEJab) ausgeschlossen. |
| `6.2.8.3-5` | Einheitlich 1 bis 38 Bit pro Farbkanal, keine `bpcc`-Box. Das Vorzeichenbit zählt getrennt. Geprüft werden Bildkopf und SIZ-Marker. |

Ein nachweisbarer PDF-Farbraumeintrag hat bei den Regeln 2 bis 4 Vorrang.
Die Gültigkeit des Farbraums selbst gehört zur gesonderten Farbprüfung.
Eine unklare Auswahl der `colr`-Box lässt Methode und Aufzählungswert offen.
Ein Widerspruch zwischen Bildkopf und SIZ allein belegt noch keine
verschiedenen Bittiefen der Farbkanäle. Der
[Vergleich mit veraPDF](../README.md#jpeg-2000-mit-verapdf-im-profil-3b-vergleichen)
prüft auch diese Grenzen.

##### Kalibrierung bei der Farbwahl

Nach [ISO 19005-3:2012](https://www.iso.org/standard/57229.html), 6.2.4.1
und 6.2.4.3, zählt bereits eine ausdrücklich gesetzte Gerätefarbe. Das
klärt die ISO-Arbeitsgruppe in [TechNote 0010, A010, A011 und A015, S. 14–15](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=15).
Für `6.2.4.3-2` (RGB), `-3` (CMYK) und `-4` (Grau) prüft der
[Worker](https://github.com/Streetblock/pdf.js/commit/76210915487cebb4c382f5c351f4e22ae79a278e)
den Standardfarbraum im Geltungsbereich der Auswahl und das Ausgabeprofil.
Beispielsweise bleibt `q 1 0 0 rg Q` ohne RGB-Kalibrierung ein Verstoß.
Das gilt auch bei einem leeren Pfad oder einer sofort überschriebenen Farbe.
`colorCounts.deviceUses` zählt weiterhin die untersuchten Malvorgänge.

Die Operatoren `g/G`, `rg/RG`, `k/K` und `cs/CS` wählen den Farbraum.
Auch `sc/SC` und `scn/SCN` können im anfänglichen DeviceGray ausdrücklich
einen Grauwert setzen. Eine leere Seite, eine bloße Ressourcendefinition und
reine Deckkraftwerte lösen für sich keine Gerätefarbprüfung aus.
Ist ein gewählter Farbraum unlesbar, bleibt seine Kalibrierung offen.
Ein unabhängig nachweisbarer Verstoß bleibt im Bericht erhalten.

Abschnitte 6.2.4.4 und 6.2.4.5 erstrecken die Prüfung auf Ersatzfarbräume von
Separation und DeviceN, die Separationen unter `/Colorants` sowie die Basis
von Indexed und Pattern. Das betrifft auch den deklarierten Ersatzfarbraum
bei `/None`. Bei NChannel folgt die Prüfung außerdem `/Process/ColorSpace`
gemäß [ISO 32000-1, Tabellen 71 und 72](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=170).
Von den [34 ursprünglichen Gegenproben](../README.md#34-mögliche-pdfa-fehlbestätigungen-mit-verapdf-abgleichen)
wechseln 25 wegen der Gerätefarbe zu `invalid`. Vier weitere
[Sonderfarbentests](../tests/pdfa-color-rules.test.mjs) belegen einen
unkalibrierten Ersatzfarbraum trotz offener Fragen zu Farbnamen oder
Farbtonfunktion. Insgesamt wechseln 29 der 719 verglichenen Browser- und
Node-Berichte von `partial` zu `invalid`.

##### Sonderfarben und Überdruck

Die [Farbprüfung](../README.md#sonderfarben-und-überdruck-mit-verapdf-im-profil-3b-vergleichen)
folgt ausgewählten Farbräumen auf Seiten, in aufgerufenen Forms und
Darstellungsströmen sowie in Bildern und verschachtelten Farbräumen.
Die Auswahl mit `cs` oder `CS` genügt für den Fund. Ungenutzte Einträge
eines Ressourcenverzeichnisses lösen allein keine Prüfung aus.

| Regel | Inhaltliche Prüfung |
| --- | --- |
| [`6.1.13-9`](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6113-9) | Das Namensarray von DeviceN oder NChannel hat höchstens 32 Komponenten. Auch wiederholte `/None`-Platzhalter zählen. |
| [`6.2.4.2-2`](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6242-2) | Beim Malen mit ICCBased-CMYK darf der Überdruck für die betreffende Kontur oder Füllung bei `/OPM 1` nicht eingeschaltet sein. Das gilt auch bei wirksamer `/DefaultCMYK`-Ersetzung. |
| [`6.2.4.4-1`](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6244-1) | Jede Sonderfarbe benötigt einen gleichnamigen Separation-Eintrag in `/Colorants`. Die CMYK-Prozessfarben, weitere belegte Prozesskomponenten und `/None` sind ausgenommen. |
| [`6.2.4.4-2`](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6244-2) | Bei gleichnamigen Separationen müssen Ersatzfarbraum und Farbtonfunktion dokumentweit übereinstimmen, einschließlich der Einträge in `/Colorants`. Maßgeblich sind die PDF-Objekte, auch wenn verschiedene Funktionen rechnerisch dasselbe Ergebnis liefern. |

[ISO 32000-1, Tabelle 58](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=137)
legt die Übernahme von `/OP` für die Füllung fest, wenn derselbe Grafikzustand
kein eigenes `/op` angibt. Entscheidend ist der Zustand beim Malen nach
`gs`, `q` und `Q`. Jeder Formaufruf erbt den dann aktuellen Zustand.
Nach [Abschnitt 8.6.7](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=179)
betrifft OPM 1 die aktuelle Farbe. Reguläre Bilddaten und berechnete
Verlaufsfarben fallen damit heraus. Eine direkt gemalte
[Bildmaske](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=221)
verwendet dagegen die aktuelle Füllfarbe.

Für Sonderfarben gelten die [Tabellen 71 und 72](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=170).
Der Vergleich löst indirekte Objekte rekursiv auf, berücksichtigt die
Reihenfolge in Arrays und ignoriert die Schlüsselreihenfolge in Dictionaries.
Bei Streams vergleicht er die dekodierten Bytes und die inhaltlichen
Dictionary-Einträge. Unterstützt sind ungefilterte und einfach
Flate-komprimierte Daten ohne wirksamen Prädiktor. Andere Filter, Zyklen
und überschrittene Leselimits lassen den Vergleich offen. Ein belegter
Unterschied in einem der beiden Bestandteile genügt für einen Verstoß.

##### CID-Obergrenze und Signaturstruktur

Die [Regel 6.1.13-10](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6113-10)
begrenzt die Ziel-CID auf 65535. Der Worker untersucht eingebettete
`/Encoding`-CMaps von Type-0-Schriften, sobald ein Textausgabeoperator die
Schrift verwendet. Dazu zählen leere Zeichenfolgen und unsichtbarer Text.
Ein bloßer Ressourcenverweis, `/Identity-H`, `/ToUnicode`, die
`/CIDToGIDMap` oder ein hoher Eingabecode lösen die Prüfung allein nicht aus.

In jeder solchen CMap zählen auch unbenutzte, später überschriebene und über
`/UseCMap` geerbte Definitionen. Der Worker prüft die direkten Ziele von
`cidchar` und `notdefchar`. Bei `cidrange` wächst die CID ab dem Startwert.
Bei `notdefrange` bleibt sie für den ganzen Bereich konstant
([Adobe TN 5014, S. 73–76](https://adobe-type-tools.github.io/font-tech-notes/pdfs/5014.CIDFont_Spec.pdf#page=73)).
Eine nachgewiesene Überschreitung genügt für `fail`, auch bei weiteren
unlesbaren Schriften. Eine fehlerhafte CMap liefert keinen Nachweis für
die Glyphenzuordnung. Bei nicht auflösbaren Basen, unbekannten Filtern,
dynamischen Zuordnungen oder erschöpftem Lesebudget bleibt die Regel ohne
nachgewiesenen Verstoß offen.

Für Bereiche, die mehrere führende Bytes überspannen, ist die Zählweise
[Gegenstand einer offenen Auslegungsfrage](https://github.com/pdf-association/pdf-issues/issues/838).
Der Worker berechnet die Grenzen ohne Aufzählung aller Eingabecodes. So
endet `<0110> <0220> 65500` bei byteweiser Zählung mit CID 65533 und bei
linearer Zählung mit CID 65772. In diesem Fall ergibt die
[Grenzprüfung](../README.md#cid-obergrenze-mit-verapdf-im-profil-3u-vergleichen)
`unknown`. Liefern beide Lesarten dasselbe Urteil, kann die Prüfung entscheiden.

Die [drei Signaturregeln](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-643-1)
gelten für Signaturfelder mit einem Signaturdictionary. Der Worker berücksichtigt
geerbte Feldtypen und Werte. Ein leeres Feld löst keine Prüfung aus. Jede Regel
hat ein eigenes Urteil über alle gefundenen Signaturen. Ein belegter Fehler bleibt
auch bei einem unlesbaren weiteren Feld erhalten. Eine unvollständige Suche
verhindert ein positives Urteil.

| Regel | Was der Viewer prüft |
| --- | --- |
| `6.4.3-1` | Die ganzzahligen Paare aus Start und Länge in `/ByteRange` decken die signierte Revision ab Byte null lückenlos und in Reihenfolge ab. Ausgenommen ist genau der eigene `/Contents`-String einschließlich seiner Begrenzer. Bei einer früheren Revision muss die Endmarke zu einem Abschnitt der aktiven Querverweiskette gehören. |
| `6.4.3-2` | Das DER-kodierte SignedData enthält für jeden Unterzeichner ein passendes X.509-Zertifikat. Maßgeblich sind [Aussteller und Seriennummer](https://www.rfc-editor.org/rfc/rfc2315#section-9.2) oder die [CMS-Schlüsselkennung](https://www.rfc-editor.org/rfc/rfc5652#section-5.3). Ein externes `/Cert` genügt nicht. |
| `6.4.3-3` | Im äußeren SignedData steht genau ein SignerInfo-Eintrag. Zusätzliche Zertifikate, verschachtelte Zeitstempel und Gegensignaturen erhöhen die Zahl nicht. |

Die [Bibliothek](https://github.com/Streetblock/pdfa-validator/tree/9aa743d9572a13d0189efc1cfa32fc3fca999481#pdf-signature-contents-api-v1)
akzeptiert nach dem DER-Objekt nur Nullbytes. Bei fehlendem oder strukturell
defektem SignedData scheitern beide Inhaltsprüfungen. Ein fehlendes Zertifikat
allein lässt den Befund zur Zahl der Unterzeichner unberührt. Unklare
Namensgleichheit, indirekte oder reparierte Zeichenketten und überschrittene
Leselimits können einzelne Befunde offenlassen. Der Worker begrenzt die
Untersuchung auf 128 Bereichspaare, 256 KiB pro Signaturobjekt und 4 MiB pro
früherem Querverweisabschnitt bei 16 MiB gemeinsamem Lesebudget.

Der separate PDF-Befund `PDF-SIGNATURE-HEX` prüft die Schreibweise nach
[ISO 32000-1, Tabelle 252](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=476).
Bei vorhandenem `/ByteRange` muss `/Contents` ein Hexadezimalstring sein.
Ein Literalstring kann dieselben Bytes darstellen und alle drei obigen
Prüfungen bestehen. Der Viewer meldet dann den Formfehler und setzt die
Gesamtbewertung auf `invalid`.

Der [Signaturvergleich](../README.md#signaturregeln-mit-verapdf-im-profil-3u-vergleichen)
betrifft die Struktur. Der Viewer prüft weder den kryptografischen Signaturwert
noch Zertifikatsvertrauen, Sperrstatus oder Signaturzeitpunkt. Auch eine
formal korrekte frühere Signatur belegt keine Freigabe späterer Änderungen.

##### Vergleich der 13 Regeln mit den FeRD-Mustern

In den XML-Berichten von veraPDF 1.30.2 (`--format xml --success`)
haben diese 13 Regeln bei allen 183 Originalen
jeweils null Einzelprüfungen.
Für den Breitenvergleich zählt veraPDF dagegen 21.403 Einzelprüfungen.
Die FeRD-Tests verlangen bei allen 183 Originalen jeweils 13 sichere
Ausschlüsse. Die [synthetischen Gegenproben](../tests/pdfa-applicability.test.mjs)
prüfen für jede Regel auch Funde und unvollständige Suchpfade.
Der [Referenzvergleich](../tools/compare-pdfa-applicability.mjs) hält auch
Unterschiede fest. Der Viewer erkennt JPXDecode auch bei einem unzulässigen
Inline-Bild und einem Vorschaubild unter `/Thumb`. veraPDF zählt in beiden
Fällen keine JPEG-2000-Prüfungen. Widersprechen sich `/N 4` und ein RGB-Profil,
zählt veraPDF eine CMYK-Prüfung, während der Viewer die Zuordnung offenlässt.
Auch die [Farbwahl in Type-3-Zeichenprogrammen](https://github.com/Streetblock/pdf.js/commit/f98a2e977f252400a4ceb24424ec236f08c80eca)
bleibt vorerst offen. Ein solches Programm kann selbst in den Textmodi 3 und 7
eine Sonderfarbe wählen. Für die drei Gegenproben mit `Tr` 0, 3 und 7 zählt
veraPDF jeweils drei Einzelprüfungen für `6.2.4.4-2`.
Die separate Textprüfung für BR-HYBRID-21 bleibt von der JPEG-2000-Prüfung
unabhängig.

##### Gesamtvergleich und offene Prüfungen

Im Vergleich vom 25. Dezember 2026 mit veraPDF 1.30.2 zählen pro Prüfprofil
identische SHA-256-Werte nur einmal. Die 1.557 Kombinationen aus Profil und
Datei entsprechen dem [Ausgangsstand](https://github.com/Streetblock/zugferd-pdf-viewer/commit/a0298353ff952279472fe7b19c1e01b462c2ca61).

| veraPDF | Viewer `invalid` | Viewer `partial` |
| --- | ---: | ---: |
| abgelehnt | 661 | 40 |
| bestanden | 157 | 699 |

Die anfangs 73 von veraPDF abgelehnten und lokal nur teilweise geprüften
PDFs reduzieren sich durch vier Befunde bei `6.8-4` und 29 Farbentscheidungen
auf 40. In 31 davon ist mindestens eine ISO-Regel offen. Die übrigen neun
sind die [separat untersuchten Gegenproben](../README.md#34-mögliche-pdfa-fehlbestätigungen-mit-verapdf-abgleichen).
Alle 183 FeRD-Originale bestehen bei veraPDF und bleiben lokal `partial`.
Die Tabelle beschreibt diesen Testbestand einschließlich gezielt fehlerhafter
Dateien. Aus ihr lässt sich keine Fehlerquote für eingehende Rechnungen ableiten.

Für die [157 zusätzlichen Ablehnungen](../README.md#157-zusätzliche-ablehnungen-mit-verapdf-abgleichen)
ist in diesem Testbestand kein fälschlich abgelehntes Dokument belegt.
Bei einer CMap war die Begründung falsch. Die Trennung von Wertebereich
und Gleichheit korrigiert den Einzelbefund. Die Gesamturteile bleiben gleich.
Der Viewer und `BR-HYBRID-02` unterscheiden nun Verstöße gegen ISO 32000-1
von Verstößen gegen die Profilregeln aus ISO 19005-3. Ein gesicherter
Verstoß gegen das Grundformat verhindert ebenfalls die PDF/A-Bestätigung.
Eine fehlende Entscheidungsgrundlage ergibt dagegen `unknown`.

Bei den Metadaten bleiben unter anderem uneindeutige RDF-Blöcke offen.
Weitere offene Unicode-Fälle betreffen nicht belegbare native Kodierungen,
nicht mitgelieferte CMaps und `bfrange`-Quellbereiche über eine Bytegrenze.

##### Strengere Befunde bei Ressourcen, Bildmasken und Farben

Für diese sieben Dateien beseitigt jeweils eine [gleich lange Korrektur](../tests/pdfa-strict.test.mjs)
die einzige Ablehnung. Die Objektpositionen und Streamlängen bleiben erhalten.
Das reparierte Dokument erhält jeweils `partial`.

| Dateien | Befund | Gegenprobe |
| ---: | --- | --- |
| 2 | [6.2.2-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-622-2) | `/Bad 12 Tf` verweist auf eine fehlende Schrift. Der Aufruf von `/F1` davor oder danach heilt das nicht. Die Umstellung auch dieses Aufrufs auf `/F1` genügt. |
| 2 | [6.2.8-5](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-628-5) | Eine Bildmaske mit expliziter Bittiefe braucht ein Bit. Die Korrektur von 8 auf 1 wirkt sowohl im XObject als auch im Inline-Bild. |
| 2 | [6.2.4.2-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6242-2) | Beim erneuten Aufruf einer Form und beim Füllen einer Schablone ist ICCBased-CMYK mit aktivem Überdrucken und `/OPM 1` wirksam. Allein `/OPM 0` behebt den Fehler. |
| 1 | [ISO 32000-1, Tabelle 66](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=157) | Das eingebettete RGB-Profil hat drei Komponenten. `/N 4` widerspricht dem Profil. `/N 3` besteht die Strukturprüfung. |

##### Vorgehen für die weitere Abnahme

- Mit PDF/A-3u beginnen. Die anwendbaren PDF/A-Regeln gegen die vorhandenen
  Prüfungen in `src/pdfa-validation.mjs` und im PDF.js-Worker abgleichen.
  Pro Regel den Umsetzungsstand und zugehörige Positiv- und Negativfälle
  dokumentieren. Weitere Stufen jeweils anhand ihrer eigenen Regeln abnehmen.
- In einem optionalen Entwicklertest dieselben Test-PDFs im Browser und mit
  einer festgelegten veraPDF-CLI-Version prüfen. Für die Vergleichsbefunde
  PDF/A-Stufe, Prüfsummen, Regelkennungen und Fundstellen festhalten.
  Abweichungen anhand der einschlägigen ISO-Regeln untersuchen.
- Fehlende Browserprüfungen priorisieren und anhand gezielter Fälle
  ergänzen. Für jede hochgeladene Datei muss der Viewer den Befund selbst
  ermitteln. Bei nicht unterstützten PDF-Konstruktionen oder überschrittenen
  Inspektionsgrenzen bleibt der betroffene Prüfschritt offen.

**Abnahme.** Der Browser kann eine PDF/A-Stufe für das Original-PDF
bestätigen, sobald die Abdeckung aller anwendbaren Regeln belegt ist und
alle erforderlichen Prüfungen für die Datei abgeschlossen sind. Der
Vergleichskorpus dient als Regressionstest. Der Prüfpfad läuft vollständig
im Browser.
[veraPDF-Berichtsformat](https://docs.verapdf.org/cli/validation/) ·
[veraPDF-Testkorpus](https://github.com/veraPDF/veraPDF-corpus)

#### Zuordnung eingebetteter Dateien

Der [PDF.js-Worker](https://github.com/Streetblock/pdf.js/commit/38532f0e5ff38eea756600541dc52846e8a32ad4)
prüft für `6.8-4` die aktiven Dateispezifikationen mit `/EF`, auch außerhalb
des Namensbaums. Nach [Klarstellung A027, S. 28](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=28)
muss jede davon mindestens einmal zulässig zugeordnet sein. Zwei
Dateispezifikationen für denselben Datenstrom brauchen jeweils einen
Nachweis. Eine Spezifikation darf mehreren Objekten zugeordnet sein.
[ISO 32000-1, Tabelle 44](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=111)
verlangt bei `/EF` eine indirekte Referenz.

Bei markiertem Seiten- oder Form-Inhalt löst der Worker etwa
`/AF /Invoice BDC … EMC` über `/Resources/Properties/Invoice` im jeweiligen
Geltungsbereich auf. Der Bericht nennt den gefundenen Pfad. Ein ungenutzter
Ressourceneintrag, Zeichen in Bilddaten, Kommentaren oder Text und ein
mitten im Namen oder Operator getrennter Verweis reichen nicht aus
([Tabelle 30](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=86)).
Eine solche Inhaltszuordnung ersetzt für `BR-HYBRID-12` niemals das
`/AF` im Dokumentkatalog.

Ein leeres Formular mit leerem `/Fields`-Array ohne XFA lässt die Suche
abschließen. Unlesbare Referenzen, unvollständige Inhalte und Leselimits
können die Prüfung offenlassen. Bei noch ungeklärten Pfaden in Formularen,
Mustern oder Type-3-Zeichen bleibt eine fehlende Zuordnung ebenfalls offen.

##### Miniaturbilder und Soft Masks

Der [Worker](https://github.com/Streetblock/pdf.js/commit/46f5be5f94fc2d47dede6a5d5c807eec012a8b5c)
erkennt drei weitere Pfade für `6.8-4`. Grundlage unserer Auslegung sind
[A027 zu ISO 19005-3, Anhang E](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=28),
die [veröffentlichte Regelbeschreibung](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-68-4)
und die folgenden Abschnitte von ISO 32000-1. Der vollständige Anhang E
war in der [öffentlichen ISO-Vorschau](https://www.iso.org/standard/57229.html)
nicht zugänglich.

| Zuordnung | Begründung | Gegenprobe mit veraPDF 1.30.2 |
| --- | --- | --- |
| `/Thumb` → `/AF` | [12.3.4](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=378) definiert die Seitenminiatur als Image-XObject. `/Subtype` darf fehlen. Die dort ignorierten Einträge aus Tabelle 89 umfassen das zusätzliche PDF/A-3-Feld `/AF` nicht. | Ein weiterer Name für dasselbe Bild unter `/Resources/XObject` genügt, damit auch veraPDF die Zuordnung erkennt. |
| `/ExtGState` → `/SMask/G` → `/AF` | [11.6.5.2, Tabelle 144](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=355) verweist über `/G` auf eine Transparenzgruppe. Diese ist nach [11.6.6](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=357) ein Form-XObject. | Auch hier genügt ein zusätzlicher Ressourcenname. Ein `/AF` unmittelbar am Maskendictionary genügt dagegen keinem der Prüfer. |
| Markierter Inhalt in der verwendeten Maskengruppe | Nach [8.10.1](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=225) ist eine Form ein Inhaltsstrom. [14.6.1](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=560) beschreibt die Markierung mit `BDC … EMC`. [14.7.4.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=570) nennt solche Sequenzen innerhalb von Forms ausdrücklich. | veraPDF erkennt die Markierung erst, wenn die Seite die identische Form zusätzlich mit `Do` aufruft. |

Die [Seitensuche in veraPDF 1.30.2](https://github.com/veraPDF/veraPDF-validation/blob/94caa46c1a594512247fbd46c808edae39469542/validation-model/src/main/java/org/verapdf/gf/model/tools/FileSpecificationKeysHelper.java#L82-L111)
folgt keinem `/Thumb`. Die [Suche im Grafikzustand](https://github.com/veraPDF/veraPDF-validation/blob/94caa46c1a594512247fbd46c808edae39469542/validation-model/src/main/java/org/verapdf/gf/model/tools/FileSpecificationKeysHelper.java#L151-L155)
verfolgt nur die Schrift. Der Worker übernimmt die mit `gs` ausgewählte
und als Transparenzgruppe geprüfte Maskenquelle. Für markierten Inhalt
braucht er zusätzlich den Nachweis, dass die Form verwendet wurde.
Ungeklärte Pfade bleiben offen. Mehrere Zugriffe auf dasselbe XObject
zählen dieselbe Zuordnung nur einmal.

Der [Referenzlauf](../README.md#eingebettete-dateien-mit-verapdf-abgleichen)
prüft beide Sollwerte getrennt. Bei den zwölf Originalen stimmen sie überein.
Unter den 42 synthetischen Vergleichsdateien sind neun Varianten mit
`pass` im Viewer und `fail` in veraPDF für diese Regel. Die ursprünglichen
Maskenproben bleiben wegen `6.2.4.3-4` und `6.2.10-2` insgesamt fehlerhaft.
Die [kalibrierten Vergleichspaare](../tests/pdfa-associated-files-cases.mjs)
zeichnen ein Rechteck in der Maske. Hier beanstandet veraPDF allein
`6.8-4` und nach dem zusätzlichen Aufruf keine Regel mehr.
Die ZUGFeRD-Prüfung verlangt weiterhin die Rechnungszuordnung im Katalog.

#### StandardEncoding bei TrueType

Bei zwölf der 246 synthetischen Testdateien bricht veraPDF 1.30.2 beim
Lesen von `/Encoding /StandardEncoding` in `createCIDToNameTable` ab. Beide
Prüfer lehnen alle zwölf Dateien ab. Die **elf Meldungen über fehlende
Einbettung** widersprechen den eingebetteten Schriftprogrammen. Die
**zwölf Meldungen über `.notdef`** lassen sich aus den PDF-Objekten
und dem tatsächlich verwendeten Zeichencode `0x41` nicht belegen.

| PDF/A-3u-Prüfung | Befund für diese zwölf Proben |
| --- | --- |
| [Kodierung 6.2.11.6-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-2) | Alle zwölf verwenden den unzulässigen Namen. Für nichtsymbolisches TrueType verlangt PDF/A hier WinAnsi oder MacRoman. Das gilt auch bei unsichtbarem Text. |
| [Unicode 6.2.11.7.2-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-1) | Acht Dateien unter `inputs/` bieten für den verwendeten Code keinen zulässigen Weg zu Unicode. Bei vier Dateien unter `more/` liefert `ToUnicode` den Wert U+0041. Die Kodierung bleibt fehlerhaft. |
| [Einbettung 6.2.11.4.1-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621141-1) | Alle zwölf enthalten ein lesbares `FontFile2` mit drei Glyphen. Elfmal ist die Einbettung belegt. Bei `more/mode3-std.pdf` wird die Schrift ausschließlich im Textmodus 3 benutzt und ist von dieser Pflicht ausgenommen. |
| [Glyphenabdeckung 6.2.11.4.1-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621141-2) | Für die elf gerenderten Texte fehlt die normgerechte Auswahl der Glyphe. Der Viewer meldet den Kodierungsfehler und lässt offen, ob die ausgewählte Glyphe im Programm vorhanden ist. veraPDF akzeptiert hier auch einen unbestimmten Wert für `isGlyphPresent`. Im Textmodus 3 entfällt diese Prüfung. |
| [Ersatzglyphe 6.2.11.8-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62118-1) | Auch in Modus 3 ist ein Verweis auf `.notdef` verboten. Der Abbruch beim Lesen der Kodierung belegt weder einen solchen Namen noch die Auswahl des Glyphenindex 0. Der Status bleibt zwölfmal `unknown`. |

[ISO 32000-1, Tabelle D.1](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=659)
schließt `StandardEncoding` als benannte vordefinierte PDF-Kodierung aus.
[Abschnitt 9.6.6.4](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=273)
nutzt die Tabelle zum Auffüllen freier Einträge in einem Kodierungswörterbuch.
Dieses Auffüllen greift bei einem direkt angegebenen Namen nicht. Auch eine
passende Glyphe namens `A` in der Schrift beweist für sich allein keine
Zuordnung des PDF-Codes zu dieser Glyphe. Für die Textentnahme hat
[`ToUnicode` Vorrang](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=300).
Für nichtsymbolische TrueType-Schriften ist `ToUnicode` nicht generell vorgeschrieben.
Entscheidend ist hier, dass bei den acht Proben auch die alternative
Zuordnung fehlt.

**Ursache in veraPDF 1.30.2.** Der [TrueType-Parser](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/java/org/verapdf/pd/font/truetype/TrueTypeFontProgram.java#L263-L279)
legt die Zuordnungstabelle an und bricht beim unbekannten Namen ab.
Das [Schriftmodell](https://github.com/veraPDF/veraPDF-validation/blob/v1.30.2/validation-model/src/main/java/org/verapdf/gf/model/impl/pd/font/GFPDTrueTypeFont.java#L49-L67)
merkt sich den fehlgeschlagenen Lesevorgang. Für
[`containsFontFile`](https://github.com/veraPDF/veraPDF-validation/blob/v1.30.2/validation-model/src/main/java/org/verapdf/gf/model/impl/pd/font/GFPDFont.java#L170-L173)
verlangt veraPDF zugleich ein vorhandenes und ein erfolgreich gelesenes
Programm. Deshalb kann diese Prüfung trotz vorhandener Schrift fehlschlagen.
Die [Glyphenprüfung](https://github.com/veraPDF/veraPDF-validation/blob/v1.30.2/validation-model/src/main/java/org/verapdf/gf/model/impl/operator/textshow/GFGlyph.java#L90-L105)
setzt bei fehlendem Namen und erfolgloser Codesuche den Ersatznamen
`.notdef` selbst. Die [Prüfung der Glyphenabdeckung](https://github.com/veraPDF/veraPDF-validation/blob/v1.30.2/validation-model/src/main/java/org/verapdf/gf/model/impl/operator/textshow/GFGlyph.java#L182-L199)
lässt das Ergebnis nach dem Abbruch unbestimmt.

**Gegenproben.** Der [Regressionstest](../tests/pdfa-reference-comparison.test.mjs)
vergleicht jedes der zwölf `-std.pdf` mit dem zugehörigen `-win.pdf`.
Bis auf den Kodierungsnamen sind sämtliche PDF-Objekte bytegleich.
Die letzte Querverweistabelle verschiebt sich um ein Byte. Mit WinAnsi
entfallen der Lesefehler und alle 23 strittigen Meldungen. Bei
`inputs/badGid-win.pdf` erkennen beide Prüfer einen eigenständigen Fehler.
Der Glyphenindex 3 liegt außerhalb des gültigen Bereichs 0 bis 2.

Zwei weitere Proben mit dem Suffix `-std.pdf` gehören nicht zu den zwölf.
Bei `more/noProgram-std.pdf` fehlt die Schrift tatsächlich. Bei
`more/badFlags-std.pdf` ist das Symbolic-Bit gesetzt. Der Viewer prüft
diese Datei als symbolische Schrift. Die Flagwerte 36 in dieser Gegenprobe
und 0 in `more/nonsymFlag0-std.pdf` verletzen jeweils die Vorgabe, dass
genau eines der beiden Schriftkennzeichen gesetzt sein muss. Der Viewer
meldet für beide den zusätzlichen Befund `PDF-FONT-FLAGS`.
[ISO 32000-1, Tabellen 122 und 123](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=291)
beschreiben `FontFile2` und die Schriftkennzeichen.

Die [Anleitung zum erweiterten Vergleich](../README.md#erweiterter-truetype-vergleich)
erklärt den Testlauf. Das [Manifest](../tests/fixtures/pdfa-truetype-reference.json)
hält die Dateihashes, Befunde und erwarteten Lesefehler fest.
`more/nonsymFlag0-std.pdf` und `ttf-zero-flags-std.pdf` im Hauptvergleich
sind bytegleich und zählen hier nur einmal.

#### Schriftkennzeichen im FontDescriptor

[ISO 19005-3:2012, Abschnitt 5.1](https://cdn.standards.iteh.ai/samples/57229/c82288be2ba4477380a07c31c3818eef/ISO-19005-3-2012.pdf#page=10)
übernimmt die Anforderungen von ISO 32000-1, soweit PDF/A-3 sie nicht ändert.
Für die Stufen 3a, 3b und 3u gilt deshalb
[ISO 32000-1:2008, Abschnitt 9.8.2, Tabelle 123](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=291).
Das Bitpaar ist auch bei unsichtbarem Text und in
[unbenutzten Ressourcen](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=15)
zu prüfen. Der eigenständige Befund `PDF-FONT-FLAGS` bezieht sich auf den
Deskriptor einer einfachen Schrift oder einer CID-Schrift.

| `/Flags` nach Maskierung mit 36 | Symbolic (Bit 3) | Nonsymbolic (Bit 6) | Befund |
| ---: | --- | --- | --- |
| 0 | aus | aus | Fehler |
| 4 | an | aus | bestanden |
| 32 | aus | an | bestanden |
| 36 | an | an | Fehler |

Der Worker verwendet die vorhandene Suche nach Schriftdeskriptoren in den
aktiven PDF-Objekten. Die Bibliothek prüft das Bitpaar und die reservierten
Bits getrennt. Bei fehlenden oder unlesbaren Werten und bei unvollständiger
Suche bleiben unbelegte Befunde offen. Ein festgestellter Fehler bleibt
erhalten. Jede der beiden Regeln nennt die Fundstelle ihres eigenen Befunds.
Den tatsächlichen Zeichenvorrat prüft eine [eigene Regel](#zeichenvorrat-der-eingebetteten-schrift).

**Reservierte Bits.** Abschnitt 9.8.2 verlangt für den PDF-Erzeuger, dass
alle in Tabelle 123 undefinierten Bits null sind. Die Positionen beginnen
bei 1 für das niederwertigste Bit. Definiert sind 1–4, 6, 7 und 17–19.
`PDF-FONT-FLAGS-RESERVED` beanstandet die Positionen 5, 8–16 und 20–32
und nennt die im beanstandeten Wert gesetzten reservierten Bits. Der
Worker prüft die aufgelöste vorzeichenlose 32-Bit-Zahl. Ein negativer
oder zu großer Wert wird für diese Prüfung nicht auf 32 Bit gekürzt.

| `/Flags` | Befund |
| ---: | --- |
| 262178 | Das Beispiel aus Abschnitt 9.8.2 setzt Serif, Nonsymbolic und ForceBold. Beide Prüfungen bestehen. |
| 48 | Nonsymbolic ist gesetzt. Zusätzlich ist das reservierte Bit 5 gesetzt. |
| 16 | Das reservierte Bit 5 ist gesetzt. Beide Symbolkennzeichen fehlen. Beide Prüfungen scheitern. |
| 2147483680 | Bit 32 ist reserviert. Der Wert überschreitet außerdem die [PDF/A-Ganzzahlgrenze von 2.147.483.647](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6113-1). |

Die [27 Gegenproben](../README.md#gegenproben-zu-reservierten-schriftkennzeichen)
verändern nur den Wert in `/Flags` und die dadurch verschobenen
Dateioffsets. veraPDF 1.30.2 erkennt in dieser Reihe ausschließlich den
Verstoß gegen die Ganzzahlgrenze `6.1.13-1`. Für die beiden lokalen Regeln
erwartet der Abgleich jeweils einen fehlenden Eintrag im veraPDF-Bericht.

Für die weitere TrueType-Auswertung behält der Viewer den bisherigen
Lesepfad bei. Mit gesetztem Symbolic-Bit ignoriert er die PDF-Kodierung
bei der Glyphenauswahl gemäß
[Abschnitt 9.6.6.4](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=275).
Bei `/Flags 0` verwendet er wie [veraPDF 1.30.2](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/java/org/verapdf/pd/font/PDFontDescriptor.java#L167-L197)
den nichtsymbolischen Pfad. Das ist bei widersprüchlichen Angaben eine
Auswertungsentscheidung. Allein aus dem Bitpaar folgen weder eine fehlende
Glyphe noch die Auswahl von `.notdef` oder ein Unicode-Fehler.

Bei 19 Proben mit `/Flags 36` beanstandet auch veraPDF jeweils andere
Schriftregeln. Von 19 Proben mit `/Flags 0` akzeptiert es acht, darunter
`more/nonsymFlag0-notdefUnused.pdf`. Der Viewer lehnte diese bereits wegen
des Namens in `/Differences` ab. Die sieben weiteren Ablehnungen betreffen
`win`, `mac`, `diffA`, `diffAbsent`, `diffEmpty`, `diffNoNum` und
`diffIllegalNum`. Das [Testmanifest](../tests/fixtures/pdfa-truetype-reference.json)
hält alle bisherigen Befunde fest. Der Abgleich erwartet für die lokale
Regel einen fehlenden veraPDF-Eintrag. 36 der 38 PDFs kommen bytegleich
auch im Hauptvergleich vor.

#### Zeichenvorrat der eingebetteten Schrift

[Abschnitt 9.6.6.1](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=271)
und [Abschnitt 9.8.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=292)
ordnen eine einfache Schrift anhand ihres gesamten Zeichenvorrats ein.
Für `Nonsymbolic` müssen alle Zeichen mit ihren Standardnamen zu den
229 Einträgen in [Anhang D.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=661)
gehören. Darunter sind `Euro`, `minus`, `fi` und `fl`. Ein Name außerhalb
dieser Menge, etwa `Omega`, verlangt `Symbolic`. Auch `uni0041` ist kein
Standardname aus D.2. Die Ersatzglyphe `.notdef` zählt nicht mit.

`PDF-FONT-REPERTOIRE` erfasst auch unbenutzte Ressourcen und Glyphen
außerhalb von `FirstChar` und `LastChar`. Bei einem eingebetteten Teilfont
zählt der enthaltene Bestand. Die verwendeten Textcodes, `/Encoding`,
`/CharSet` und `ToUnicode` allein belegen diesen Bestand nicht.

| Schriftprogramm | Nachweis |
| --- | --- |
| Type 1 | Namen aus dem vollständig gelesenen, entschlüsselten `CharStrings`-Wörterbuch |
| Type 1C und OpenType-CFF | Namensbasierter `charset` mit einem Eintrag für jede Glyphe |
| TrueType und OpenType mit TrueType-Konturen | Eindeutige [`post`-Namen](https://learn.microsoft.com/en-us/typography/opentype/spec/post) der Formate 1 oder 2, geprüft gegen die ursprünglichen Glyphenindizes und unterstützten [`cmap`-Tabellen](https://learn.microsoft.com/en-us/typography/opentype/spec/cmap) |
| Type 3 mit Deskriptor | Namen aus `CharProcs` mit auflösbaren Glyphenstreams |

Widersprüchliche Symbolkennzeichen, unvollständige Namen, ein Widerspruch
zwischen bekanntem Namen und Unicode-Tabelle oder eine erreichte Lesegrenze
lassen den Befund offen. Ein Microsoft-Symbolpräfix wie `F0` sagt für sich
nichts über die Glyphennamen aus. Bei fehlendem Schriftprogramm greift
die eigenständige Einbettungsprüfung.

Im Hauptvergleich haben elf als `Symbolic` markierte TrueType-Programme
nur `.notdef`, `A` und `space`. Drei als `Nonsymbolic` markierte Type-1-
oder CFF-Programme enthalten `PrivateGlyph`. Neun dieser 14 Dateien
lehnt nur der Viewer ab. Bei den übrigen fünf erkennen beide Prüfer
zusätzlich einen Unicode-Fehler. Die [34 separaten
Gegenproben](../README.md#gegenproben-zum-zeichenvorrat) testen beide
Richtungen und die Grenze zwischen gesichertem und offenem Befund.

#### CID-Schriften ohne Glyphennamen

Nach [ISO 32000-1, 9.8.2 und Tabelle 123](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=292)
genügt ein einziges eingebettetes Zeichen außerhalb des lateinischen
Zeichensatzes aus D.2 für `Symbolic`. Dasselbe Zeichen widerlegt
`Nonsymbolic`. Eine Teilmenge ausschließlich lateinischer CIDs kann
die zusätzlich geforderten Standardnamen nicht belegen.

1. Der Worker liest `Registry`, `Ordering` und `Supplement` aus dem
   CIDFont. `Identity-H` und `Identity-V` ordnen Textcodes direkt CIDs zu.
   Die Bedeutung einer CID ergibt sich erst aus der Zeichensammlung.
2. Der Validator berücksichtigt die von Adobe dokumentierten Bereiche für
   [Japan1-Kanji](https://github.com/adobe-type-tools/Adobe-Japan1#kanji-glyphs),
   [GB1-Hanzi](https://github.com/adobe-type-tools/Adobe-GB1#hanzi-glyphs),
   [CNS1-Hanzi](https://github.com/adobe-type-tools/Adobe-CNS1#hanzi-glyphs)
   und [Korea1-Hanja](https://ccjktype.fonts.adobe.com/2012/01/afdko-features-tips-tricks-part-2.html).
   Beispielsweise gehört CID 1125 schon zu Japan1-0, CID 8284 erst zu Japan1-1.
3. Für eingebettete CIDFontType2-Schriften verlangt
   [9.7.4.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=278)
   eine ausdrückliche `CIDToGIDMap`. Die Prüfung folgt dem Big-Endian-
   Eintrag oder `/Identity` bis zum ursprünglichen Glyphenindex. Ist ein
   [`CIDSet` (Tabelle 124)](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=293)
   vorhanden, muss die zugehörige Stelle gesetzt sein.
4. Eine eindeutige GID größer als null muss im eingebetteten TrueType-Programm
   auf eine lesbare einfache Kontur verweisen. Die Prüfung wertet dazu
   `maxp`, `head`, `loca` und `glyf` aus. Sie prüft auch unbenutzte CIDs.
   Die dekodierten Koordinaten einschließlich der Kontrollpunkte müssen
   die angegebenen Grenzen erreichen und einhalten. Bei einer Summe der
   orientierten Konturflächen von null bleibt der Nachweis offen, da sich
   Teilflächen aufheben können. Eine uneindeutige Glyphe verhindert die
   Prüfung weiterer Kandidaten nicht.
   Der Bericht nennt Sammlung, CID und GID. Die Zeichengestalt selbst wird
   dabei nicht visuell erkannt.

Geteilte Glyphenindizes, leere oder zusammengesetzte Konturen und
CIDFontType0 liefern derzeit keinen solchen Nachweis. Ohne weiteren
Beleg bleibt die Regel offen. `ToUnicode` dient der
[Textextraktion](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=301).
Die native TrueType-`cmap` ist gemäß [9.9](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=299)
für eingebettete CIDFonts ausgeschlossen. Die Repertoireprüfung verwendet
sie daher nicht und prüft ihr Vorhandensein auch nicht gesondert.

Alle 385 CIDFontType2-Schriften in den 118 FeRD-Originalen der beiden
Testarchive verwenden `Adobe-Identity-0` und das namenlose `post`-Format 3.
Damit bleibt die Kennzeichnung in allen 118 PDFs offen. Ein Beispiel für
die Mehrdeutigkeit liefert `BASIC_Einfach_fx.pdf` aus dem 2.6.0-Archiv.
Im eingebetteten Calibri-Bold verweist die native `cmap` für U+002D,
U+00AD und U+2010 auf dieselbe GID 882. `ToUnicode` liefert dafür
lediglich den Bindestrich U+002D.

#### .notdef bei TrueType

Alle acht `inputs/*-notdef.pdf` im [TrueType-Vergleich](../tests/fixtures/pdfa-truetype-reference.json)
zeigen den Code `0x41` mit `(A) Tj`. Das Kodierungswörterbuch überschreibt
den WinAnsi-Namen für diesen Code mit `/Differences [65 /.notdef]`.
Keine dieser Dateien enthält eine `ToUnicode`-CMap. Alle acht Schriften
enthalten drei Glyphen. Ihre `post`-Tabelle benennt die Glyphe 0 als
`.notdef`, und ihr Eintrag in `loca` verweist auf 24 Bytes in `glyf`.

| Prüfgegenstand | Bewertung der ursprünglichen acht Dateien |
| --- | --- |
| [Verwendung von `.notdef`, 6.2.11.8-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62118-1) | Acht berechtigte Fehler. Der Textoperator verwendet genau den überschriebenen Code. Ein unbenutzter Eintrag allein löst diese Regel nicht aus. Sie gilt auch für unsichtbaren Text. |
| [Unicode, 6.2.11.7.2-1 und -2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-1) | Alle acht Codes haben keine belegte Unicode-Zuordnung. Der Viewer meldet dies mit `-1`. Für den von veraPDF gemeldeten verbotenen Zielwert nach `-2` fehlt die Grundlage. Diese Prüfung betrifft Werte in einer `ToUnicode`-CMap. |
| [Glyphenabdeckung, 6.2.11.4.1-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621141-2) | Nur bei `badGid-notdef.pdf` beanstandet veraPDF die Abdeckung. Der Index für A ist defekt. Das belegt keine fehlende Glyphe für den ausdrücklich eingetragenen Namen. Der Viewer lässt die Abdeckung offen. |
| [Kodierung, 6.2.11.6-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-2) | Der Viewer beanstandet den Namen `.notdef` in allen acht Proben. Bei `macOnly-notdef.pdf` fehlt außerdem die vorgeschriebene Microsoft-Unicode-Tabelle (3,1). Daher meldet auch veraPDF hier einen Kodierungsfehler. |

**Unicode.** Nach [Adobe Glyph List, Abschnitt 3](https://github.com/adobe-type-tools/agl-specification#3-examples)
ergibt der Name `.notdef` eine leere Zeichenfolge. Sie enthält keinen
Codepunkt. veraPDF 1.30.2 verwendet beim [Auslesen des Textes](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/java/org/verapdf/pd/font/PDSimpleFont.java#L57-L76)
eine [eigene Zuordnung zu U+0000](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/resources/font/AdobeGlyphList.txt#L1).
Die Unterscheidung ist wichtig, weil eine nichtsymbolische TrueType-Schrift
auch ohne explizites `ToUnicode` auskommen kann. Hier fehlt zusätzlich
die alternative Zuordnung über den Glyphennamen nach
[ISO 32000-1, Abschnitt 9.10.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=300).

**Defekter Index.** Nach [ISO 32000-1, Abschnitt 9.6.6.4](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=274)
aktualisiert `Differences` die Basistabelle. StandardEncoding füllt
anschließend undefinierte Einträge. Der [TrueType-Parser von veraPDF](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/java/org/verapdf/pd/font/truetype/TrueTypeFontProgram.java#L305-L312)
ersetzt dabei auch das explizite `.notdef` durch den Standardnamen A.
Die [Prüfung der Glyphenabdeckung](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/java/org/verapdf/pd/font/truetype/TrueTypeFontProgram.java#L84-L100)
stößt dadurch auf Index 3 außerhalb des gültigen Bereichs 0 bis 2.
Wird A wirklich ausgewählt, erkennen beide Prüfer den Fehler in
`inputs/badGid-diffA.pdf`. Bei gleicher Schrift und explizitem `.notdef`
auf Code 32 verschwindet die zusätzliche Meldung von veraPDF.

**Unbenutzte Einträge in `Differences`.** Nach dem öffentlich wiedergegebenen
[Wortlaut von 6.2.11.6-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-2)
müssen bei nichtsymbolischen TrueType-Schriften alle Namen im Array in der
[Adobe Glyph List 2.0](https://github.com/adobe-type-tools/agl-aglfn/blob/master/glyphlist.txt)
stehen. In deren 4.281 Einträgen fehlt `.notdef`. Die
[Ausnahme für den führenden Punkt](https://github.com/adobe-type-tools/agl-specification#6-assigning-glyph-names-in-new-fonts)
betrifft nur die Schreibweise. Die [Namensprüfung von veraPDF](https://github.com/veraPDF/veraPDF-validation/blob/v1.30.2/validation-model/src/main/java/org/verapdf/gf/model/impl/pd/font/GFPDTrueTypeFont.java#L77-L105)
nutzt dagegen die um [`.notdef 0000` ergänzte Liste](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/resources/font/AdobeGlyphList.txt#L1).
Der Viewer prüft deshalb auch unbenutzte und später überschriebene Namen
gegen die Adobe-Liste.

Die drei Dateien `more/default-notdefUnused.pdf`, `more/mode3-notdefUnused.pdf`
und `more/nonsymFlag0-notdefUnused.pdf` definieren `/Differences [66 /.notdef]`.
Der Textoperator `(A) Tj` verwendet ausschließlich Code 65 mit Ziel U+0041.
Auch beim unsichtbaren Text in Modus 3 besteht die Verwendungsprüfung
`6.2.11.8-1`. Die Kodierung fällt bei allen dreien durch. veraPDF akzeptiert alle drei
Dateien. Der Abgleich bindet diese Abweichung an Dateiname, Hash, Profil,
Prüferversion und Einzelbefunde. Die dritte Datei ist im Hauptvergleich
zusätzlich als `ttf-zero-flags-notdefUnused.pdf` enthalten.

Bei dieser dritten Probe ist in `/Flags 0` keines der beiden Kennzeichen
gesetzt. Deshalb scheitert zusätzlich die [Prüfung des Schriftdeskriptors](#schriftkennzeichen-im-fontdescriptor).

**Gegenproben.** Die [18 Vergleichsfälle](../README.md#gegenproben-zu-notdef)
verwenden dieselben Schriftbytes. Bei U+0041 verschwindet der Unicode-Fehler
für alle acht Schriften. Bei ausdrücklich gesetztem U+0000 beanstanden beide
Prüfer den Zielwert. In beiden Gruppen bleibt der Verweis auf `.notdef`
verboten. Die Gegenprobe mit einem regulären A und U+0000 verletzt
ausschließlich die Wertregel. Die [Regressionstests](../tests/pdfa-reference-comparison.test.mjs)
prüfen die Schrift- und Textdaten getrennt von den Fehlerlisten.

#### TrueType ohne Schriftprogramm

Bei fünf Dateien unter `more/noProgram-*` sind **beide Fehler begründet**.
Die Schrift fehlt und der jeweilige Name in `/Differences` ist unzulässig.
Der [Referenzvergleich](../tests/fixtures/pdfa-truetype-reference.json)
zeigt die fehlende Einbettung bei beiden Prüfern. Der Viewer meldet
zusätzlich den Kodierungsfehler.

Die fünf Dateien verwenden eine nichtsymbolische TrueType-Schrift mit
`/Flags 32`, `/BaseEncoding /WinAnsiEncoding` und dem Textoperator
`(A) Tj`. Die Schriftbeschreibung enthält keinen Verweis auf ein
Schriftprogramm. Für den sichtbaren Text greift die
[Einbettungspflicht 6.2.11.4.1-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621141-1).
Ohne Programm entfällt die Prüfung der Glyphenabdeckung im eingebetteten
Programm (`6.2.11.4.1-2`). Eine Auswahl von `.notdef` ist nicht belegt.
Die explizite `ToUnicode`-CMap ordnet Code `0x41` den Wert U+0041 zu.
Damit bestehen beide Unicode-Prüfungen. Diese Zuordnung dient der
[Textentnahme nach ISO 32000-1, Abschnitt 9.10.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=300).

[Regel 6.2.11.6-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-2)
verlangt für alle Namen in `/Differences` einen Eintrag in der
[Adobe Glyph List 2.0](https://github.com/adobe-type-tools/agl-aglfn/blob/master/glyphlist.txt).
Nur die zusätzliche Anforderung an die Microsoft-Unicode-Tabelle
`cmap (3,1)` setzt ein eingebettetes Schriftprogramm voraus.
[veraPDF 1.30.2](https://github.com/veraPDF/veraPDF-validation/blob/v1.30.2/validation-model/src/main/java/org/verapdf/gf/model/impl/pd/font/GFPDTrueTypeFont.java#L77-L105)
beendet die Prüfung von `Differences` bei fehlendem Programm vor dem
Namensabgleich und liefert dafür einen positiven Befund.

| Probe | Name für Code 65 | Ergebnis des Listenabgleichs |
| --- | --- | --- |
| `diffApost` | `A.alt` | Der Namenszusatz entfällt bei der Unicode-Ableitung. Der vollständige Name fehlt in der Liste. |
| `diffIllegal` | `PrivateGlyph` | Kein Eintrag. |
| `diffPrivate` | `a1` | Steht in der separaten [Zapf-Dingbats-Tabelle](https://github.com/adobe-type-tools/agl-aglfn/blob/master/zapfdingbats.txt#L150), die hier nicht gilt. |
| `diffSequence` | `dalethatafpatahatafpatah` | Der Name enthält ein zusätzliches `atafpatah`. Der [gültige Name `dalethatafpatah`](https://github.com/adobe-type-tools/agl-aglfn/blob/master/glyphlist.txt#L1545) steht für U+05D3 und U+05B2. |
| `diffUniA` | `uni0041` | U+0041 ist aus der Schreibweise ableitbar. Der Name selbst fehlt in der Liste. |

Die [Adobe-Regeln zur Unicode-Ableitung](https://github.com/adobe-type-tools/agl-specification#2-the-mapping)
erklären die Sonderfälle. Für die Kodierungsprüfung zählt der exakte
Listeneintrag. Der Namensbestand des PDF.js-Forks stimmt in allen 4.281
Einträgen mit der Adobe Glyph List 2.0 überein.

**Kontrollen.** Die [Regressionstests](../tests/pdfa-reference-comparison.test.mjs)
vergleichen die Originale mit den eingebetteten Varianten unter
`more/default-*` und `more/mode3-*`. Mit eingebetteter Schrift erkennen
beide Prüfer alle fünf Namensfehler. Bei sichtbarem Text fehlt dort
zusätzlich die entsprechende Glyphe. Die Kontrolle `more/macOnly-diffA.pdf`
isoliert die fehlende `cmap (3,1)` bei einem gültigen Namen.

In einer [separaten Testreihe](../README.md#gegenproben-ohne-schriftprogramm)
bleiben die Schriften in beiden Textmodi ohne Einbettung. Bei den zwei
gültigen Namen `A` und `dalethatafpatah` entfällt in Modus 3 der einzige
Fehler. Bei den fünf ungültigen Namen bleibt die Kodierungsregel anwendbar.
Der Viewer lehnt diese unsichtbaren Varianten deshalb ab. veraPDF akzeptiert
sie. Der [automatisierte Vergleich](../README.md#gegenproben-ohne-schriftprogramm)
prüft diese fünf unterschiedlichen Entscheidungen getrennt von den 246 Fällen.
Die [14 Gegenproben](../tests/fixtures/pdfa-no-program.json) enthalten
keinen Nachweis, welche Glyphe ein Ersatzprogramm auswählen würde.
Die Prüfung auf eine Verwendung von `.notdef` bleibt daher in beiden
Textmodi offen.

#### Implizite TrueType-Namen

**Code 66 ergibt U+0042.** In `inputs/native-ttf-missing-code.pdf`
steht im Textstrom `<42> Tj`. Die nichtsymbolische TrueType-Schrift
(`/Flags 32`) hat ein Kodierungswörterbuch `/Encoding << /Differences [] >>`.
Es gibt weder `/BaseEncoding` noch `/ToUnicode`. Der Viewer hatte den
Unicode-Nachweis an eine erfolgreiche Glyphensuche gekoppelt.

1. [ISO 32000-1, Tabelle 114](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=271)
   bestimmt bei eingebetteter Schrift die eingebaute Kodierung als Basis.
   [Abschnitt 9.6.6.4](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=274)
   ergänzt bei einem TrueType-Kodierungswörterbuch die nach Anwendung der
   Basis und der Änderungen noch freien Einträge aus `StandardEncoding`.
2. [Anhang D.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=661)
   nennt für den Oktalwert 102 (dezimal 66) den Namen `B`. Das leere
   Änderungsarray enthält keine abweichenden Namen.
   [Abschnitt 9.10.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=300)
   führt über die [Adobe Glyph List](https://github.com/adobe-type-tools/agl-aglfn/blob/master/glyphlist.txt#L94)
   zu U+0042. Die Ausnahme für nichtsymbolische TrueType-Schriften in
   [6.2.11.7.2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-2)
   erlaubt diesen Weg ohne eigene `ToUnicode`-CMap.
3. Die eingebettete Schrift enthält nur `.notdef`, `A` und `space`.
   Beide `cmap`-Einträge verweisen auf dieselbe Tabelle für 32 und 65.
   Auch `post` enthält kein `B`. Damit fehlt die Glyphe
   ([6.2.11.4.1-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621141-2)).
   Die Auswahl von `.notdef` ist offen. Die vorgeschriebene Angabe
   WinAnsi oder MacRoman fehlt ebenfalls
   ([6.2.11.6-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-2)).

[veraPDF 1.30.2](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/java/org/verapdf/pd/font/truetype/TrueTypeFontProgram.java#L300-L310)
ergänzt die Namenstabelle und verwendet den Namen für die
[Textentnahme](https://github.com/veraPDF/veraPDF-parser/blob/v1.30.2/src/main/java/org/verapdf/pd/font/PDSimpleFont.java#L57-L76).
Für diese Datei stimmen beide Prüfer bei allen Fehlern überein.

**Grenzen der Ableitung.** Für diesen zusätzlichen Nachweis prüft der
Worker die Namen in `/Differences` gegen die 373 Namen aus Anhang D.2
und [D.5](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=676).
Die [Schrifttests](../tests/pdfa-font.test.mjs) unterscheiden etwa
`Alpha` aus dem Symbol-Zeichensatz von `apple` aus der zusätzlichen
Mac-OS-Belegung in [Tabelle 115](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=274).
Die Standardtabelle selbst hat 149 belegte und 107 freie Stellen.

Der [Regressionstest](../tests/pdfa-reference-comparison.test.mjs)
prüft auch Code 39. In der Standardtabelle steht dort `quoteright`
(U+2019). Eine Umwandlung des Bytewerts direkt in Unicode ergäbe U+0027.
Ein Eintrag `[66 /A]` überschreibt den Namen. Ein explizites
`ToUnicode`-Ziel hat Vorrang, auch wenn es den verbotenen Wert U+FEFF
enthält. Ohne `/Encoding` greift der separate [native Pfad](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=275).
Ein ausdrücklich angegebenes [`/StandardEncoding`](#standardencoding-bei-truetype)
liefert ebenfalls keinen solchen Nachweis. Unlesbare Schriftdaten
belegen keine freie Stelle.

**Drei abweichende Fehlerlisten in zwölf [Gegenproben](../README.md#implizite-truetype-namen-prüfen).**
Bei den beiden Proben ohne Schriftprogramm bestimmt Tabelle 114 für
die nichtsymbolische Schrift unmittelbar `StandardEncoding` als Basis.
Das vorhandene Wörterbuch liefert damit `A` oder `B`. veraPDF meldet
zusätzlich einen Unicode-Fehler. Die Variante mit `A` ist bytegleich mit
`native-ttf-no-embedded-program.pdf` im Hauptvergleich und im erweiterten
Vergleich. Beide Prüfer beanstanden weiterhin Einbettung und Kodierung.

Bei Code 128 fehlt in der Standardtabelle ein Name. Der Viewer meldet die
fehlende Unicode-Zuordnung. veraPDF meldet eine fehlende Glyphe,
`.notdef` und einen verbotenen Unicode-Wert. Für diese drei Folgefehler
fehlen ein nachweislich gewählter Glyphenname oder Index und ein
`ToUnicode`-Ziel. Der Viewer lässt die Glyphenabdeckung und die Verwendung
von `.notdef` offen. Alle zwölf Ablehnungsentscheidungen stimmen überein.

### 4. XML und Einbettung zuerst für EN16931 abschließen

- Die verifizierten FeRD-Pakete für XSD, Schematron und Codelisten sind
  für beide Versionen eingebunden. Noch offen sind ergänzende Prüfungen.
  Technisch überprüfbare
  UStG-Pflichtangaben anhand der KoSIT-/FeRD-Zuordnung berücksichtigen.
  Die Vergleichstests prüfen identische Originalbytes im Viewer und
  durch einen separaten Lauf der offiziellen FeRD-Artefakte.
- Für `BR-HYBRID-17` und `-18` die Sichtkontrolle der PDF- und XML-Inhalte
  unterstützen. Für `-21` die [technische Textprüfung](#textbasierte-rechnungsdarstellung)
  um weitere belegbare Fälle gemischter Text- und Bildseiten ergänzen.
- Wiederverwendete XML- oder XMP-Kennungen als solche behandeln.
  Der Bericht nennt die geprüfte Ausgabe und das Profil. Eine genaue
  Ausgabe des Eingabedokuments wird nur bei belegbarer Kennung angezeigt.

**Abnahme.** Gültige EN16931-Muster sowie gezielte Fälle mit fehlenden
Pflichtangaben, inkonsistenten Summen, falschem XMP-Profil, fehlender
Anhangszuordnung und mehrdeutigen XML-Anhängen liefern die vorgesehenen
Befunde. Ein zulässiger Begleitanhang bleibt als solcher erkennbar. Bei
Abweichungen zwischen den Werkzeugen entscheidet die einschlägige Regel der
FeRD-Ausgabe. [KoSIT-/FeRD-Zuordnung](https://xeinkauf.de/xrechnung/ustg/) ·
[FeRD-FAQ zur Einbettung](https://www.ferd-net.de/standards/zugferd-faq)

#### Gesamtbewertung der Hybridrechnung

Nach eindeutiger Auswahl einer CII-Rechnung erfasst der Viewer alle 15
nummerierten Hybridregeln aus [2.5.2, Anlage 3.d, S. 96–97](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)
und alle 22 aus [2.6.0, Anhang 4.g, S. 110–113](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch).
Dazu kommen je drei nationale Profilregeln. In 2.5.2 kann ein separater
Befund zu § 6.4 hinzukommen. Bei mehreren möglichen Rechnungsquellen
bricht der Viewer die Auswahl ab. Reine XML-Dateien erhalten kein Hybridurteil.

- `BR-HYBRID-01` ist ein Hinweis. Der Viewer belegt die ausgelesene CII-XML
  und beschreibt die erkannten Seiteninhalte. Die Lesbarkeit im Original
  muss ein Mensch beurteilen. Auch ein Scan kann lesbar sein. Für die
  Textdarstellung in 2.6.0 gilt zusätzlich `-21`.
- `BR-HYBRID-02` ist in beiden Ausgaben verbindlich. Eine eindeutig
  unzulässige Kennung oder ein nachgewiesener PDF/A-Fehler führt zu
  `fail`. Die Regelnummern und Fundstellen bleiben in `pdfValidation.pdfA.rules`.
  Ohne vollständigen Nachweis bleibt die Regel `unknown`. Das gilt
  auch für eine fehlerfreie Teilprüfung von PDF/A-3 und für die zulässige,
  derzeit ungeprüfte Variante PDF/A-4f. Fehler im XMP werden separat bewertet.
- Für 2.5.2 beschreibt `BR-FX-DE-03` auf S. 97 eine deutsche Sonderbehandlung
  technischer PDF/A-Fehler. Der Kommentar nennt ausdrücklich `-03`.
  Die vollständige Prüfung aller deutschen Geschäftsregeln ist im Viewer
  noch offen. Daher bleibt die technische Bewertung von `-02` und `-03`
  streng. Die Liste der deutschen Ausnahmen in 2.6.0 enthält `-02` nicht.
- `-17` und `-18` stehen in 2.6.0 auf `manual`. Zu vergleichen sind
  fachliche XML-Daten und PDF-Darstellung, zusätzliche Angaben im PDF und
  in Anlagen sowie Pflichtangaben, die im XML fehlen könnten. Die
  automatisierte Textprüfung kann diesen Vergleich nicht abschließen.

Der JSON-Bericht nennt für jede Regel die ursprüngliche Stufe (`severity`),
die wirksame Stufe (`effectiveSeverity`), den strengen Befund (`strictStatus`)
und den Befund im gewählten Modus (`status`).
Die [technische Gesamtbewertung](../src/validation.js) verbindet für jede
Ausgabe den zugehörigen XML-Befund mit den Hybridregeln und derselben
PDF/A-Prüfung. Das XML einer aktuellen XRechnung erhält in beiden Ausgaben
das Ergebnis des passenden KoSIT-Szenarios. Das technische Urteil einer
Ausgabe kann nur dann positiv sein, wenn alle erforderlichen Nachweise
für diese Ausgabe vorliegen. Fehler haben Vorrang vor offenen Prüfungen,
Warnungen bleiben sichtbar. Ein Fehler in der anderen Ausgabe hebt einen
belegten Erfolg nicht auf. Besteht das XML nur eine Ausgabe und scheitert
genau dort die Hybridprüfung, meldet `summary` einen Fehler.

Scheitern beide aktuellen XML-Prüfungen und besteht eine historische,
bleiben die aktuellen Einzelergebnisse negativ und die ursprüngliche
Version offen. Ein unabhängiger Fehler in beiden Hybridprüfungen, in PDF/A
oder bei der Einbettung führt weiterhin zur Ablehnung.
Die Sichtprüfung erscheint separat unter `assessment.visualReview`. Nur
die inhaltlichen Vergleiche `-17` und `-18` sind manuelle Regeln. Der
Hinweis `-01` erinnert zusätzlich an die Lesbarkeit. Ein offener Befund
der automatischen Textprüfung `-21` bleibt technisch offen.

Die [Gegenproben](../tests/hybrid-validation.test.mjs) simulieren einen
vollständigen PDF/A-Nachweis und erkannten Seitentext, um auch positive
Entscheidungen und gegensätzliche Versionsurteile zu prüfen. Bei den
Originaldateien verwendet der Viewer ausschließlich seine lokalen Befunde.
Der [Browsertest](../tests/viewer-browser-cases.mjs) vergleicht den
heruntergeladenen Bericht mit der Anzeige.

Die [Regressionstests](../tests/ferd-test-harness.mjs) prüfen alle 183
unterschiedlichen Muster-PDFs jeweils gegen **beide** Ausgaben. Bei
allen bleibt `-02` offen (171 × PDF/A-3u und 12 × PDF/A-3b). Die Fehler
in der Tabelle stammen aus anderen Hybridregeln. Die Zahlen beschreiben
die Hybridprüfung, die XML-Ergebnisse stehen separat.

| Prüfregeln | Fehler | Offen | Bestanden |
| --- | ---: | ---: | ---: |
| 2.5.2 | 57 | 126 | 0 |
| 2.6.0 streng | 113 | 70 | 0 |
| 2.6.0 mit Kompatibilitätsmodus | 7 | 176 | 0 |

Unter Einbeziehung der XML-Prüfung ergeben sich im strengen Modus für
2.5.2 **60 technische Fehler und 123 offene Urteile**, für 2.6.0
**115 technische Fehler und 68 offene Urteile**. Drei XRechnung-XMLs
scheitern an `CII-SR-465`. Bei einer davon scheitert auch die Hybridprüfung
nach 2.6.0. Die manuelle Sichtprüfung bleibt bei allen 183 PDFs separat.

Durch die lokale Option werden 104 Fälle mit `/Data` und zwei mit PNG zu
Warnungen. Vier Rechnungen scheitern weiter an BASIC-WL und drei an fehlenden
Factur-X-Metadaten außerhalb der deutschen Ausnahmeregelung. Für 2.5.2
sind beide Modi identisch. Die Tests vergleichen für jedes PDF außerdem
den XML-Hash, die vollständigen PDF/A-Befunde und die einzelnen Hybridregeln.

#### Gemeinsame Prüfung für Deutschland und Frankreich

Der Viewer liest Verkäuferland (BT-40) und Käuferland (BT-55) aus den
eindeutigen Postanschriften im CII. Die [Länderauswahl](../src/hybrid-validation.mjs)
und eine tatsächlich anwendbare Ausnahme sind getrennte Entscheidungen.
Sprache, Lieferadresse und Umsatzsteuer-ID ersetzen keinen der beiden Codes.

| BT-40 und BT-55 | Automatische Anwendung | Ausnahmen in 2.6.0 |
| --- | --- | --- |
| DE und DE | Deutschland | `BR-FX-DE-03` stuft Verstöße gegen `BR-HYBRID-03` bis `-09`, `-14`, `-17` und `-21` vorübergehend als Warnung ein. |
| FR und FR | Frankreich | Die französischen Voraussetzungen gelten. Die deutsche Übergangsregel entfällt. |
| Gemischt, andere Länder oder unklare Angaben | Offen | Gemeinsame Regeln prüfen. Ohne belegte Voraussetzungen keine nationale Ausnahme anwenden. |

Die manuelle Wahl der deutschen Anwendung verändert die beiden
Ländercodes nicht. Die [Gegenproben](../tests/hybrid-supplements.test.mjs)
kombinieren falsche XMP-Dateinamen und PNG-Anlagen für alle vier DE/FR-Paare.
Ein offener Befund bleibt offen. Die Schweregrade der XML- und PDF/A-Prüfung
bleiben unverändert. Bei `-17` weist der Bericht die wirksame Stufe
für die Sichtprüfung aus. Mit der Umstellung auf EN 16931:2026 entfällt die Lockerung
laut [Anhang 4.g, S. 113](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch).
Sie darf nicht automatisch in einen neuen Regelstand übernommen werden.

**Nationale Profilregeln.** Maßgeblich sind die eindeutige XML-Kennung
BT-24 und der Anwendungsbereich der jeweiligen Ausgabe. Die folgende
Tabelle vergleicht Anhang 3.d, S. 96 in [2.5.2](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)
und Anhang 4.g, S. 112 in [2.6.0](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch).

| Regel | 2.5.2 | 2.6.0 |
| --- | --- | --- |
| `BR-HYBRID-DE-01` | Bei DE/DE ist MINIMUM ausgeschlossen. | MINIMUM erfüllt die deutsche E-Rechnungspflicht nicht. |
| `BR-HYBRID-DE-02` | Bei DE/DE ist BASIC WL ausgeschlossen. | BASIC WL erfüllt die deutsche E-Rechnungspflicht nicht. |
| `BR-HYBRID-FR-01` | Bei FR/FR ist XRECHNUNG ausgeschlossen. | Unverändert, auch bei manuell gewählter deutscher Anwendung. |

Alle drei Verstöße sind Fehler (Fatal). Die Warnungsausnahme greift für
keinen davon. Der Schalter prüft die deutsche Verwendung nach 2.6.0 auch
bei Auslandsbezug. Er kann keinen fehlenden Ländercode für 2.5.2 ersetzen.
Bei den MINIMUM-Mustern fehlt das Käuferland. Der Viewer zeigt den deutschen
Ausschluss an und lässt die automatische Anwendung offen. Bei BASIC WL
mit DE/DE scheitern beide Ausgaben. Eine zulässige `/Data`-Beziehung
bleibt separat ausgewiesen. Eine alte XRechnung-Kennung kann das Profil
für die Länderprüfung belegen, auch wenn die XML-Prüfung dafür fehlt.
Die [Regressionstests](../tests/hybrid-validation.test.mjs) prüfen auch
mehrdeutige Angaben, abweichendes XMP und die manuelle Länderwahl.

**Nächster Ausbau.** Für Frankreich
Erzeugungsweg und Inhalt berücksichtigen, wo die Ländercodes allein nicht
genügen. Die Sichtprüfung nach `-17` und `-18` bleibt ein eigener Schritt.

#### Dateiname und Beziehung des XML-Anhangs

Grundlage sind § 6.2.2 und Anlage 3.d in [ZUGFeRD 2.5.2](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)
sowie § 6.2.2 und Anhang 4.g in [ZUGFeRD 2.6.0](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch).
Die [Tests](../tests/hybrid-validation.test.mjs) unterscheiden vier Regeln.

- `BR-HYBRID-11` prüft die Beziehung des primären XML-Anhangs je Profil
  und nationaler Anwendung. Für die deutsche Anwendung gilt bei BASIC,
  EN 16931 und EXTENDED `/Alternative`. Für MINIMUM und
  BASIC-WL gilt `/Data`. Bei der französischen Anwendung können `/Source`
  und `/Data` je nach Erzeugungsweg und Inhalt zulässig sein. Ohne Nachweis
  bleibt die Entscheidung dann offen. Für XRechnung fordert § 7.7 immer
  `/Alternative`. Das gilt auch bei erkannter älterer Profilkennung und den
  CII-Kennungen für Extension und CVD. Die Prüfung der Einbettung belegt
  keine Unterstützung dieser Varianten durch den XML-Validator.
- `BR-HYBRID-14` vergleicht `/F` mit dem eindeutigen XMP-Wert
  `DocumentFileName` einschließlich Großschreibung und Leerzeichen (§ 6.3.1).
  Eine Abweichung von `/UF` verletzt separat `-12`. Fehlende oder
  mehrdeutige Vergleichswerte bleiben offen.
- `-08` prüft den vorgeschriebenen XMP-Wert und `-13` den Namen aus `/F`
  eigenständig. Die aktuelle Konvention verlangt `factur-x.xml` oder
  `xrechnung.xml`. Für die erkannte ältere ZUGFeRD-Konvention (§ 6.3.2)
  gilt `zugferd-invoice.xml`. Auch ohne Rechnungs-XMP kann ein eindeutiger
  moderner Name geprüft werden. Damit bestehen alle 183 Muster `-13`.
  Der Vergleich nach `-14` bleibt bei den 51 fehlenden XMP-Werten offen.
- In 2.5.2 sind Verstöße gegen `-11` und `-14` Warnungen. In 2.6.0 sind
  sie Fehler. Von den vier geprüften Regeln stuft `BR-FX-DE-03` in 2.6.0
  ausschließlich `-08` und `-14` vorübergehend zu Warnungen herab.
  Das setzt eindeutige Verkäufer- und Käuferländer `DE` in BT-40 und
  BT-55 voraus. Die manuelle Wahl der deutschen Anwendung ersetzt diesen
  Nachweis nicht. Beim Wechsel auf EN 16931:2026 ist die Ausnahme neu zu prüfen.
- Das ältere `BR-FX-DE-03` in 2.5.2 setzt für die dort beschriebene
  Behandlung von PDF/A-Fehlern eine extrahierbare XML-Datei voraus, die alle
  anwendbaren deutschen Geschäftsregeln besteht. Der Viewer bestätigt
  diese Voraussetzung noch nicht. Die technischen PDF/A-Befunde bleiben
  in beiden Ständen erhalten.

#### Zuordnung der Rechnung und weiterer Anhänge

Die [Auswahl und Prüfung](../src/hybrid-attachments.mjs) folgt § 6.2 und
§ 6.4 in beiden Ausgaben. `BR-HYBRID-12` ist in beiden Regelständen
verbindlich. `BR-HYBRID-16` ist in 2.6.0 neu (Anhang 4.g, S. 111).
Keine der beiden Regeln fällt unter die deutsche Ausnahme.

- Katalog-`/AF` und `/Names/EmbeddedFiles` müssen dasselbe
  `/Filespec` der Rechnung erreichen. Ein Verweis ausschließlich auf einer
  Seite kann PDF/A genügen, für die primäre Factur-X-Rechnung reicht er
  nicht aus. Der Viewer folgt auch `/Kids`. Ein Namensbaumschlüssel dient
  der Suche und kann vom Dateinamen abweichen. Mehrere verschiedene Schlüssel
  dürfen dieselbe Datei erreichen. Ein doppelter Rechnungsschlüssel, eine
  ungültige Baumstruktur oder ein Widerspruch bei Objekt- und Generationsnummer
  verhindern eine eindeutige Bindung, selbst wenn PDF.js einen Anhang liefert.
- Der Standardverweis `/EF/F` muss lesbar sein. Weitere Zuordnungen über
  `/UF`, `/DOS`, `/Mac` oder `/Unix` dürfen keine zweite Rechnungsquelle
  verbergen. Maßgeblich sind die tatsächlichen XML-Bytes und die Wurzel
  `CrossIndustryInvoice` im CII-Namensraum. Dateireihenfolge, MIME-Typ
  oder Dateiname allein belegen keine Rechnung.
- 2.5.2, S. 30, verlangt `text/xml`. 2.6.0, S. 25 und Änderungsübersicht
  S. 56, lässt auch `application/xml` zu. Die 51 FNFE-Muster ohne
  Factur-X-Rechnungsfelder im XMP verwenden bereits `application/xml`.
  Bei 48 davon verletzt zusätzlich `/Data` die deutsche Anforderung
  aus `-11` in 2.6.0. Damit scheitert die Einbettung in beiden Ausgaben
  aus unterschiedlichen Gründen.
- Der technische Teil von `-16` erfasst die primäre Datei und die
  Abgrenzung der Anhänge in Katalog und Namensbaum. Zwei CII-Dateiobjekte
  führen auch bei identischen Bytes zum Abbruch. Zusätzliche XML-Dateien
  wie Lieferscheine sind zulässig. Verweist `fx:DocumentFileName` tatsächlich
  auf eine Begleitanlage, meldet der Viewer einen Zuordnungskonflikt.
  Bei `factur-xubl.xml` vergleicht er Rechnungsnummer, Datum und Art
  (BT-1, BT-2 und BT-3) der UBL-Rechnung oder Gutschrift mit der CII. Eine
  andere Nummer ist ein Konflikt. Fehlende oder widersprüchliche weitere
  Kopfdaten lassen die Zuordnung offen. Bei klar lesbarem EDIFACT INVOIC
  (D.96A oder D.01B) erkennt er abweichende Nummern aus BGM und mehrere
  verschiedene Rechnungen. Eine übereinstimmende Nummer reicht für eine
  Bestätigung nicht aus. [Gegenproben](../tests/hybrid-representations.test.mjs)
- Der Viewer gleicht den Bestand mit der objektübergreifenden PDF/A-Prüfung
  ab. Weitere dort erkannte, aber nicht auslesbare Dateiverweise, begrenzte
  Prüfungen und reparierte Querverweise lassen die Eindeutigkeit offen.
  Der Bericht zählt nicht untersuchte Inhaltspfade unter
  `uninspectedContentPaths`. Die Prüfung bestätigt weder die inhaltliche
  Gleichheit weiterer Darstellungen noch die Anzahl der Rechnungen im PDF-Bild.

Die [Gegenproben](../tests/hybrid-attachments.test.mjs) ergänzen die drei
Originalarchive. Von 183 Rechnungs-PDFs haben 175 doppelte Katalogverweise
auf jeweils dasselbe Objekt. In 24 Rechnungen liegen 42 Begleitdateien
(38 PDF, 4 PNG). Verschiedene Dateiobjekte mit identischem Inhalt bleiben
getrennt. In der XML enthaltene Binärdaten aus BG-24 zählen unabhängig
von den Dateianhängen der PDF.

Die [Anlagenliste](../src/invoice-attachments.mjs) fasst für die Anzeige
gleiche Inhalte pro Rechnung anhand ihres SHA-256-Werts zusammen.
Die Zuordnung und die Formatprüfung laufen vorher je Dateiverweis.
Beim Elektron-Muster führen fünf Einbettungen zu zwei Downloads. Das
Aufmaß liegt zweimal im PDF und einmal in der XML vor, der Rapport je
einmal in beiden Quellen. Über die Herkunft bleiben auch abweichende
Dateinamen verfügbar. Die [Browserprüfung](../tests/attachment-browser-cases.mjs)
kontrolliert beim deutschen 2.6.0-Komplettpaket beide Originaldateien.

#### Dateiformate und Funktion der Zusatzanlagen

Maßgeblich sind [2.6.0](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch),
§ 3 Prinzip 1 (S. 16), § 6.4 (S. 31–32) und Anhang 4.g (S. 112–113).
`BR-FX-DE-03` ändert die drei Schweregrade auch bei DE/DE nicht.
[2.5.2](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)
enthält die Vorgaben zu Formaten und Namen in § 6.4 (S. 36–37). Die
Regeltabelle endet bei `-15`. Entsprechend steht in der älteren Ausgabe
ein eigener Kapitelbefund ohne die neueren Regelnummern.

- **`BR-HYBRID-19`** verlangt ein zugelassenes Format und einen dazu
  passenden MIME-Typ. Der Viewer prüft die entpackten Bytes je
  Dateiverweis, auch bei gleicher Prüfsumme und unterschiedlichen
  MIME-Angaben. Dateiendungen sind kein Formatnachweis. Die
  [Formaterkennung](../src/hybrid-formats.mjs) untersucht PDF, GIF,
  TIFF, JPG, TXT, CSV, XML und JSON. Sie berücksichtigt
  [registrierte Medientypen](https://www.iana.org/assignments/media-types),
  [CSV-Felder mit Anführungszeichen](https://www.rfc-editor.org/rfc/rfc4180.html)
  sowie Semikolon als verbreitete Trennzeichenvariante. Mehrdeutige
  Textdaten können offen bleiben. EDIFACT ist laut § 6.4 eine Textdatei.
  Akzeptiert werden `text/plain` und
  [`application/EDIFACT`](https://www.rfc-editor.org/rfc/rfc1767.html).
- Die [Tabellenprüfung](../src/hybrid-spreadsheets.mjs) erkennt XLS an
  Container und Arbeitsmappenstruktur, XLSX und ODS an den zentralen
  Paketbestandteilen. Für XLSX bestimmt sie den Typ der Arbeitsmappe
  gemäß [ECMA-376 Teil 2, § 7.2.3.5](https://ecma-international.org/publications-and-standards/standards/ecma-376/).
  Eine Zuordnung für den konkreten Paketbestandteil (`Override`) hat
  Vorrang vor dem Standard für die Dateiendung (`Default`). Die einzige
  Arbeitsmappe muss das interne Ziel der `officeDocument`-Beziehung sein.
  Mehrdeutige Zuordnungen bleiben offen. Die Prüfung liest
  höchstens 4.096 ZIP-Einträge und bis zu 1 MiB pro benötigtem XML-Teil.
  Sie öffnet keine externen Verweise und führt keine Formeln aus.
  Bei verschlüsselten, beschädigten oder zu großen Strukturen kann
  das Ergebnis offen bleiben. Die Erkennung bestätigt keine vollständige
  Dateikonformität. Außerhalb der deutschen Anwendung bleiben zusätzliche
  nationale Einschränkungen offen.
- **`BR-HYBRID-20`** verlangt für eine ergänzende UBL-Rechnung oder
  UBL-Gutschrift `factur-xubl.xml` und für EDIFACT INVOIC
  `factur-xedifact.edi`. Grundlage sind XML-Wurzel und Namensraum
  beziehungsweise der Nachrichtentyp im UNH-Segment. Keine dieser
  Darstellungen darf als primär gekennzeichnet sein. Eine Bestellung,
  ein Lieferschein oder ein EDIFACT-Beispiel in einem Text reichen
  als Nachweis einer Rechnungsdarstellung nicht aus.
- **`BR-HYBRID-22`** ist eine Empfehlung. Der Viewer warnt unter anderem
  bei kollidierenden Namen oder einer allgemeinen Bezeichnung wie
  `Anlage_01.txt` ohne aussagekräftige Beschreibung. Eine eindeutige
  Zuordnung von `/Desc` kann die Funktion erläutern. Weder `/Desc`
  noch ein eigenes XMP-Feld oder eine bestimmte `/AFRelationship` sind
  allein wegen dieser Regel vorgeschrieben. Ob der tatsächliche Inhalt
  zum angegebenen Zweck passt, bleibt der Sichtkontrolle überlassen.

**Befund an den Originalen.** Die 38 PDF-Anlagen haben den passenden
MIME-Typ. Die beiden Muster `XRECHNUNG_Elektron_fx.pdf` und
`XR03_01_Elektron_fx.pdf` enthalten jeweils `Aufmass.png` und
`EN16931_Elektron_Aufmass.png`. Die PNG-Daten stimmen mit `image/png`
überein. Das Format fehlt in der abschließenden Liste von 2.6.0, daher
scheitert jeweils `-19`. In 2.5.2 nennt S. 36 PNG und DWG als Beispiele,
die Liste auf S. 36–37 lässt beide aus. Der Viewer lässt diesen
Widerspruch offen. Das Ergebnis gilt für die eigenständig in der PDF
eingebetteten Dateien. Eine Kopie in BG-24 wird gesondert geprüft.
Auch die [französische und die englische Ausgabe von Factur-X 1.10.0](https://fnfe-mpe.org/factur-x/)
lassen PNG in § 6.4 aus (FR S. 29, EN S. 28). Ob die Auslassung beabsichtigt
ist, lässt sich aus den Beispielen nicht ableiten.
Historisch enthielt die deutsche ZUGFeRD-Spezifikation 2.0 vom 28.03.2019
in § 5.4.2.2 auf S. 29 ausdrücklich den MIME-Typ `image/png`. Diese Liste
begründet keine Ausnahme für 2.6.0. Auch 2.1 und 2.1.1 führen PNG in
Anlage A, § 2.4.2.2 (S. 14). Seit der gemeinsamen Dokumentation in 2.2
fehlt PNG in der Liste in § 6.4 (S. 28). Die Muster allein erklären
den Wechsel nicht. [FeRD-Versionsarchiv](https://www.ferd-net.de/standards/zugferd-versionsarchiv) ·
[Unabhängiger Vergleich mit Kaltblut](https://github.com/phax/kaltblut/blob/6a5a6f0be571e1d48e54e686ac5b99dedfb7668c/docs/2.6.md#L391-L414)

**Optionaler Kompatibilitätsmodus für die deutsche Anwendung.** Standard
bleibt das strenge Urteil. Der lokale Schalter betrifft nur 2.6.0 und ist
von `BR-FX-DE-03` unabhängig. Bei BASIC, EN 16931 und EXTENDED wird
`/Data` als Warnung gewertet (`-11`). Bei den Zusatzdateien (`-19`) darf
ausschließlich die Auslassung von PNG in § 6.4 beanstandet sein. Die
Prüfung verlangt `image/png` und untersucht u. a. PNG-Kopf, Blockfolge,
Prüfsummen und Dateiende, ohne die Pixel zu entpacken. Eine defekte
Blockstruktur, falsche MIME-Typen und weitere unzulässige Formate behalten
ihr Fehlerurteil. Offene Formatfragen verhindern die Ausnahme. Die Regel
gilt ausschließlich für zusätzliche PDF-Anhänge. Im Bericht markiert
`compatibility` die lokale Abstufung mit `Data` oder `PNG`. Die
ursprüngliche Schwere, das strenge Urteil und der Inhalt der Datei bleiben
erhalten. Vorschau und Download verändern das Urteil nicht.

[Gegenproben für die Anhänge](../tests/hybrid-supplements.test.mjs) und
[Tests der Tabellenformate](../tests/hybrid-spreadsheets.test.mjs)
ergänzen die Prüfungen der drei Archive. Im JSON-Bericht stehen die
einzelnen Dateiverweise unter `pdfValidation.hybrid.attachments.files[].formats`
und die versionsbezogenen Ergebnisse unter `pdfValidation.hybrid.versions`.

#### Textbasierte Rechnungsdarstellung

ZUGFeRD 2.6.0 beschreibt in § 2.2 (S. 13, Fußnote 2) und Anhang 4.g
(S. 112–113) die Regel `BR-HYBRID-21`. Die lesbare Rechnung muss
textbasiert sein. Rechnungsdaten dürfen dort nicht ausschließlich als
Rasterbilder stehen. Logos und dekorative Grafiken sind zulässig.
Der Schweregrad ist „Fatal“. Bei eindeutigem DE/DE gilt vorübergehend
die Warnung nach `BR-FX-DE-03`. Die manuelle Wahl der deutschen Anwendung
allein genügt dafür nicht. Auch 2.5.2 spricht in § 2.2 (S. 20) von einem
textbasierten PDF. Eine eigene Regel `-21` gibt es dort noch nicht.

Die [lokale Prüfung](../src/hybrid-text.mjs) liest die Zeichenoperationen
aller Seiten einschließlich Form-XObjects in einem separaten, strikten
PDF.js-Durchlauf. Anmerkungen und Dateianhänge zählen nicht als Seitentext.
Der Bericht speichert unter `pdfValidation.hybrid.presentation` je Seite
Zähler und gefundene Feldkennungen. Er speichert dort keine Textauszüge.

- **Positives Indiz** liegt vor, wenn jede Seite gezeichneten Text enthält,
  die Rechnungsnummer (BT-1) und der Gesamt- oder Zahlbetrag (BT-112 oder
  BT-115) im Dokument erkennbar sind und höchstens 5 % Bildfläche pro
  Seite festgestellt werden. Die Felder dürfen auf verschiedenen Seiten
  stehen. Kleine Grafiken müssen bei der Sichtkontrolle berücksichtigt werden.
- **Verstoß** liegt im geprüften Fall vor, wenn auf jeder Seite mindestens
  ein Rasterbild die halbe sichtbare Seite oder mehr belegt und kein
  gezeichneter Text erkennbar ist. Eine unsichtbare OCR-Schicht wird
  nicht als gezeichneter Text gewertet.
- **Offen** bleiben insbesondere gemischte Seiten mit größeren Bildern,
  leere Seiten, fehlende Texttreffer, unklare Masken, Ebenen oder
  Schnittpfade, reparierte Querverweise und unvollständige Auswertungen.
  Ein fehlender Treffer kann auch an der Formatierung oder Kodierung liegen.

Die Feldauswahl und Flächengrenzen dienen der Erkennung im Viewer. Die
Spezifikation nennt keine Prozentwerte. Die Prüfung berücksichtigt unter
anderem Schriftgröße, Textmodus, Deckkraft, Transformationen, Zeichenursprünge
und rechteckige Ausschnitte. Sie kann weder alle Überdeckungen noch die
Lesbarkeit einzelner Zeichen oder den Inhalt einer Grafik bestimmen.
Die Übereinstimmung von PDF und XML bleibt eine gesonderte Sichtkontrolle.
Bei mehr als 100 Seiten, 250.000 Operatoren, einem gemeinsamen Budget von
einer Million Glyphenoperanden und UTF-16-Codeeinheiten oder Bildern mit
mehr als 16 Millionen Pixeln kann die Prüfung offen bleiben. Ein Fehler
beim Lesen der Seiten verwirft keine extrahierte Rechnung und verändert
keinen PDF/A-Befund.

Die [Gegenproben](../tests/hybrid-text.test.mjs) prüfen unter anderem
Scans, versteckten Text, kleine Grafiken, Ziffernfolgen und ausgeblendete
Ebenen. In den drei deutschen Archiven enthalten alle 183 Rechnungs-PDFs
auf insgesamt 544 Seiten Text. Die Rechnungsnummer ist jeweils auf der
ersten Seite nachweisbar. Die PNG-Dateianhänge der beiden Elektron-Muster
betreffen `-19` und sind keine Rasterbilder im Seiteninhalt.

#### XMP-Erweiterungsschema und Rechnungsfelder

Die [XMP-Prüfung](../src/hybrid-xmp.mjs) verwendet die deutsche Spezifikation
2.5.2 (§§ 6.3.1 und 7.7, Anlage 3.d, S. 96–97) und 2.6.0 (§§ 6.3.1 und 7.7,
Anhang 4.g, S. 110–113) sowie die mitgelieferten XMP-Muster und Hybrid-Codelisten.
Für die sechs Regeln `-03` bis `-07` und `-09` gilt in beiden Ausgaben die
Fehlerstufe „Fatal“. Bei DE/DE greift in 2.6.0 die zeitweise Ausnahme
`BR-FX-DE-03`. In 2.5.2 verweist die Anmerkung nur auf `-03` und setzt
den oben beschriebenen zusätzlichen Nachweis voraus. Die Ausnahme
verändert keine ISO-Befunde. Die inhaltliche Prüfung von `-17` bleibt offen.

**Abweichende URI-Angaben bei `BR-HYBRID-04`.** Der Viewer prüft die
vollständige URI aus dem Fachkapitel einschließlich des abschließenden
`#`. Alle 132 PDFs mit Factur-X-Erweiterung in den drei Archiven und beide
XMP-Vorlagen verwenden genau diese Schreibweise.

| Fundstelle | URI |
| --- | --- |
| 2.5.2, § 6.3.1, S. 33–34 und XMP-Vorlage | `urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#` |
| 2.5.2, Anlage 3.d, S. 96 | `urn:factur-x.pdfa:CrossIndustryDocument:1p0#` |
| 2.5.2, Arbeitsblatt „Business Rules HYBRID“, englischer Regeltext | `urn:factur-x:pdfa:CrossIndustryDocument:1p0#` |
| 2.6.0, § 6.3.1, S. 28–29 und Anhang 4.g, S. 110 | `urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#` |

Die [Schematests](../tests/hybrid-schema.test.mjs) prüfen die Zuordnung zu
einer einzigen Deklaration im dokumentbezogenen RDF-Bag. Die Sequenz muss
die vier Eigenschaften jeweils einmal mit Typ `Text`, Kategorie `external`
und einer Beschreibung deklarieren. Die Texte und Reihenfolge können variieren.
`-05` bezieht sich auf den Wert `fx` in `pdfaSchema:prefix`. Der XML-Alias
der Instanz ist frei wählbar. Fehlt das Schema, verletzt das `-03` und der
Vergleich seiner URI und seines Präfixes bleibt offen.

Die [Tests der Rechnungsfelder](../tests/hybrid-xmp.test.mjs) trennen
eindeutige, exakt geschriebene Codelistenwerte von der Übereinstimmung mit
dem XML. `-06` verlangt `INVOICE` auch bei Gutschriften. `-07` erlaubt
`MINIMUM`, `BASIC WL`, `BASIC`, `EN 16931`, `EXTENDED` und `XRECHNUNG`.
Ein zulässiger, aber vom XML abweichender Profilwert führt nach `-15` zu
einer Warnung. In E04 und E14 aus dem FNFE-Archiv stehen PDF/A-Kennung
und Rechnungsfelder in zwei RDF-Blöcken. Der Viewer weist das separat
aus und erkennt `EN16931` ohne Leerzeichen als Verstoß gegen `-07`.
Konkurrierende Angaben aus mehreren Blöcken werden nicht zusammengeführt.

Für `-09` ist `1.0` die aktuelle Factur-X-Angabe. Die Codelisten enthalten
auch `1p0`, `2p0`, `2p1` und `2p2`, die nach `-10` bei aktueller
Factur-X-Konvention eine Warnung auslösen. Bei XRechnung verlangt § 7.7
die Haupt- und Nebenversion aus der XML-Kennung. Der Abgleich des älteren
2.1-Musters bestätigt nur die Versionsangabe. Für die XRechnung-XML
unterstützt der Viewer weiterhin nur die konfigurierte Version 3.0.
Die ältere ZUGFeRD-Konvention aus § 6.3.2 bleibt separat.

### 5. Erste technische Bestätigung im Viewer freigeben

- In `src/validation.js` und `app.js` die Bestätigung an vollständige
  Ergebnisse für XML, Einbettung und PDF/A binden. Beide SHA-256-Werte
  beziehen sich auf das Original-PDF und exakt die XML-Bytes, die
  angezeigt und exportiert werden. Der JSON-Bericht nennt Regelpaket,
  Engine, Profil, Regel-IDs, Schweregrade und Fundstellen.
- Im Browser die Zustände „Technisch gültig“, „Technischer Fehler“ und
  „Prüfung offen“ abnehmen. Regelwarnungen behalten die Originalschwere.
  Ein offener oder fehlender Pflichtprüfschritt verhindert die Bestätigung.
- PDF-Sichtbild und XML-Daten für den manuellen Abgleich bereitstellen.
  Parteien, Rechnungsdaten, Positionen, Steueraufschlüsselung, Summen
  und offener Betrag kommen aus dem XML.
- Für die lokale Nutzung die extern geladenen UI-Ressourcen überprüfen
  und die für den Prüfablauf benötigten Dateien lokal ausliefern. Den
  vollständigen Ablauf im Browser bei gesperrtem externem Netz testen.

**Abnahme.** Ein Ende-zu-Ende-Test lädt einen vollständig gültigen
EN16931-Beleg, sieht den positiven Status mit Ausgabe und Profil und lädt
denselben XML-Anhang und den Bericht herunter. Je ein Negativfall für XML,
Einbettung und PDF/A bleibt ohne Bestätigung. Dasselbe gilt für
nicht unterstützte Ausgaben, fehlende Prüfberichte und verspätete
Antworten zu zuvor ausgewählten Dateien. XML- und PDF/A-Befund bleiben
auch bei abweichenden Ergebnissen einsehbar.

### 6. Den Prüfumfang ausbauen

- BASIC und EXTENDED nacheinander durch denselben Prüflauf bringen.
  Pro Profil eine eigene Positiv- und Negativmatrix abnehmen und
  komplexe Positionen, Anzahlungen und Korrekturen in der Anzeige prüfen.
- Ältere in Deutschland gebräuchliche ZUGFeRD-Ausgaben ab 2.0.1 mit
  belastbaren Referenzen erfassen. Das Hybrid-Referenzprofil XRECHNUNG
  separat abnehmen. Den Umfang je offizieller Ausgabe und Profil ausweisen.
- XRechnung 3.0 CIUS sowie die [historischen Stände 1.1, 1.2 und 2.0 bis 2.3](../rules/xrechnung-historical/PROVENANCE.md)
  sind für CII und eigenständige
  [UBL-Rechnungen und Gutschriften](../rules/xrechnung-ubl/PROVENANCE.md)
  umgesetzt. [XRechnung Extension](../README.md#xrechnung-extension) wird
  für UBL Invoice ab 2.0 und im KoSIT-Umfang für CII ab 2.2 geprüft.
  Für [XRechnung CVD 0.9](../README.md#xrechnung-cvd-09) gibt es je ein
  Szenario für CII, UBL Invoice und UBL CreditNote.
  Eine ergänzende UBL-Darstellung im ZUGFeRD-PDF bleibt
  Gegenstand der Hybridregeln. Sie ersetzt die eingebettete CII nicht.

**Ältere XML-Regelstände.** [Das BMF nennt in Frage 7](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html)
ZUGFeRD ab 2.0.1 mit Ausnahme von MINIMUM und BASIC-WL. Das beschreibt die
grundsätzliche Formateignung. Die Richtigkeit der konkreten Rechnung und die
Voraussetzungen des Vorsteuerabzugs sind gesondert zu beurteilen.

### Geteilte Profilkennungen und KoSIT

Der [Vergleich der Profilkennungen](../tests/kosit-identifiers-reference.test.mjs)
umfasst 38 zusätzliche Dokumente zur [KoSIT-Konfiguration vom 31.08.2026](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/v2026-08-31).
Der Viewer und KoSIT treffen 32-mal dieselbe Annahmeentscheidung. Bei sechs
Dokumenten meldet der Viewer bewusst `PROFILE-AMBIGUOUS`. Alle sechs werden
als eigener Erwartungswert geprüft.

| Änderung an BT-24 | CII und UBL CreditNote bei KoSIT | Viewer |
| --- | --- | --- |
| Ein Kommentar trennt einen fremden Präfix von der vollständigen XRechnung-Kennung | XRechnung mit Warnung `BR-DE-21` | Ablehnung |
| Eine Verarbeitungsanweisung trennt die vollständige Kennung von einem fremden Suffix | XRechnung mit Warnung `BR-DE-21` | Ablehnung |
| Zwischen der allgemeinen EN-Kennung und `#compliant#…` steht ein Kommentar | Wechsel zur allgemeinen EN-Prüfung | Ablehnung |

Der Grund liegt im XPath-Ausdruck für die Szenarioauswahl. Ein Vergleich
mit `text()` kann bereits bei einem einzigen passenden Textknoten zutreffen.
Bei UBL Invoice prüft das XRechnung-Szenario dagegen den Gesamtwert des
Elements. Dort darf ein Kommentar etwa `kosit:` und `xrechnung_3.0`
trennen, sofern die ganze Kennung passt und kein zusätzlicher EN-Treffer
entsteht. Bei der allgemeinen EN-Prüfung bleibt ein aufgeteilter Wert
mehrdeutig. Zeichenreferenzen und angrenzendes CDATA gehören zum Text.
Doppelte Kennungen und untergeordnete Elemente sind unzulässig.

Die [lokalen Gegenproben](../tests/profile-identifiers.test.mjs) prüfen
zusätzlich die unterstützten historischen CIUS- und Extension-Szenarien.
Für 1.1 und 1.2 zählt der Gesamtwert. Auch hier verlangt der Viewer eine
vollständige bekannte Kennung. Ein gemeinsames Präfix reicht nicht aus.

### Eigenständige EN-Szenarien

Für BT-24 `urn:cen.eu:en16931:2017` verwendet der Viewer das jeweilige
Einstiegsschema für CII D16B, UBL 2.1 Invoice oder UBL 2.1 CreditNote.
Danach folgt die [europäische Schematron-Prüfung](../rules/en16931-eu/PROVENANCE.md)
mit den unveränderten Fehlerstufen. Für XRechnung gelten weiterhin die
Regeln und Fehlerstufen des erkannten Szenarios. So führt beispielsweise
eine unbekannte Maßeinheit bei der allgemeinen EN-Prüfung zu einem Fehler
in `BR-CL-23`, bei XRechnung 3.0 CIUS zu einer Warnung.

Der [Referenztest](../tests/en16931-reference.test.mjs) verwendet 32 unveränderte
EU-Muster und 63 eigene Gegenproben. Von den Mustern tragen 12 CII-Rechnungen,
14 UBL-Rechnungen und eine UBL-Gutschrift die allgemeine Kennung. Alle 27
bestehen beide Regelstände. Drei weitere CII-Dateien enthalten die alte
ZUGFeRD-1-Kennung COMFORT und zwei UBL-Dateien eine Peppol-BIS-Kennung.
Für diese fünf wählt KoSIT kein Szenario. Die eigenständige Prüfung meldet
`unsupported`, auch wenn das isoliert ausgeführte EU-Stylesheet keine Fehler
findet. Die Tabelle umfasst die übrigen 90 Dateien einschließlich Gegenproben.

| Syntax | Dateien | CEN 1.3.16 bestanden / abgelehnt | CEN 1.3.17 bestanden / abgelehnt |
| --- | ---: | ---: | ---: |
| CII | 57 | 30 / 27 | 32 / 25 |
| UBL Invoice | 23 | 17 / 6 | 19 / 4 |
| UBL CreditNote | 10 | 4 / 6 | 6 / 4 |
| Gesamt | 90 | 51 / 39 | 57 / 33 |

Alle sechs Änderungen betreffen Codelisten. In jeder Syntax akzeptiert
1.3.17 nun `0251` für die Artikelkennung (`BR-CL-21`) und `9960` für die
elektronische Adresse (`BR-CL-25`). Die
[KoSIT-Konfiguration vom 31.08.2026](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/v2026-08-31)
verwendet 1.3.16. Der Test vergleicht hierfür alle 95 KoSIT-Berichte
einschließlich Szenarioauswahl, XML-Prüfsumme, Schemaergebnis und Befunden.
Für 1.3.17 führt SaxonJ die Original-XSLTs auf 92 Dateien aus. Bei drei
ungültigen Dezimalzahlen endet die Prüfung bereits am XSD. Diese Fälle
erhalten keinen Schematron-Erfolgsbefund.

Ein separates [Beispiel für die Gesamtbewertung](../tests/en16931-display.test.mjs)
ergänzt auf Positionsebene einen Dokumentverweis. Dieselben XML-Bytes bestehen
die allgemeine EN-Prüfung und verletzen `FX-SCH-A-000616` beider aktueller
FeRD-Ausgaben. Als eigenständige XML besteht die Datei mit ausgewiesenem
FeRD-Befund. Als ZUGFeRD-Hauptrechnung im PDF scheitert sie. Die
[Browser-Gegenprobe](../tests/viewer-browser-cases.mjs) prüft beide Darstellungen.

### Europäische Geschäftsregeln im Vergleich

Der [Referenzlauf](../README.md#unabhängiger-abgleich-mit-den-europäischen-geschäftsregeln)
prüft CII im Profil EN16931. Die europäische Referenz ist das unveränderte
XSLT aus [ConnectingEurope 1.3.17](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/tag/validation-1.3.17).
SaxonJ-HE führt es außerhalb des Viewers auf denselben XML-Bytes aus.
Die Regeln beschreiben den europäischen Grundbestand. Die zusätzlichen
Profilanforderungen, XML-Schemata und historischen Codelisten unterscheiden
sich je nach ZUGFeRD-Ausgabe. Ein abweichendes Ergebnis allein belegt daher
keinen Fehler im Viewer.

**36 gezielte Gegenproben.** Die europäische Referenz akzeptiert 15 und
beanstandet 21. Der [Test](../tests/cen-reference.test.mjs) prüft pro
Gegenprobe die erwarteten europäischen Fehlerkennungen sowie für jede
Ausgabe die Entscheidung und die erreichte Prüfstufe.

| ZUGFeRD | Gleiches Urteil wie EU 1.3.17 | Nur ZUGFeRD besteht | Nur EU besteht |
| --- | ---: | ---: | ---: |
| 2.0.1 | 24 | 5 | 7 |
| 2.1 | 27 | 3 | 6 |
| 2.1.1 | 28 | 3 | 5 |
| 2.2 | 29 | 3 | 4 |
| 2.3 | 31 | 4 | 1 |
| 2.3.2, 2.3.3 und 2.4, jeweils | 33 | 2 | 1 |
| 2.5, 2.5.1, 2.5.2 und 2.6.0, jeweils | 36 | 0 | 0 |
| **Summe** | **382** | **24** | **26** |

Von den 50 Unterschieden betreffen 34 die Codelisten und 16 die Beträge.

- **Währung und Kennungen.** HRK besteht bis einschließlich 2.3, BGN bis
  einschließlich 2.4. Die Referenz verwirft beide in `BR-CL-03` und
  `BR-CL-04`. Umgekehrt scheitert XCG bis 2.2 schon am Schema und von
  2.3 bis 2.4 an der Codeliste. Die Fälle umfassen auch Einheiten,
  Ländercodes und die Klassifikation in BT-158.
- **Rundung und Summen.** Für 201,48 Euro abzüglich 7,05 Euro ist 194,43 Euro
  korrekt. 2.0.1 beanstandet die exakte Summe mit `FeRD-P36-7`. Umgekehrt
  bestehen 119,01 Euro brutto bei 100,00 Euro netto und 19,00 Euro Steuer
  in 2.3 bis 2.4, während die Referenz `BR-CO-15` meldet. Bei diesem Fall
  wurde der Zahlbetrag mitgeändert, um die Bruttosumme isoliert zu prüfen.
- **Steuer.** Bei 100,50 Euro und 19 % ergeben sich gerundet 19,10 Euro.
  Das europäische Prüfartefakt lässt hier auch 20,09 Euro durch, meldet
  bei 20,10 Euro `BR-S-09` und bei 20,11 Euro zusätzlich `BR-CO-17`.
  Diese Toleranz des Prüfprogramms ist keine Aussage zur rechnerischen
  Richtigkeit oder steuerlichen Anerkennung.
- **Zu- und Abschläge, Vorauszahlung und Rundungsbetrag.** Die Fälle
  variieren Einzelwerte und ausgewiesene Summen getrennt. Bei 119,00 Euro
  brutto, 20,00 Euro Vorauszahlung und −0,01 Euro Rundung besteht ein
  Zahlbetrag von 98,99 Euro. Bei 99,00 Euro greift `BR-CO-16`.

**15 unveränderte EU-Beispieldateien.** Alle bestehen die europäische
Geschäftsregelprüfung. Zwei Einträge sind bytegleich. Drei verwenden in
BT-24 die ältere Kennung `1p0:comfort` und bleiben bei allen zwölf
Ausgaben ausdrücklich ohne Profilprüfung. Von den übrigen 144 Kombinationen
bestehen 96, 14 scheitern am XSD und 34 an Profil- oder Geschäftsregeln.
Die abweichenden Entscheidungen sind je Datei und Ausgabe festgehalten.

Bei `CII_example5.xml` und `huf_example_cii.xml` beanstandet 2.5.2 eine
Variante von `AdditionalReferencedDocument` ohne eigene Regelnummer.
Der Viewer zeigt dafür `SCHEMATRON` an. Ein XPath-Ausdruck in eckigen
Klammern innerhalb der Meldung ist keine Kennung. 2.6.0 bewertet die
Variante als Warnung `FX-SCH-R-001765`. `XRechnung-O.xml` verwendet
die allgemeine EN16931-Kennung und scheitert in beiden aktuellen Ausgaben
an `FX-SCH-A-000616` und `FX-SCH-A-000589`.

**Kontrolle der Ausführung.** Zusätzlich zur EU-Referenz führt SaxonJ die
eigenständigen CEN-Stufen für 2.1, 2.1.1 und 2.2 sowie die originalen
FeRD-Profil-XSLTs für 2.3 bis 2.4, 2.5.2 und 2.6.0 aus. Bei den 120
anwendbaren CEN- und 288 Profilprüfungen stimmen Anzahl der Regelausführungen,
Befunde, Kennungen, Schweregrade und Fundstellen mit JavaScript überein.
Für 2.0.1 fehlt eine separate CEN-Stufe. 2.5 und 2.5.1 verwenden die
Schematron-Quellen mit den jeweiligen Codelisten. Ihre mitgelieferten XSLTs
bilden die Korrektur nicht ab. Diese drei Ausgaben sind im Ergebnisvergleich
enthalten. Der Vergleich deckt weder sämtliche Geschäftsregeln noch
andere Profile, UBL oder den PDF-Teil ab.

### Historische XML-Prüfung

Die [lokale Einrichtung](../README.md#historische-xml-prüfung) verwendet
die deutschen FeRD-Originalarchive für 2.0.1, 2.1, 2.1.1, 2.2,
[2.3 (Factur-X 1.0.07)](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-23-deutsch),
[2.3.2 (Factur-X 1.07.2)](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-232-deutsch),
[2.3.3 (Factur-X 1.07.3)](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-233-deutsch),
[2.4 (Factur-X 1.08)](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-24-deutsch) sowie
[2.5 (Factur-X 1.09)](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-25-deutsch) mit und ohne Corrigendum 1.
Die ZIPs für [2.3](https://github.com/phax/phive-rules/blob/f2a45738546871b97dc1fd3fbb3077a9f7735602/phive-rules-zugferd/docs/2.3/ZF23_DE.zip) und [2.3.2](https://github.com/phax/phive-rules/blob/f2a45738546871b97dc1fd3fbb3077a9f7735602/phive-rules-zugferd/docs/2.3.2/ZF232_DE.zip) stammen aus dem Archiv von PHIVE.
[FeRD wählte die Nummer 2.3.2](https://www.ferd-net.de/aktuelles-veranstaltungen/aktuelles/news/neue-zugferd-version-232-veroeffentlicht) zur Angleichung an Factur-X 1.07.2.
Die Spezifikation 2.3.2 nennt auf Seite 35 die Nummer 1.07.1 als Beispiel und
1.07.2 als zweite Fassung der Prüfartefakte für 1.07. Für ZUGFeRD 2.3.1 ist
kein eigenständiges Paket belegt. Ein Aufruf mit dieser Nummer wird abgewiesen.
Für 2.4 dient die [deutsche Archivkopie bei PHIVE](https://github.com/phax/phive-rules/blob/119795c22bccc1e2e764bfd9a2c6b9af394cf065/phive-rules-zugferd/docs/2.4/ZF24_DE.zip) als Quelle.
[Der Build](../tools/build-historical.mjs) prüft vor dem Entpacken die SHA-256
jedes gewählten Archivs und vor der Installation die erzeugten Dateien. Die
[festgelegten Prüfsummen](../src/xml-validator/historical-profiles.mjs)
sind im Repository enthalten. Die Archive, abgeleitete Regeldaten und
`rules/historical/manifest.json` bleiben außerhalb von Git.

Der [Browser](../src/xml-validator/historical-browser.mjs) ermittelt die
vollständigen Ausgaben aus dem statischen Katalog oder einer lokalen
Dateiauswahl. Der Katalog liefert ausschließlich Dateinamen. Die Zuordnung
zu Profil und Version sowie die geprüften Hashwerte stammen aus dem Viewer.
Er liest nur die für den Vergleich benötigten Profilregeln und bei Bedarf
die separate CEN-Stufe. Standardmäßig startet der Vergleich bei zwei aktuellen
FeRD-Ablehnungen. Eine manuelle Auswahl oder das Ausschalten der Automatik
hat Vorrang. Beim Wechsel der Quelle verwirft er die historischen
Schemata nach Abschluss der laufenden Prüfung. Die aktuellen Regeln bleiben
im Speicher. Bei fehlenden oder beschädigten Dateien liefert die angeforderte
Prüfung `not-checked`. Ein fremdes Profil bleibt `unsupported`.
Der [Chromium-Test](../tools/test-historical-browser.mjs) vergleicht die
Berichte zur HRK-Gegenprobe für alle zehn Ausgaben mit Node. Er lässt nur
Zeitstempel und die prozessorspezifische SVRL-Serialisierung beim Vergleich aus.

Die Spezifikationen behandeln die Validierung in 2.0.1 § 4.3.4, 2.1 § 5.3.4,
2.1.1 § 5.3.5 sowie 2.2, 2.3, 2.3.2, 2.3.3, 2.4 und 2.5 jeweils in § 6.6. Für die Profilwahl gilt BT-24. Der technische
Anhang zu 2.0.1 nennt auf Seite 23 die ZUGFeRD-Kennungen mit `2p0` und
`urn:cen.eu:en16931:2017` für EN16931. Die späteren Factur-X-Kennungen
lösen keine Prüfung gegen 2.0.1 aus. Der technische Anhang
zu 2.2 nennt auf Seite 29 nur die fünf Factur-X-Kennungen. Die zusätzlichen
ZUGFeRD-2.0-Kennungen aus den älteren Tabellen fehlen auch in den Codelisten
von 2.3. Bei beiden Ausgaben bleiben sie `unsupported`. Ab 2.3.2 führen die Codelisten beide
Kennungen wieder auf. Die `2p0`-Kennungen sind als veraltet markiert
(z. B. 2.3.3, BASIC, Seite 9).
Eine Profilkennung belegt keine genaue Unterversion.
Der Vergleich prüft dieselben XML-Bytes gegen jede ausgewählte Ausgabe und
verknüpft die Ergebnisse mit ihrer SHA-256. Er macht keine Aussage zur
damaligen PDF-Einbettung. Die [versionsübergreifende Bewertung](../src/validation.js)
nutzt nur vollständige historische Prüfungen mit passender Ausgabe,
Profilkennung und Prüfsumme. Eine bestandene XSD-Prüfung allein genügt nicht.
Erforderliche FeRD- und CEN-Stufen müssen tatsächlich gelaufen sein.

| 2.5.2 und 2.6.0 | Ältere Prüfungen | XML-Urteil im Viewer und in Node | `xmlAssessment.reason` |
| --- | --- | --- | --- |
| Beide bestanden | beliebig | bestanden | `current-pass` |
| Beide abgelehnt | mindestens eine bestanden | offen | `historical-match` |
| Beide abgelehnt | keine bestanden oder Vergleich aus | Fehler nach beiden aktuellen Ausgaben | `current-fail` |
| Nur eine bestanden, andere abgelehnt | beliebig | offen | `current-different` |
| Prüfung unvollständig | beliebig | offen | `incomplete` |

Die Tabelle beschreibt den FeRD-Vergleich für BASIC, EN16931 und EXTENDED.
Die [Gesamtbewertung](../README.md#gemeinsame-gesamtbewertung) übernimmt die
Ergebnisse aus demselben XML-Dokument für Browser und Node. Ein Treffer
bei einer früheren Ausgabe hebt eine eigenständige erfolgreiche EN-Prüfung
weder auf noch bestätigt er die Hybriddatei. B2G- und PDF-Fehler bleiben
wirksam. Bei fehlenden Regeln unterscheidet der Bericht die betroffene
Einzelprüfung vom Ergebnis der tatsächlich gelaufenen Prüfungen.

Der [Regressionstest mit 22 Originalbeispielen](../tests/ferd-historical.test.mjs)
prüft diese Trennung. Beide aktuellen FeRD-Ausgaben lehnen das XML jeweils ab.
15 Beispiele bestehen ihre ursprüngliche Ausgabe, zwei weitere aus 2.2 nur
frühere Ausgaben. Fünf bestehen keine verfügbare FeRD-Ausgabe. Vier der
22 XML-Dateien bestehen unabhängig davon die europäische Prüfung, darunter
eine mit historischem FeRD-Treffer und drei ohne Treffer.

`xmlValidation` und
`xmlReleases` enthalten weiterhin die aktuellen Befunde. Der optionale
Mustang-Abgleich bezieht sich auf das aktuelle XML-Ergebnis. `historicalXml`
enthält die ausgewählten früheren Ausgaben mit ihren eigenen Warnungen
und Fehlern. `xmlAssessment.historicalPasses` nennt alle bestandenen
früheren Ausgaben in Versionsreihenfolge. Der Viewer leitet daraus weder
einen Erstellungszeitpunkt noch eine steuerliche Anerkennung ab.

1. Jeder Regelsatz enthält vier zusammengehörige XSD-Dateien. In 2.0.1
   verwenden BASIC und EN16931 gemeinsam den Regelsatz EN16931, MINIMUM
   und BASIC-WL gemeinsam den Regelsatz BASICWL_MINIMUM. EXTENDED hat
   eigene Dateien. Bei einem Schemafehler endet die Prüfung für diese Ausgabe.
2. Bis einschließlich 2.2 wertet der [JS-Prüfer](../src/xml-validator/historical.mjs)
   die originalen Schematron-Muster aus `.scmt` bzw. `.sch` mit XPath 1.0 aus. Er löst
   Codelistenverweise ausschließlich über die zum Profil gehörige
   `*_codedb.xml` auf. In 2.0.1 nennt § 4.3.4 auf Seite 20 eine gemeinsame
   Datei `zugferd_2p0.sch`. Das Originalarchiv enthält stattdessen drei
   Schematron-Dateien mit jeweils eigener Codeliste. Der Viewer verwendet
   das zum jeweiligen Schema ausgelieferte Paar.
   Zwei EXTENDED-Regeln in 2.2 benötigen XPath 2.0.
   SaxonJS wertet die unveränderten Ausdrücke für den Steuerbetrag
   (`FeRD-P2-6`) und die Summe der Positionsnettobeträge (`FeRD-P36-6`)
   aus. Unvollständige Ergebnisse lassen die Prüfung offen.
3. Das Paket 2.0.1 enthält keine zusätzliche CEN-Prüfung. Das zeigt der Viewer
   bei EN16931 an. In 2.1, 2.1.1 und 2.2 verlangt er zusätzlich das Bestehen
   der jeweiligen `EN16931-CII-validation.xslt`. 2.1 und 2.1.1 verwenden dieselbe Datei.
   In 2.2 trägt sie die Kennzeichnung `1.3.7-DRAFT` vom 27.09.2021. Die
   CEN-Ergebnisse stehen getrennt von den FeRD-Befunden im Bericht.
4. In 2.3, 2.3.2, 2.3.3 und 2.4 führt SaxonJS nach dem Profil-XSD das offizielle FeRD-XSLT
   aus. Es gibt keine separate CEN-Stufe. Der Build bindet die jeweils
   zum XSLT gehörige Codeliste lokal ein. Ein Abgleich der fünf Profile
   ergab in 2.3 dieselben 2.833 Prüfbedingungen wie in den `.sch`-Dateien,
   in 2.3.2 und 2.3.3 jeweils 2.835. Dafür wurden die Dateinamen der
   Codelisten und der Leerraum in den Ausdrücken vereinheitlicht.
   In 2.3 fehlen in den fünf XSLT-Verweisen die Versionsnummern der
   Dateien im ZIP. Der lokale Dokumentenspeicher ordnet beispielsweise
   `FACTUR-X_BASIC_codedb.xml` der geprüften `FACTUR-X_1.0.07_BASIC_codedb.xml`
   zu. Die insgesamt 130 profillokalen Listen sind in beiden Ablagen
   bytegleich. In 2.3.2 sind es 131 Listen. Hier und bei 2.3.3 unterscheiden
   sich die Dateien beider Ablagen nur bei den Zeilenumbrüchen. In 2.4 stimmen alle
   2.908 Prüfbedingungen der beiden Varianten überein. Die fünf
   Codelistenpaare sind bytegleich und enthalten zusammen 135 profillokale
   Listen mit 20.962 Einträgen. Der Bericht weist
   die SHA-256 der tatsächlich verwendeten XSLT- und Codelistendateien aus.
   Eine beschädigte Prüfsumme führt zu `not-checked`. Nach Reparatur wird
   das betroffene Paket beim nächsten Versuch neu geladen.
5. Für die beiden Juni-Ausgaben 2.5 und 2.5.1 übersetzt der
   [lokale Compiler](../tools/compile-facturx-schematron.mjs) die
   ISO-Schematron-Quellen aller fünf Profile in XSLT für SaxonJS. Das
   Verfahren ist auf die Konstrukte dieser festgelegten Archive begrenzt.
   Pro Muster kommt je XML-Knoten die erste passende Regel zur Anwendung.
   Die Regeln verwenden die 140 Codelisten neben ihren jeweiligen
   `.sch`-Dateien. Der Bericht weist die Prüfsummen dieser Quellen aus.
   Wo das Schematron keine ID enthält, verwendet der Viewer den Regelnamen
   am Anfang der Meldung oder eine lokale Kennung aus Muster, Regel und
   Position des Prüfelements, etwa `FeRD-P65-R265-2`. Bei leerer Meldung
   zeigt er den geprüften Ausdruck.

Die Laufzeit braucht weder Java noch einen externen Dienst.
Die Regressionstests für [2.0.1](../tests/historical-201.test.mjs),
[2.1 bis 2.2](../tests/historical-schematron.test.mjs),
[2.3 bis 2.4](../tests/historical-facturx.test.mjs) sowie
[2.5 und 2.5.1](../tests/historical-25-samples.test.mjs) umfassen
415 Rechnungs-PDFs und 279 einzelne XML-Dateien. Identische Beispiele in verschiedenen
Archiven zählen je Ausgabe. Die ersten vier Ergebnisspalten schließen
einander aus. Regelausführungen zählen auch Wiederholungen über mehrere
Rechnungspositionen.

| Ausgabe | Ohne Befund | Mit Warnung bestanden | Fehler | XRechnung außerhalb der FeRD-Regeln | FeRD-Regelausführungen | Codelistenabfragen | CEN-Regelausführungen |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2.0.1 | 23 | 0 | 6 | 0 | 2.737 | 540 | — |
| 2.1 | 32 | 3 | 0 | 5 | 2.904 | 621 | 2.377 |
| 2.1.1 | 31 | 3 | 0 | 4 | 2.871 | 610 | 2.281 |
| 2.2 | 31 | 0 | 2 | 4 | 2.467 | 590 | 2.524 |
| 2.3, PDF-Anhang | 17 | 0 | 2 | 4 | 1.963 | im XSLT | — |
| 2.3, separate XML | 17 | 0 | 2 | 4 | 1.963 | im XSLT | — |
| 2.3.2, PDF-Anhang | 34 | 0 | 0 | 4 | 3.480 | im XSLT | — |
| 2.3.2, separate XML | 34 | 0 | 0 | 4 | 3.480 | im XSLT | — |
| 2.3.3, PDF-Anhang | 35 | 0 | 0 | 4 | 4.176 | im XSLT | — |
| 2.3.3, separate XML | 35 | 0 | 0 | 4 | 4.176 | im XSLT | — |
| 2.4, PDF-Anhang | 49 | 1 | 1 | 4 | 7.766 | im XSLT | — |
| 2.4, separate XML | 49 | 1 | 1 | 4 | 7.766 | im XSLT | — |
| 2.5, PDF-Anhang | 50 | 2 | 3 | 4 | 8.567 | im XSLT | — |
| 2.5, separate XML | 52 | 2 | 3 | 4 | 9.423 | im XSLT | — |
| 2.5.1, PDF-Anhang | 53 | 2 | 0 | 4 | 8.567 | im XSLT | — |
| 2.5.1, separate XML | 55 | 2 | 0 | 4 | 9.423 | im XSLT | — |

Bis einschließlich 2.2 wurden die FeRD-Ausführungen und Befunde mit einer
unabhängigen ISO-Schematron-Auswertung verglichen. Die CEN-Ergebnisse wurden für
alle 67 EN16931-Muster aus 2.1 bis 2.2 mit Saxon-HE gegengeprüft. In 2.1.1 deklarieren die
beiden PDFs aus dem Ordner BASIC WL das Profil BASIC. Für BASIC-WL
prüft der Test deshalb zusätzlich ein korrekt gekennzeichnetes Muster aus
2.1 mit den Regelständen 2.1 und 2.1.1. Die XRechnungen aus diesen beiden
Archiven tragen die Kennung 1.2, die vier im 2.2-Archiv die Kennung 2.1.

**Originalmuster in 2.3 und 2.3.2.** Bei allen 23 bzw. 38 Paaren stimmen
die separaten und die aus den PDFs extrahierten XML-Dateien bytegenau
überein. Darunter sind je vier XRechnungen 3.0. Bei allen 106 XML-Dateien
der fünf FeRD-Profile bestätigen libxml2 und Saxon-HE 12.9 die Ergebnisse.

- In 2.3 scheitern `EXTENDED_InnergemeinschLieferungMehrereBestellungen`
  und `EXTENDED_Projektabschlussrechnung` an `BR-FXEXT-CO-11` und
  `BR-FXEXT-CO-12`. Ohne Zu- und Abschläge dürfen BT-107 und BT-108
  fehlen (Anhang EXTENDED, Seiten 31, 179 und 201). Das Schematron
  bindet die optionale Summe in einer `for`-Schleife. Fehlt sie, wird die
  Ausnahme im `return` nie ausgewertet. Ab 2.3.2 steht sie vor der Schleife.
  Der Viewer behält beide historischen Fehler bei und erklärt die Ursache
  im Bericht, wenn keine Zuschläge, Abschläge oder Logistikkosten vorliegen.
  Eine ausdrücklich falsche Summe erhält diesen Hinweis nicht.
- Bei BT-131 übersieht 2.3 die dritte Nachkommastelle in `100.000`.
  Ab 2.3.2 erreicht `BR-DEC-23` die Positionssumme und meldet den Fehler.
  Ein unbekannter Artikelmerkmalscode wie `FREEFORM` ergibt in 2.3
  einen Fehler, in 2.3.2 eine Warnung nach `BR-FXEXT-04`.
- Die Währungslisten unterscheiden die Ausgaben unabhängig von BT-24.
  HRK entfällt mit 2.3.2, ZWG kommt hinzu. CUC entfällt mit 2.3.3.
  In 2.3 enthält nur EXTENDED technische IDs für die Assertionen.
  Ohne ID verwendet der Viewer den Regelcode in eckigen Klammern
  oder `SCHEMATRON` zusammen mit Originalmeldung und Fundstelle.

**Originalmuster in 2.3.3.** Die XSD-Prüfung mit libxml2 und die originale
XSLT-Ausführung mit Saxon-HE 12.9 bestätigen die Ergebnisse für alle 70
FeRD-XMLs. Bei `EXTENDED_Projektabschlussrechnung` und `XRECHNUNG_Einfach`
unterscheiden sich die XML-Bytes der beiden Lieferformen durch Zeilenumbrüche
bzw. den Leerraum im öffnenden Tag des Wurzelelements. Die vier XRechnungen (einmal 2.1,
dreimal 3.0) bleiben in diesem historischen Vergleich ohne Profilprüfung.
Das entspricht dem Umfang von § 6.6, Seiten 35–37. Die separaten KoSIT-Szenarien
für XRechnung 2.1 und 3.0 bleiben davon unabhängig.

**Originalmuster in 2.4.** Die 55 Rechnungs-PDFs und 55 separaten XMLs
liefern paarweise dieselben Ergebnisse. Die XML-Bytes unterscheiden sich
bei allen Paaren. Beide Lieferformen werden separat geprüft. Die vier
XRechnungen je Satz tragen einmal die Kennung 2.1 und dreimal 3.0.
Bei allen 51 FeRD-Mustern je Satz stimmen Profil-XSD, Schematron-Befunde
und Anzahl der Regelausführungen mit libxml2 und Saxon-HE 12.9 überein.

- `EN16931_OEPNV` besteht mit drei Warnungen `PEPPOL-EN16931-R008`
  (`FX-SCH-A-000372`). Zwei Adresszeilen und die BIC sind leer.
- Im Kaffee-Bundle (EXTENDED, Beispiel 4) scheitern die Gruppen 1 und 1.3
  an `BR-S-05` (`FX-SCH-A-000250`). Bei Kategorie `S` verlangt die Regel
  einen positiven Steuersatz. Beide Gruppen geben 0,00 Prozent an.
  Das Fachkapitel auf S. 70–72 nimmt Gruppen von der Steuerberechnung
  aus. Die Regel prüft aber auch deren Steuerangaben, wenn sie vorhanden sind.
  Ohne die beiden optionalen Steuerblöcke besteht die Gegenprobe mit
  unveränderten Einzelpositionen. Der positive Prüfbericht im Archiv
  nennt 2.3.x bzw. Factur-X 1.07.x. Der Viewer behält beide Fehler bei.

Die [Gegenproben für 2.4](../tests/historical-24.test.mjs) prüfen unter anderem
neue Rechnungstypen, die Währung `CNH`, die Kennung `0244` und die
Lieferangaben nach `BR-FX-EN-04`. Für EXTENDED zeigen sie drei Besonderheiten
der ausgelieferten Regeln bei Unterpositionen (BT-X-8).

- `BR-FXEXT-08` prüft alle Gruppensummen in jedem Positionskontext. Eine
  falsche Gruppensumme im Hardware-Beispiel ergibt sechs Befunde. Der
  Vergleich verwendet Gleitkommazahlen und kann selbst 0,10 + 0,20 gegen
  0,30 beanstanden.
- `BR-FXEXT-CO-10` summiert reguläre Positionen, zählt für die Toleranz
  aber auch die beiden Gruppen mit. Im Hardware-Beispiel sind dadurch
  sechs Cent zulässig, bei `BR-FXEXT-CO-13` nur vier. Der technische Anhang
  auf S. 219 beschränkt beide Regeln auf reguläre Positionen.
- Die ID `FX-SCH-A-000374` steht sowohl für `BR-FXEXT-06` als auch für
  `BR-FXEXT-CO-15`. Für die Zuordnung sind Meldung und Fundstelle relevant.

**ZUGFeRD 2.5 und Corrigendum 1.** Beide deutschen Archive heißen
`ZF25_DE.zip`. PHIVE archiviert die [Erstfassung vom 10.06.2026](https://github.com/phax/phive-rules/blob/977639738d3751b043e44450cbaaa36cc54aab62/phive-rules-zugferd/docs/2.5/ZF25_DE.zip)
und die [Korrektur vom 11.06.2026](https://github.com/phax/phive-rules/blob/53e0f3c94fc369f89986429ff45ef313adc862b3/phive-rules-zugferd/docs/2.5/ZF25_DE.zip)
getrennt in der Versionshistorie. Die Änderungstabelle der
[Ausgabe 2.5.2](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)
führt diese Korrektur auf S. 9 als Factur-X 1.09.1. Dafür verwendet der
Viewer den Schlüssel `2.5.1`. Im [FeRD-Archiv](https://www.ferd-net.de/standards/zugferd-versionsarchiv)
gibt es keinen eigenen Eintrag unter dieser Nummer.

Die Korrektur ändert 28 XPath-Prüfbedingungen in
`Factur-X_1.09_EXTENDED.sch`. Alle fünf vorkompilierten XSLT-Dateien sind
in den beiden ZIPs bytegleich. Sie würden die Korrektur übergehen.
Außerdem unterscheidet sich die EXTENDED-Codeliste im XSLT-Verzeichnis
von derjenigen, auf die die Quelle verweist. Beide Ausgaben werden deshalb
aus den jeweils 2.978 originalen Schematron-Prüfbedingungen aufgebaut.

Ein Beispiel aus den [gezielten Gegenproben](../tests/historical-25.test.mjs)
besteht aus einer Gruppe zu 100 Euro und ihrer einzigen Detailposition zu
100 Euro. In der Erstfassung rechnet `BR-FXEXT-S08b` die Gruppe in die
Steuerbasis ein zweites Mal ein. Die Korrektur zählt reguläre Positionen
und `DETAIL`, lässt `GROUP` und `INFORMATION` aus und prüft die Zwischensumme
weiterhin über `BR-FXEXT-08`.

- Für X02, X17 und X20 entfallen dadurch der Fehler `BR-FXEXT-S08b`
  und die Warnungen `BR-FXEXT-S-08ini` und `BR-FXEXT-S-08rev`.
  Die unterschiedliche Schreibweise steht so in der Quelle.
- X10 und X15 bestehen in beiden Ausgaben mit der Warnung `BR-FXEXT-E-08rev`.
- Pro Archiv gibt es 61 einzelne XML-Dateien und 59 Rechnungs-PDFs.
  E04 und E14 liegen nur als Dateien mit der Endung `.XML` vor. Die vier
  XRechnungen je Lieferform haben kein Prüfprofil in diesen Paketen.
- Bei allen Originalen stimmen die Ergebnisse mit einer unabhängigen
  Übersetzung über das ISO-Schematron-Skeleton und Saxon-HE 12.9 überein.
  Bei einer synthetischen Änderung von BT-131 und BT-106 um je einen Cent meldet Saxon-HE
  in beiden Juni-Ausgaben `BR-FXEXT-CO-13`. Der Viewer akzeptiert die
  inklusive Grenze nach dem technischen Anhang EXTENDED auf S. 220.

**Rundung und Warnungen in 2.3 bis 2.4.** Für 2.3 und 2.3.2 gilt im
technischen Anhang EXTENDED auf Seite 201 eine inklusive Toleranz.
Die Rundungsproben für 2.3 setzen BT-107 und BT-108 ausdrücklich auf null,
damit die Regeln für fehlende Summen das Ergebnis nicht beeinflussen.
Seite 208 im technischen Anhang EXTENDED zu 2.3.3 nennt für `BR-FXEXT-CO-10` und `BR-FXEXT-CO-13` inklusive
Toleranzgrenzen. Die Seite trägt noch die Kopfzeile 2.3.2. Die ausführbaren
1.07.3-Regeln bestätigen das Kleiner-gleich-Zeichen. Für 2.4 steht dieselbe
inklusive Grenze auf S. 219 des Anhangs EXTENDED. Die
[Compileranpassung](../tools/compiler-input.mjs) vermeidet den SaxonJS-Typfehler
`XPTY0004` bei den beiden Summen. Sie ersetzt in der Compilerkopie vier
Faktoren `xs:decimal(100)` durch `100`. Der Steuervergleich bleibt unverändert.

Je Ausgabe liefern 48 von 52 EXTENDED-Gegenproben dieselben Befunde wie Saxon-HE.
Die übrigen vier ändern bei einer Position BT-131 von 100,00 auf 99,99
oder 100,01, jeweils mit und ohne ungültigen Artikelmerkmalscode. Der Viewer
akzeptiert die erlaubte Differenz von genau einem Cent. Bei Saxon-HE 12.9
wird die Gleitkommasumme erst nach der Rundung in eine Dezimalzahl konvertiert.
Dort liegt der Abstand minimal über 0,01 und beide Summenregeln schlagen an.
Zwei Cent führen in beiden Laufzeiten zu Fehlern. Ab 2.3.2 bleibt ein unbekannter Attributcode
als `FX-SCH-A-000345` (`BR-FXEXT-04`) eine Warnung, auch zusammen
mit Fehlern. Die Tests prüfen außerdem unter anderem die historischen
Währungscodes SLE, HRK, BGN und XCG sowie beide Vorkommen einer falschen
elektronischen Adresskennung.

**Originalmuster in 2.0.1.** Alle 29 PDFs des [Oktober-Pakets](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-201)
sind bytegleich mit den Mustern vom März 2019. Die korrigierten Regeln
führen zu sechs Ablehnungen. Die Tests erwarten diese Befunde und prüfen
separat, welche Änderungen sie beheben.

- Bei `1_Teilrechnung`, `Rabatte` und `Rechnungskorrektur` in EN16931
  beanstandet `FeRD-P1192-1` das Feld `Reason` am Bruttopreisabschlag.
  Korrektur Nr. 3 streicht es bis einschließlich EN16931. Das Entfernen
  allein lässt die drei XML-Dateien die Regeln von 2.0.1 bestehen.
- Bei `Rechnungskorrektur` und `Warenrechnung` in EXTENDED scheitern
  acht `PackageQuantity/@unitCode` an `FeRD-P2720-1`. Mit dem Präfix `X`
  für `BO`, `CT`, `BC` und `PX` bestehen beide Gegenproben.
- Das MINIMUM-Beispiel enthält kein `ApplicableTradeTax`. Das gemeinsame
  Schema verlangt dieses Element, obwohl der technische Anhang auf
  Seite 106 die Spalte MINIMUM dort leer lässt. Mit ergänzter Steuergruppe
  verlangt das Schematron außerdem eine Fälligkeit oder Zahlungsbedingungen
  (`FeRD-P56-23`). Die ergänzte Gegenprobe besteht auch mit der Kennung
  für BASIC-WL. Das Archiv liefert dafür kein eigenes Muster.

**Summenprüfung in 2.0.1.** `FeRD-P36-7` vergleicht Gleitkommazahlen
in XPath 1.0 direkt. Bei 201,48 minus 7,05 ergibt das einen Befund für
die korrekte Nettosumme 194,43. Der Viewer behält den Fehler der Originalregel
bei und erläutert die Abweichung, wenn eine unabhängige Dezimalrechnung
die Summe exakt bestätigt. Die Gegenprobe mit 194,42 erhält keinen
solchen Hinweis. [Vergleichbarer Fall in ZUV](https://github.com/ZUGFeRD/ZUV/issues/22)

**Preisabschlag in 2.1 und 2.1.1.** Bei `1_Teilrechnung`, `Rabatte` und
`Rechnungskorrektur` im Profil EN16931 markiert das Schematron
`GrossPriceProductTradePrice/AppliedTradeAllowanceCharge/ChargeIndicator`
mit `report test="true()"` als unbenutzt. Der technische Anhang erlaubt
auf Seite 35 ausdrücklich `false` für einen Abschlag. Die Originalregel
enthält weder eine ID noch einen Schweregrad. Der Viewer behält den
Originalbefund bei und bewertet ausschließlich diesen Treffer bei `false`
oder `0` als Warnung. `FeRD-P1181-1` bezeichnet die Position im Original
(Muster 1181, erste Prüfung). Ein Zuschlag oder andere Fehler führen
weiterhin zur Ablehnung. In 2.2 besteht diese Beanstandung nicht mehr.

**Elektronische Käuferadresse in 2.2.** Die Muster `EN16931_ElektronischeAdresse`
und `EN16931_RechnungsUebertragung` verwenden `schemeID="9958"` für BT-49.
FeRD-Liste 12 enthält die Kennung, die mitgelieferte CEN-Liste für
`BR-CL-25` dagegen nicht. Der Viewer erhält die ausdrückliche CEN-Einstufung
`fatal` als Fehler. Bei der Gegenprobe mit `0088` bestehen beide Stufen.
Mit `XX` scheitern beide. Die Archivhinweise der AWV bezeichnen die
historischen Codelisten und Prüfregeln als veraltet.

**Grenze der Profilprüfung.** Die „Known Issues“ zu 2.1 und 2.1.1 nennen auf
Seite 3 in Abschnitt 2 für MINIMUM und BASIC-WL in Deutschland den Typcode
`751` (Buchungshilfe). Eine Gegenprobe mit zwei deutschen Parteien und
`380` löst in beiden Ausgaben bei MINIMUM einen Fehler aus, bei BASIC-WL
bleibt das Schematron ohne Befund. Der historische Vergleich ersetzt daher
weder die nationale Profilprüfung noch das aktuelle Gesamturteil.

**Unterschied der Regelstände.** Bei EN16931 und EXTENDED prüft eine
Regel zu `ram:ClassCode` in 2.0.1, 2.1 und 2.2 den Produktcode selbst gegen die Liste
der Klassifikationssysteme. In 2.1.1 prüft sie `@listID`. Ein numerischer
Produktcode mit `listID="TST"` führt dadurch in 2.0.1, 2.1 und 2.2 zu diesem Befund.
Die [Gegenproben](../tests/historical-vectors.mjs) prüfen auch den
umgekehrten Fall, unbekannte Einheiten und unzulässige Attribute.

#### Vergleich mit beiden heutigen Regelständen

`npm run test:ferd:historical` führt zusätzlich den
[Vergleich der eingebetteten XMLs mit heutigen Regelständen](../tests/ferd-historical.test.mjs)
für 2.0.1 bis 2.2 aus. Der [Test für 2.3 bis 2.4](../tests/historical-facturx.test.mjs)
prüft zusätzlich beide Lieferformen gegen beide heutigen Ausgaben. Bei
2.5 und 2.5.1 teilen sich die Archive den unveränderten Beispielsatz.
Für BASIC, EN16931 und EXTENDED sind die eingebetteten und separaten XMLs
bytegleich. Die Tabelle zählt nur die eingebetteten XMLs dieser drei Profile.

| Archiv | Damaliges Profil-XSD bestanden | Heute beide bestanden | Heute beide mit Fehler | Nur 2.6.0 bestanden | Separat mit KoSIT geprüft |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2.0.1 | 28 | 18 | 9 | 1 | 0 |
| 2.1 | 34 | 26 | 5 | 0 | 3 |
| 2.1.1 | 30 | 26 | 4 | 0 | 0 |
| 2.2 | 30 | 26 | 4 | 0 | 0 |
| 2.3 | 16 | 16 | 0 | 0 | 0 |
| 2.3.2 | 31 | 31 | 0 | 0 | 0 |
| 2.3.3 | 31 | 31 | 0 | 0 | 0 |
| 2.4 | 47 | 46 | 1 | 0 | 0 |
| 2.5 | 51 | 51 | 0 | 0 | 0 |
| 2.5.1 | 51 | 51 | 0 | 0 | 0 |

In der Betriebskostenabrechnung aus 2.0.1 löst `ReferenceTypeCode`
in 2.5.2 einen Fehler und in 2.6.0 die Warnung `FX-SCH-R-001782` aus.
Bei den drei Preisabschlägen aus 2.0.1 verlangen beide heutigen Schemata
bereits vor `ActualAmount` das Element `ChargeIndicator`.

Drei in 2.1 unter EN16931 abgelegte XRechnungen bestehen das dortige
Basisschema und die eigenständige KoSIT-Prüfung für XRechnung 1.2.2.
Das Elektron-Muster enthält dabei die Warnungen `BR-DE-17` und `BR-DE-19`.

Eine weitere Gegenprobe zeigt die Bedeutung des jeweiligen KoSIT-Szenarios.
Im FeRD-Paket 2.1.1 enthält `zugferd_2p1_XRECHNUNG_Elektron.pdf` den
Rechnungstyp 877. Die eingebettete XRechnung 1.2 scheitert an `BR-CL-01`
und enthält eine IBAN-Warnung. Im FeRD-Paket 2.2 verwendet das entsprechende
Muster XRechnung 2.1. Die Konfiguration von 2021 stuft `BR-CL-01` beim
gleichen Code auf einen Hinweis herab. Der [Java-Abgleich](../tests/kosit-historical-reference.test.mjs)
prüft beide Einstufungen mit den unveränderten Konfigurationen.

Bei 22 der 122 Archiveinträge aus 2.0.1 bis 2.2 lehnen beide aktuellen
Regelstände die XML ab, unter anderem wegen `schemeID` und `ReasonCode`.
Der Regressionstest prüft diese 22 XMLs zusätzlich gegen das jeweilige
Herkunftsarchiv und vergleicht das Viewer-Ergebnis mit der Node-Funktion.
Gezählt wird je Archiv, auch wenn ein Muster in mehreren Ausgaben vorkommt.

| Herkunft | Ursprüngliche XML-Prüfung bestanden, Urteil offen | Auch ursprünglich abgelehnt, Urteil Fehler |
| --- | ---: | ---: |
| 2.0.1 | 4 | 5 |
| 2.1 | 5 | 0 |
| 2.1.1 | 4 | 0 |
| 2.2 | 2 | 2 |
| **Summe** | **15** | **7** |

Die Tabelle betrachtet jeweils nur die XML und den Vergleich mit genau
einer historischen Ausgabe. Beispielsweise besteht `ElektronischeAdresse`
aus 2.1 die damalige FeRD- und CEN-Prüfung. 2.5.2 und 2.6.0 melden
`FX-SCH-A-000571`. Beim gleichnamigen Muster aus 2.2 meldet bereits
die damalige CEN-Prüfung `BR-CL-25`.

Ist der Vergleich mit allen zehn historischen Ausgaben aktiv, ändert sich
das Ergebnis für zwei weitere Rechnungen. Die beiden 2.2-Muster `ElektronischeAdresse` und
`RechnungsUebertragung` bestehen 2.0.1, 2.1 und 2.1.1. Ihr 2.2-Fehler
bleibt sichtbar. Die fünf abgelehnten 2.0.1-Muster bestehen keine der
zehn Ausgaben. Damit bleiben beim vollständigen Vergleich **17 XML-Urteile
offen und fünf negativ**. Für keines dieser 22 XMLs entsteht ein positives
Gesamturteil.

Die beiden in 2.3 abgelehnten EXTENDED-Muster bestehen heute beide Prüfungen.
Bei sechs EN16931-Mustern aus 2.3.2 warnen beide aktuellen Regelstände
wegen leerer Elemente (`PEPPOL-EN16931-R008`).

Das Kaffee-Bundle aus 2.4 scheitert auch in 2.5.2 und 2.6.0 jeweils zweimal an `BR-S-05`.
Mehrere Ausgaben verwenden dieselbe Kennung in BT-24. Für jede Ausgabe
muss der Bericht den tatsächlich ausgeführten Regelstand ausweisen.
Ein nicht geprüfter Regelstand bleibt offen.

Der technische Anhang von März 2019 verwendet auf PDF-Seite 22 bei BASIC in
BT-24 den Abschnitt `urn:cen.eu:EN16931:2017`. Die Musterrechnung
`zugferd_2p0_BASIC_Einfach.pdf` desselben Pakets verwendet `urn:cen.eu:en16931:2017`
und ihr XML besteht die heutige BASIC-Prüfung. Der synthetische Fall in
`tests/profile-cases.mjs` erwartet für die Großschreibung `PROFILE-UNSUPPORTED`.
Die Codeliste aus dem März-Paket führt außerdem die Mengeneinheit `43`.
In 2.0.1 ist die Schreibweise von BT-24 korrigiert und `FeRD-P1251-1`
beanstandet bei EN16931 die Einheit `43`. Die Gegenprobe `X43` besteht.
Die Vergleichsfälle in `tests/xml-cases.mjs` prüfen, dass der aktuelle
EN16931-Regelstand `43` mit `FX-SCH-A-000613` beanstandet und `X43` akzeptiert.
Die genaue Ausgabe eines Belegs braucht eigene Nachweise.
[FeRD zu den Korrekturen in 2.0.1](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-201) ·
[Historisches FeRD-Paket im WISAG-Archiv](https://rechnungseingang.wisag.de/dokumentenarchiv)

**Abnahme je Erweiterung.** Die Referenzmatrix deckt jede freigegebene
Kombination aus Ausgabe, Profil und PDF/A-Stufe ab. Die Prüfung erhält
eigene Positivfälle und eindeutige negative Fälle für XML, Einbettung und
Container. Die technische Bestätigung weist genau diese Kombination aus.
