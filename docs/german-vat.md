# Umsatzsteuerangaben in deutschen Rechnungen

Stand 24.12.2026. **Umsatzsteuer · Deutschland** zeigt, welche Angaben der
Viewer im strukturierten CII- oder UBL-Datensatz belegen kann. Auch bei einer
PDF-Datei ist dafür nur das extrahierte Rechnungs-XML maßgeblich. Eine
Sichtprüfung kann zusätzliche Informationen liefern. Der Viewer interpretiert
weder Bildseiten noch angehängte Leistungsverzeichnisse als XML-Felder.

## Zwei unabhängige Ergebnisse

Eine Regelrechnung über 1.190 EUR kann technisch bestehen und dennoch kein
strukturiertes Leistungsdatum und keinen Leistungszeitraum enthalten. Der
Viewer zeigt dann eine Lücke beim Leistungszeitpunkt. Umgekehrt kann eine
fehlende Käuferreferenz (BT-10) die technische B2G-Prüfung scheitern lassen,
ohne den Umsatzsteuerbefund zu verändern. Auch ein Fehler bei einem PDF-Anhang
ändert die gefundenen XML-Angaben nicht. Ob ein Formatfehler, ein Fehler in
einer Geschäftsregel oder ein Fehler bei den Pflichtangaben vorliegt, muss
getrennt beurteilt werden. Siehe [BMF vom 15.10.2026, Rn. 22–23](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.pdf?__blob=publicationFile#page=6).

Der Viewer startet die Prüfung automatisch bei eindeutigem Verkäufer- und
Käuferland DE/DE (BT-40 und BT-55). Der Schalter für die deutsche Anwendung
aktiviert sie auch bei fehlenden Angaben oder Auslandsbezug. Er wirkt bei
PDFs zusätzlich auf die bereits vorhandenen deutschen Hybridregeln. Das
Länderpaar allein belegt weder Ansässigkeit noch Leistungsort, B2B-Geschäft
oder die Pflicht zur Ausstellung einer E-Rechnung.

| Befund | Bedeutung |
| --- | --- |
| `present` | Im erwarteten XML-Feld steht eine verwertbare Angabe. Ob sie sachlich richtig ist, bleibt zu klären. |
| `missing` | Die Angabe für eine Regelrechnung fehlt oder lässt sich nicht eindeutig belegen. Dazu zählen z. B. ungültige Kalendertage. |
| `review` | Der Geschäftsvorgang, eine mögliche Ausnahme, eine unvollständige Angabe oder zusätzliche Unterlagen erfordern eine fachliche Prüfung. |
| `not-assessed` | Die deutsche Anwendung ist offen, die XML-Struktur ist nicht eindeutig auswertbar oder ein Prüflimit wurde erreicht. |

Der Gesamtbefund lautet bei mindestens einer Lücke `missing`, sonst
`review`. Bei `not-assessed` enthält der Bericht den Grund und keine
Einzelbefunde. Eine Bestätigung der steuerlichen Ordnungsmäßigkeit oder des
[Vorsteuerabzugs nach § 15 UStG](https://www.gesetze-im-internet.de/ustg_1980/__15.html)
ist aus der Datei allein nicht möglich.

## Umfang und Grenzen

Die Zuordnung folgt [§ 14 UStG](https://www.gesetze-im-internet.de/ustg_1980/__14.html),
[§ 14a UStG](https://www.gesetze-im-internet.de/ustg_1980/__14a.html) und der
[KoSIT-/FeRD-Tabelle zu den Pflichtangaben](https://xeinkauf.de/xrechnung/ustg/).
BT bezeichnet ein einzelnes Datenfeld, BG eine Gruppe von Feldern. Es gilt
ein gemeinsamer fachlicher Prüfstand für alle unterstützten CII- und UBL-Dokumente.
Die Wahl eines historischen Schematrons simuliert keine frühere Rechtslage.

| Gegenstand | Auswertung | Fachlich offen |
| --- | --- | --- |
| Parteien | Namen und Anschriften (BT-27, BG-5, BT-44, BG-8), Verkäufer-Steuernummer oder USt-IdNr. (BT-32 oder BT-31) | Identität, Zustellbarkeit, tatsächliche Rollen und Gültigkeit der Nummern |
| Rechnungsdaten | Eindeutige Nummer im Beleg und Kalenderdatum (BT-1, BT-2) | Einmalige Vergabe im Nummernkreis und tatsächliche Ausstellung |
| Leistung | Menge, Einheit, Bezeichnung oder Beschreibung pro Position (BT-129/130, BT-153/154). Zugeordnete Gruppenüberschriften werden ausgelassen. | Aussagekraft, tatsächliche Leistung, Sonderfälle bei Bau- und Bruttopreisrechnungen |
| Zeitpunkt | BT-72, vollständiger Zeitraum BT-73/74 oder vollständige Zeiträume je Position BT-134/135. Einseitige Zeiträume bleiben offen. | Zeitpunkt der Leistung oder Vereinnahmung, Dauerleistungen und abweichende Abrechnungszeiträume |
| Beträge | Währung, Brutto, Netto und Aufteilung nach Kategorien (BT-5, BT-112, BT-109, BT-116/118). Bei S und Z auch Satz und Steuerbeträge (BT-119, BT-117, BT-110). | Vertrag, vereinbarte Minderungen, Umrechnung, richtiger Steuersatz und Rundung. Die rechnerischen Profilregeln bleiben Teil des technischen Ergebnisses. |
| Sonderfälle | Hinweise auf Steuerbefreiung, Reverse Charge und USt-IdNr. beider Parteien in ausgewählten Fällen. Hinweise auf widersprüchlichen Steuerausweis. | Befreiungstatbestand, Steuerschuld, innergemeinschaftliche Lieferung, weitere Sprachfassungen und besondere Hinweispflichten |
| Rechnungsart | Typcodes für Gutschriftverfahren, Anzahlungen, Berichtigungen und Endrechnungen sowie Vorauszahlungen in BT-113 | Vereinbarung, tatsächlicher Zahlungseingang, Abzug von Teilentgelten und Steuer, Abgleich mit den Ursprungsbelegen |

Das Ausstellungsdatum und ein Gleichlautvermerk im Freitext ersetzen in
dieser Prüfung das strukturierte Leistungsdatum nicht. Ein passender Typcode
kann das Gutschriftverfahren kennzeichnen. Eine kaufmännische Gutschrift
allein belegt es nicht. Siehe [UStAE 14.5 Abs. 16 und 24 in der Fassung vom 15.10.2025](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-10-15-einfuehrung-obligatorische-e-rechnung.pdf?__blob=publicationFile&v=5)
und [§ 31 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__31.html).

### Erleichterungen und Einzelfallprüfung

- Für [Kleinbetragsrechnungen nach § 33 UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__33.html)
  zählt der Gesamtbetrag einschließlich Steuer bis 250 EUR. Der offene
  Zahlbetrag BT-115 bleibt dafür außer Betracht. Die automatische Erkennung
  ist auf nichtnegative EUR-Beträge beschränkt. Bei Kategorie K oder AE
  wird die Erleichterung nicht vorgeschlagen. Die gesetzlichen Ausnahmen
  nach §§ 3c, 6a und 13b UStG sind immer zu klären.
- Ein Hinweis auf [Kleinunternehmer nach § 34a UStDV](https://www.gesetze-im-internet.de/ustdv_1980/__34a.html)
  kann bei ausschließlich steuerbefreiten Gruppen E ohne erkennbaren
  Steuerausweis einzelne Lücken zur manuellen Prüfung stellen. Die
  Texterkennung ist ein Indiz. Sie prüft weder den Unternehmerstatus noch
  sämtliche Formulierungen und Identifikationsnummern.
- MINIMUM und BASIC-WL erfüllen die deutsche E-Rechnungspflicht nicht.
  Ob eine sonstige Rechnung zulässig ist, hängt vom Einzelfall ab.
  Quelle ist die [BMF-FAQ, Frage 7](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html).
- Die befristete Behandlung von Endrechnungen bis 30.06.2030 und bestimmten
  Bruttopreisrechnungen bis 31.12.2027 kann eine ausdrücklich referenzierte
  Anlage einbeziehen. Der Viewer entscheidet nicht über deren Inhalt oder
  die Anwendbarkeit der Erleichterung. Bei Berichtigungen sind die frühere
  Rechnung und ihre Änderungen gemeinsam zu lesen. Siehe [BMF vom 15.10.2026, Rn. 3–4, 10–14 und 19–21](https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2026-10-15-obligatorische-elektronische-rechnung.html).

## CII und UBL

Die XML-Pfade sind je Syntax getrennt. Die Bewertung verwendet dieselben
fachlichen Regeln. Bei UBL unterscheidet der Viewer Rechnungspositionen
(`InvoiceLine`, `InvoicedQuantity`) und Gutschriftspositionen
(`CreditNoteLine`, `CreditedQuantity`). Für BT-31 und BT-48 zählt nur eine
eindeutige USt-IdNr. in der Steuerregistrierung der jeweiligen Partei.
Der UBL-Steuerbetrag in Rechnungswährung muss zur Aufschlüsselung gehören.
Eine zweite Steuerwährung liefert keinen Ersatzwert.

Äquivalente Dokumente aus dem KoSIT-Testpaket werden paarweise verglichen.
Die Prüfung der Pflichtangaben ist unabhängig von der technischen Freigabe
des Profils. Auch bei einer unbekannten Profilkennung können Angaben aus
den erkannten XML-Feldern sichtbar sein.

## Schnittstelle und Nachvollziehbarkeit

```js
import { assessGermanVat } from './src/xml-validator/node.mjs';

const germanVat = await assessGermanVat(xmlBytes, { germanApplication: false });
```

Der Browser exportiert dieselbe Funktion aus `dist/xml-validator.mjs`.
Im JSON-Bericht steht `germanVat` neben den technischen Ergebnissen.
`sourceSha256` in diesem Objekt entspricht `xmlSha256`, bei einer PDF also
dem Hash des XML-Anhangs. `rulesAsOf` nennt den fachlichen Stand.
`scope` unterscheidet `domestic`, `selected` und `undetermined`.
Jeder Einzelbefund nennt Kennung, Status, betroffene Felder, Rechtsgrundlage
und Erläuterung. Es werden keine zusätzlichen Rechnungswerte kopiert.

Die Funktion akzeptiert dieselben XML-Eingaben wie der technische Validator
(1 Byte bis 5 MiB). Sie lädt keine Regeldateien oder externen Inhalte.
Über 5.000 Positionen oder 256 Steuergruppen bleibt die Prüfung offen.
Die technischen Ergebnisse einschließlich historischem Vergleich, PDF/A und
Kompatibilitätsmodus bleiben unabhängig.

`npm test` deckt die gezielten Gegenproben ab. `npm run test:ferd:all`
prüft zusätzlich die Befunde für die 61 und 65 eigenständigen XML-Dateien
der deutschen Beispielpakete 2.5.2 und 2.6.0. Die erwarteten Befunde sind
Projekttests und keine steuerrechtlichen Urteile der Herausgeber.
