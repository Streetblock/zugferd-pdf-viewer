# ZUGFeRD Viewer

Der Viewer liest Rechnungs-XML aus PDF-Anhängen oder XML-Dateien und prüft
**ZUGFeRD 2.5.2 und 2.6.0 parallel im Browser**. Für BASIC, EN16931 und
EXTENDED zeigt er beide XML-Ergebnisse an. Für eigenständige Rechnungen in
CII und UBL sowie UBL-Gutschriften gibt es die
[europäische Prüfung nach EN 16931](#eigenständige-en-16931-prüfung).
**XRechnung CIUS** prüft er
in den Versionen **1.1, 1.2, 2.0, 2.1, 2.2, 2.3 und 3.0** als CII sowie als
eigenständige UBL-Rechnung oder UBL-Gutschrift mit den passenden KoSIT-Regeln.
Für [XRechnung Extension](#xrechnung-extension) und [XRechnung CVD 0.9](#xrechnung-cvd-09)
wendet der Viewer die jeweiligen KoSIT-Szenarien an.
Browser und Node verwenden für die [Gesamtbewertung](#javascript-api)
denselben Aufruf `validateInvoice`. Die Laufzeit benötigt **kein Java und keinen
Validierungsserver**. KoSIT, Mustangproject und veraPDF dienen als optionale
Vergleichswerkzeuge in der Entwicklung.

Im Mittelpunkt stehen die lokale Prüfung nach EN 16931 und den jeweiligen
Profilregeln und ein nachvollziehbarer Prüfbericht. Als Erweiterung ist eine
druckbare Sichtkopie aus der Rechnungs-XML vorgesehen. Sie soll als erzeugte
Ansicht erkennbar bleiben und sich vom Original-PDF unterscheiden.
Ein Rechnungspostfach und die Archivierung sind derzeit außerhalb des
Projektumfangs.

## Starten

Der Viewer läuft auf einer statischen HTTPS-Seite auch in einem Unterverzeichnis.
Für den lokalen Entwicklungsserver, die Regelaufbereitung und die Tests
benötigt man Node >=22.22.3.

```powershell
npm ci
npm start
```

Dann http://127.0.0.1:8765 öffnen. Für eine statische Bereitstellung gehören
`index.html`, `app.js`, `style.css`, die Browsermodule in `src/`, `dist/`,
die mitgelieferten `rules/` und `vendor/` zur Anwendung. Die optionalen
historischen Regeldaten sind separat zu behandeln. `file://` wird für die
Prüfung nicht unterstützt.

Die Dateiauswahl liest Rechnungen lokal. Der normale Server liefert nur Dateien;
`/api/validate` ist deaktiviert. Die XML-Engine verwendet die mitgelieferten oder lokal ausgewählten
Regeln und Codelisten. PDF.js und sein Worker werden lokal mitgeliefert.
Styles und Symbole liegen ebenfalls lokal vor. Beim Öffnen und Prüfen einer
Rechnung lädt der Viewer keine Ressourcen von fremden Servern. Die externen
Links im Fußbereich öffnen sich erst nach einem Klick.

## Kaufmännische Plausibilität

Der Viewer rechnet die XML-Beträge von CII, UBL Invoice und UBL CreditNote
lokal nach. Er zeigt Position, angegebenen Wert, Rechenergebnis und Differenz.
So bleiben auch Abweichungen innerhalb einer Regeltoleranz sichtbar. Bei
100,50 EUR Bemessungsgrundlage und 19 % ergeben sich beispielsweise 19,10 EUR
Umsatzsteuer. Für angegebene 20,09 EUR zeigt der Viewer **+0,99 EUR** an.
Die technische Prüfung besteht bei dieser Gegenprobe.

Der JSON-Bericht enthält die [Nachrechnung und ihre Grenzen](docs/plausibility.md)
unter `plausibility`. Für die reine Nachrechnung gibt es in Node und im
Browser den Export `assessPlausibility(xmlBytes)`. Er benötigt keine
Schema- oder Schematron-Pakete.

## Umsatzsteuer · Deutschland

Der eigene Abschnitt unter der technischen Prüfung zeigt, welche
[umsatzsteuerlichen Angaben](docs/german-vat.md) im Rechnungs-XML
vorhanden sind, fehlen oder fachlich geprüft werden müssen. Bei DE/DE
startet die Auswertung automatisch. Bei unklaren Ländern oder Auslandsbezug
lässt sie sich über die deutsche Anwendung einschalten. Eine technisch
bestandene Rechnung kann beispielsweise einen Hinweis auf einen fehlenden
Leistungszeitpunkt haben.

Der JSON-Bericht enthält die Befunde separat unter `germanVat`. Die
Auswertung bestätigt keinen Vorsteuerabzug. In Node steht dafür
`assessGermanVat(xmlBytes)` aus `src/xml-validator/node.mjs` bereit.

## Eigenständige EN-16931-Prüfung

Bei der exakten Spezifikationskennung `urn:cen.eu:en16931:2017` (BT-24)
prüft der Viewer das XML-Schema und anschließend die
[europäischen Geschäftsregeln und Codelisten 1.3.17](rules/en16931-eu/PROVENANCE.md).
Die Kennung steht bei CII im Kontextparameter der Richtlinie und bei UBL in
`CustomizationID`. Ein nationaler oder profilspezifischer Zusatz ändert die
Regelauswahl. Eine unbekannte Kennung bleibt ungeprüft.

| Eingabe | Maßgebliche Prüfung im Viewer | Zusätzlicher Vergleich |
| --- | --- | --- |
| Eigenständige CII-XML | EN 16931 mit CII D16B | ZUGFeRD 2.5.2 und 2.6.0 |
| Eigenständige UBL Invoice oder CreditNote | EN 16931 mit dem jeweiligen UBL-2.1-Schema | keiner |
| Dieselbe CII als Hauptrechnung in einer ZUGFeRD-PDF | FeRD-Profil, Hybridregeln und PDF-Befunde | EN 16931 separat |

Bei einem Treffer ausschließlich mit historischen FeRD-Regeln bleibt die
Versionsfrage offen. Der aktuelle europäische Fehler bleibt im Bericht sichtbar.
Die technische Prüfung lässt die umsatzsteuerliche Bewertung offen.

Der [JavaScript-Prüfkern](#javascript-api) bietet für Browser und Node
dieselben Aufrufe. `validator` ist eine Instanz von `createValidator()`,
`bytes` enthält die unveränderte XML-Datei.

```js
const eu = await validator.validateEn16931(bytes);
const previous = await validator.validateEn16931(bytes, { cenVersion: '1.3.16' });
const combined = await validator.validateXml(bytes, { release: 'both', includeEn16931: true });
```

`validateEn16931` prüft ausschließlich die allgemeine Kennung. Der Bericht
enthält unter anderem `syntax`, `cenVersion`, `schemaEntry`, `stylesheetSha256`
und die Befunde der einzigen Schematron-Stufe `cen`. Bei einem XSD-Fehler
entfällt diese Stufe. Fehlende oder beschädigte Prüfdaten ergeben `not-checked`.

Bei allgemeiner CII-Kennung behält `validateXml` die bisherige FeRD-Bewertung
in `status` und `versions` bei. Mit `includeEn16931: true` steht das
unabhängige Ergebnis unter `combined.en16931`. Beide Prüfungen verwenden
denselben Eingabestand. Bei allgemeiner UBL-Kennung liefert `validateXml`
den europäischen Einzelbericht direkt. Der JSON-Download des Viewers nennt
in `en16931Assessment` das europäische Urteil und dessen Rolle für die Anzeige.

### Offline-Build und Referenztest

Die kompilierten Regeln liegen im Repository. Für den Neubau und den
[Referenztest](tests/en16931-reference.test.mjs) die beiden
[Originalarchive](rules/en16931-eu/PROVENANCE.md) unter `../Referenzen/EU/`
ablegen oder `CEN_CII_ZIP` und `CEN_UBL_ZIP` setzen. Der Referenztest
benötigt zusätzlich das [KoSIT-Bundle](#kosit-als-zusätzliche-xrechnung-entwicklungsreferenz)
und Java ab Version 17. Nach `npm ci` genügen diese Befehle.

```sh
npm run setup:kosit
npm run test:en16931
```

Der Test baut die Regeln zum Vergleich im temporären Arbeitsverzeichnis
und prüft 32 EU-Originale sowie 63 Gegenproben mit KoSIT und SaxonJ.
Die [Ergebnisse](docs/zugferd-vollpruefung.md#eigenständige-en-szenarien)
trennen Unterschiede der Codelisten von Abweichungen der Implementierung.
Für eine gezielte Aktualisierung der mitgelieferten Dateien dienen
`npm run build:en16931` und danach `npm run build`.
Die 63 Gegenproben laufen auch bei `npm test` ohne Java und Originalarchive.

## Historische XML-Prüfung

### Historische XRechnung im Browser und in Node

Für ältere XRechnungen startet die Prüfung automatisch anhand der
Spezifikationskennung BT-24. Sie benötigt keine Einrichtung und keinen
ZUGFeRD-Versionsschalter. Die mitgelieferten [KoSIT-Regeln](rules/xrechnung-historical/PROVENANCE.md)
werden je nach Syntax und Version geladen. Sie umfassen das XML-Schema
sowie die damaligen europäischen und deutschen Geschäftsregeln mit den
Fehlerstufen des jeweiligen KoSIT-Szenarios.

| BT-24 | Verwendete XRechnung-Ausgabe | KoSIT-Konfiguration |
| --- | --- | --- |
| 1.1 | 1.1 | 31.08.2018 |
| 1.2 | 1.2.2 | 30.12.2019 |
| 2.0 | 2.0.1 | 31.12.2020 |
| 2.1 | 2.1.1 | 15.11.2021 |
| 2.2 | 2.2.0 | 15.11.2022 |
| 2.3 | 2.3.1 | 12.05.2023 |

BT-24 unterscheidet keine Korrekturausgaben einer Reihe. Der Viewer
verwendet pro Kennung den letzten veröffentlichten KoSIT-Stand. Das
Rechnungsdatum löst keinen Versionswechsel aus. Für 1.1 gelten drei
[dokumentierte Schreibweisen](rules/xrechnung-historical/PROVENANCE.md#routing).
Eine allgemeine EN-16931-Kennung genügt dafür nicht.

Besteht die Rechnung alle historischen XML-Prüfungen, enthält der
Einzelbericht `status: "valid"`. Die Gesamtbewertung bleibt mit dem Hinweis
**Historische XML-Prüfung bestanden** offen. Daraus folgt keine Freigabe
für eine heutige Einreichung. XML-Fehler und unabhängige PDF-Verstöße
bleiben Fehler. Fehlen Regeln oder stimmen Prüfsummen nicht, bleibt die
Prüfung offen. Der nächste Aufruf versucht das Laden erneut.

In Node genügt `validator.validateXml(bytes)`. Der Bericht nennt
`historical: true`, `xrechnungVersion`, `xrechnungRelease`,
`configurationDate` und die Prüfsummen der verwendeten Quellen.
Ein expliziter historischer Parameter wie `{ release: '2.3' }` wählt
ausschließlich ZUGFeRD 2.3 aus.

### XRechnung Extension

Die genaue Kennung in BT-24 und das Wurzelelement bestimmen das Szenario.
Der Viewer verwendet für jede Reihe die oben genannte KoSIT-Ausgabe, für
3.0 die Konfiguration vom 31.08.2026 zu XRechnung 3.0.2.

| BT-24-Reihe | UBL Invoice | UBL CreditNote | CII |
| --- | --- | --- | --- |
| 2.0 und 2.1 | ja | kein Szenario | kein Szenario |
| 2.2, 2.3 und 3.0 | ja | kein Szenario | ja, eingeschränkt |

Das CII-Szenario prüft den von KoSIT vorgesehenen Teil der Extension.
Die [Spezifikation 3.0.2, S. 112](https://xeinkauf.de/app/uploads/2024/07/XRechnung-v3.0.2.pdf#page=112)
beschränkt CII auf BR-DEX-01 und erweiterte Codelisten. Für Unterpositionen
ist UBL Invoice vorgesehen. Ohne passendes Szenario bleibt die Prüfung
bei `unsupported`. Bei historischen Ausgaben bleibt die Gesamtbewertung offen.

Die [Szenariotabelle](src/xml-validator/xrechnung-variants.mjs) enthält die
vollständigen Kennungen und die je Szenario wirksamen Fehlerstufen. KoSIT
verwendet dieselben Schemata und Stylesheets wie bei der CIUS der jeweiligen
Syntax. Die XML-Kennung steuert zusätzliche Regeln im Stylesheet. So meldet
UBL Invoice 3.0 bei Unterpositionen `UBL-CR-646` in der CIUS als Fehler und
in der Extension als Information. Fehlt dort die Steuerkategorie, greift
`BR-DEX-03` als Fehler. Der JSON-Bericht nennt `xrechnungVariant`,
`scenario`, die KoSIT-Ausgabe, den Konfigurationsstand und `customLevels`.

### XRechnung CVD 0.9

Die [KoSIT-Spezifikation zur Clean Vehicles Directive](https://xeinkauf.de/xrechnung/cvd/)
ergänzt XRechnung 3.0 um Angaben zur Beschaffung von Fahrzeugen und
Dienstleistungen. Der Viewer erkennt die folgende BT-24-Kennung in CII,
UBL Invoice und UBL CreditNote automatisch.

```text
urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9
```

Der Prüfbericht nennt das CVD-Szenario und den Regelstand XRechnung 3.0.2
vom 31.08.2026. Zu den zusätzlichen Prüfungen gehören

- Vertragsreferenz BT-12 und Vergabe- oder Losreferenz BT-17,
- mindestens eine Position mit Fahrzeugklasse (`CVD`, M1 bis M3 oder N1 bis N3)
  und dem zugehörigen Merkmal `cva` (`clean`, `zero-emission` oder `other`),
- die eindeutige Paarung beider Angaben innerhalb derselben Position.

KoSIT stuft `BR-CL-13` für CVD als Information ein. Die Regel `BR-TMP-CVD-01`
prüft dabei die um `CVD` erweiterte Liste der Klassifikationsschemata.
Ein unbekanntes Schema bleibt ein Fehler. Die Prüfung umfasst die XML-Angaben.
Die tatsächlichen Fahrzeugeigenschaften und die Zugehörigkeit zu einer
bestimmten Vergabe müssen separat geprüft werden.

### Ältere ZUGFeRD-Regeln im Browser vergleichen

Für den Vergleich gibt es zwei Wege. Beide funktionieren ohne Prüfserver
für einzelne XML-Dateien und für das aus PDFs extrahierte Rechnungs-XML.

- **Dateien lokal auswählen.** Unter **Historische ZUGFeRD-Regeln einrichten**
  alle vorbereiteten JSON-Dateien der gewünschten Ausgaben aus
  `rules/historical/` gemeinsam auswählen. Das funktioniert auch auf einer
  Seite ohne historische Regeldaten. Die Auswahl ersetzt für diesen Tab
  die bereitgestellten historischen Regeln bis zum Entfernen oder Neuladen.
  Der Browser lädt die ausgewählten Dateien nicht hoch.
- **Regeln mit dem Viewer bereitstellen.** Bei entsprechender Berechtigung
  den vorbereiteten Ordner `rules/historical/` einschließlich `manifest.json`
  unter derselben Herkunft wie den Viewer einrichten. Für ein bereits
  vorhandenes Verzeichnis erzeugt `npm run setup:ferd:historical -- --manifest-only`
  nur den Katalog. Der lokale Entwicklungsserver erstellt ihn bei jeder
  Anfrage aus den vorhandenen Dateien.

**Ältere ZUGFeRD-Regeln einbeziehen** ist bei verfügbaren Paketen
standardmäßig aktiv. In der Einstellung **Automatisch bei zwei XML-Ablehnungen**
vergleicht der Viewer die passenden älteren Ausgaben, wenn 2.5.2 und 2.6.0
beide die Prüfung für BASIC, EN16931 oder EXTENDED mit Fehlern abschließen.
Das gilt auch bei einem separaten EN-Erfolg. Bei einem abweichenden Urteil
der aktuellen Ausgaben, fehlenden aktuellen Regeln, UBL und XRechnung
startet kein automatischer FeRD-Vergleich.

Für einen gezielten Vergleich eine einzelne Ausgabe oder alle verfügbaren
Ausgaben wählen. Das funktioniert auch bei bestandenem aktuellem XML und
für die eingeschränkten Profile MINIMUM und BASIC-WL. Das Entfernen des
Häkchens schaltet die historische Prüfung aus. Bei einem Wechsel prüft der
Viewer die geöffnete Rechnung erneut. Die Einzelberichte stehen im
JSON-Download unter `historicalXml`.

Beim Start lädt die Seite nur das kleine Verzeichnis der historischen Dateien.
Erst beim Vergleich liest sie die für Profil und Ausgabe benötigten Regeln.
Dateinamen und SHA-256-Prüfsummen sind im Viewer festgelegt. Eine fehlende
oder beschädigte Regel bleibt für den betreffenden Stand offen (`not-checked`).
Der Viewer mischt lokal ausgewählte und bereitgestellte historische Dateien
nicht. Die aktuellen Prüfungen laufen unabhängig davon.

### Regeldateien einmalig vorbereiten

Die Original-ZIPs werden mit Node für den Browser aufbereitet. Wer die
vorbereiteten JSON-Dateien bereits hat, kann sie direkt im Viewer verwenden.

Die deutschen Originalarchive [`ZUGFeRD201.zip`](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-201),
`ZUGFeRD21_DE.zip`, `ZUGFeRD211_DE.zip`, `ZF22_DE.zip`,
[`ZF233_DE.zip`](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-233-deutsch) und
[`ZF24_DE.zip`](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-24-deutsch)
aus dem [FeRD-Archiv](https://www.ferd-net.de/standards/zugferd-versionsarchiv)
gehören in `../Referenzen/FeRD/` oder in das Verzeichnis aus
`FERD_HISTORICAL_DIR`. Für 2.4 ist die Prüfsumme der deutschen
[Archivkopie bei PHIVE](https://github.com/phax/phive-rules/blob/119795c22bccc1e2e764bfd9a2c6b9af394cf065/phive-rules-zugferd/docs/2.4/ZF24_DE.zip) hinterlegt.
Für [2.3](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-23-deutsch) und [2.3.2](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-232-deutsch) sind die deutschen ZIPs bei PHIVE archiviert.
[FeRD erklärt den Sprung auf 2.3.2](https://www.ferd-net.de/aktuelles-veranstaltungen/aktuelles/news/neue-zugferd-version-232-veroeffentlicht) mit der Angleichung an Factur-X 1.07.2.
Für 2.3.1 ist kein eigener Regelstand belegt. Der Viewer bietet diese Nummer daher nicht an.
Die [Ausgabe 2.5](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-25-deutsch) und ihre Korrektur
erschienen beide unter dem Namen `ZF25_DE.zip`. Für den historischen
Vergleich gelten folgende lokale Dateinamen.

| Auswahl | Deutsches Originalpaket bei PHIVE | Lokaler Dateiname |
| --- | --- | --- |
| 2.3 | [18.09.2024, Factur-X 1.0.07](https://github.com/phax/phive-rules/blob/f2a45738546871b97dc1fd3fbb3077a9f7735602/phive-rules-zugferd/docs/2.3/ZF23_DE.zip) | `ZF23_DE.zip` |
| 2.3.2 | [13.11.2024, Factur-X 1.07.2](https://github.com/phax/phive-rules/blob/f2a45738546871b97dc1fd3fbb3077a9f7735602/phive-rules-zugferd/docs/2.3.2/ZF232_DE.zip) | `ZF232_DE.zip` |
| 2.5 | [10.06.2026, Factur-X 1.09](https://github.com/phax/phive-rules/blob/977639738d3751b043e44450cbaaa36cc54aab62/phive-rules-zugferd/docs/2.5/ZF25_DE.zip) | `ZF25_DE.zip` |
| 2.5.1 | [11.06.2026, Corrigendum 1, Factur-X 1.09.1](https://github.com/phax/phive-rules/blob/53e0f3c94fc369f89986429ff45ef313adc862b3/phive-rules-zugferd/docs/2.5/ZF25_DE.zip) | `ZF25_DE_Corrigendum_1.zip` |

Nach `npm ci` erzeugt der folgende Befehl die zehn Ausgaben und den Katalog.

```sh
npm run setup:ferd:historical
```

Für eine einzelne Ausgabe genügt ihr Archiv. Mit
`npm run setup:ferd:historical -- 2.5 2.5.1` lassen sich beide Juni-Stände installieren.
Bereits installierte Ausgaben bleiben erhalten.

### Einordnung der Ergebnisse

**Wenn beide aktuellen FeRD-Ausgaben das XML ablehnen**, bleibt die
ZUGFeRD-Version **offen**, sobald das XML die vollständige Prüfung einer
älteren Ausgabe besteht. Der Viewer nennt die bestandenen älteren Regelstände neben den
beiden aktuellen Ablehnungen.
Welche Ausgabe der Aussteller verwendet hat, bleibt ungeklärt. Fehler der
PDF-Prüfung, der nationalen Profilregeln und des gewählten B2G-Kontexts
gelten weiterhin. Bei ausgeschaltetem Vergleich zählen nur die aktuellen
Prüfungen.

Im JSON-Bericht fasst `xmlAssessment` die ZUGFeRD-XML-Prüfungen zusammen.
Bei eigenständiger CII mit allgemeiner Kennung bleibt ein erfolgreicher
europäischer Befund auch bei abweichenden FeRD-Ergebnissen maßgeblich.
`currentStatus` gilt für 2.5.2 und 2.6.0, `historicalPasses` nennt die
bestandenen älteren Ausgaben. Bei einem Konflikt mit beiden aktuellen
Ablehnungen stehen dort `status: "unknown"` und `reason: "historical-match"`.
Die Einzelberichte und die Fehler unter `xmlValidation` bleiben erhalten.
`summary` bewertet die gesamte Datei einschließlich der übrigen Prüfungen.

Der Vergleich umfasst die damaligen XSD, Schematron-Regeln und Codelisten
für BASIC, EN16931, EXTENDED, MINIMUM und BASIC-WL. In 2.0.1 teilen sich
BASIC und EN16931 sowie MINIMUM und BASIC-WL jeweils einen Regelsatz.
Bei EN16931 enthalten 2.1, 2.1.1 und 2.2 eine separate CEN-Prüfung.
2.3, 2.3.2, 2.3.3 und 2.4 verwenden für jedes Profil das zugehörige Schematron in der von FeRD
ausgelieferten XSLT-Fassung mit seiner eigenen Codeliste. Für 2.5 und
2.5.1 kompiliert der Build direkt die Schematron-Quellen mit den zugehörigen
Codelisten. Nur die EXTENDED-Quelle enthält die Korrektur zur Behandlung
von Unterpositionen. Die beigefügten XSLT-Dateien sind in beiden Paketen
identisch. Ein technisch bestandenes MINIMUM- oder BASIC-WL-Profil genügt nicht für die deutsche B2B-E-Rechnung.
Die separate XRechnung-Prüfung verwendet die zur Kennung passenden KoSIT-Regeln.

In Node wählt `validator.validateXml(bytes, { release: '2.5.1' })` die
Ausgabe aus. Weitere historische Werte sind `'2.0.1'`, `'2.1'`, `'2.1.1'`, `'2.2'`, `'2.3'`, `'2.3.2'`, `'2.3.3'`, `'2.4'` und `'2.5'`.
Ohne lokale Regeldaten bleibt die angeforderte Prüfung offen. Die Archive
und die lokal erzeugten Dateien in `rules/historical/` sind vom Git-Repository
ausgenommen. Der vollständige Test `npm run test:ferd:historical` benötigt alle
zehn Archive. Anschließend prüft
`npm run test:historical-browser -- <PDF.js-Checkout> <Chromium-Pfad>`
die statische Bereitstellung unter einem HTTPS-Unterpfad, den lokalen Import
und die Übereinstimmung mit Node. Chromium erhält die Dateien im Test aus
dem Arbeitsverzeichnis. Externe Anfragen und Uploads führen zum Testfehler.
[Testergebnisse und Abweichungen in den Originalmustern](docs/zugferd-vollpruefung.md#historische-xml-prüfung)

### Unabhängiger Abgleich mit den europäischen Geschäftsregeln

Der [Referenztest](tests/cen-reference.test.mjs) führt das unveränderte
CII-Prüfstylesheet aus [EN 16931 v1.3.17](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/tag/validation-1.3.17)
mit SaxonJ-HE 12.9 aus. Das ist ein lokaler Entwicklungstest.
Der Viewer verwendet weiterhin die zur gewählten Ausgabe gehörenden Regeln.

Benötigt werden die zehn historischen Archive, das EU-Originalarchiv
`../Referenzen/EU/en16931-cii-1.3.17.zip` (alternativ `CEN_CII_ZIP`),
das [KoSIT-Bundle](#kosit-als-zusätzliche-xrechnung-entwicklungsreferenz)
und Java ab Version 17 im Suchpfad. Nach `npm ci` genügen folgende Befehle.

```sh
npm run setup:kosit
npm run setup:ferd:historical
npm run test:cen
```

Der Test nutzt aus der KoSIT-JAR nur den XSLT-Prozessor. Er prüft die
SHA-256-Werte der Eingabepakete und arbeitet ohne Uploads. Temporäre
XML- und SVRL-Dateien liegen unter `.test-artifacts/` und werden nach dem
Lauf entfernt. Fehlende Pflichtdateien führen zum Testfehler.

Die 24 [Betragsfälle](tests/cen-amount-cases.mjs) und zwölf
[Codelistenfälle](tests/cen-code-cases.mjs) gehören für die beiden aktuellen
Ausgaben auch zum normalen `npm test` ohne Java. Der historische
Chromium-Test vergleicht dieselben Fälle für alle zwölf Ausgaben mit Node.
Der [Auswertungsbericht](docs/zugferd-vollpruefung.md#europäische-geschäftsregeln-im-vergleich)
trennt die gezielten Gegenproben von den 15 mitgelieferten EU-Beispielen.

## Anlagen ansehen und herunterladen

Unter **Rechnungsbegleitende Unterlagen** öffnet ein Klick auf den Dateinamen
die Vorschau. **Herunterladen** speichert die Originalbytes der einzelnen
Anlage. Der Viewer ergänzt bei unbekannten oder potenziell ausführbaren
Dateiendungen `.bin` und entfernt Pfadbestandteile. Die Rechnungs-XML bleibt
über ihren eigenen Download erreichbar.

Die Liste enthält zusätzliche Dateien aus der PDF und eingebettete Belege aus
der XML-Datei (BG-24, BT-125). Bei CII gilt Typ 916, bei UBL werden
eingebettete Dateien aus `AdditionalDocumentReference` ohne Typcode
ausgewertet. Bei gleichem SHA-256 erscheint die Datei
einmal. **Herkunft** zeigt die einzelnen Verweise, alternative Downloadnamen
und die Prüfsumme. Gleichnamige Dateien mit anderen Inhalten bleiben getrennt.
Der Viewer ruft keine extern verlinkten Belege ab. Die Anlagenbytes bleiben
außerhalb des JSON-Prüfberichts.

Die lokale Vorschau unterstützt PNG, JPEG, GIF (erstes Bild), Text und
PDFs mit bis zu 100 Seiten. PDF.js zeichnet die gewählte Seite ohne
interaktive Formular-, Skript- oder Linkebene. Bilddecoder und Farbprofile
liegen in `vendor/pdfjs/wasm/` und `vendor/pdfjs/iccs/`. Die Vorschau ist
auf 20 MiB pro Datei, 1 MiB für Text und 16 Millionen Pixel pro Eingabebild
begrenzt. Office-Dateien und Archive lassen sich einzeln speichern.
Eine erfolgreiche Vorschau sagt nichts über die Zulässigkeit des Formats
oder die Sicherheit der Datei aus. Die Prüfregeln gelten für jeden Verweis.

## Prüfumfang und Grenzen

- Eigenständige EN 16931 mit CII D16B, UBL 2.1 Invoice oder CreditNote
  und CEN 1.3.17. Der Vergleichsstand 1.3.16 ist über die API wählbar.
- CII `CrossIndustryInvoice:100`, Profile BASIC, EN16931 und EXTENDED.
- XRechnung 3.0 CIUS in CII (UN/CEFACT D16B) und UBL 2.1 (`Invoice`
  und `CreditNote`) mit eigenem Einstiegsschema und beiden vollständigen
  Schematron-Stufen (CEN EN16931 und KoSIT XRechnung). Gepinnt auf XRechnung 3.0.2,
  KoSIT-Konfiguration `2026-08-31`, CEN `1.3.16`, XRechnung-Schematron `2.6.0`.
- Die [sechs älteren CIUS-Reihen](#historische-xrechnung-im-browser-und-in-node)
  verwenden für dieselben drei XML-Formen jeweils ihre eigenen KoSIT-Szenarien.
- Automatische Auswahl anhand exakter Profilkennungen. BASIC und EXTENDED
  unterstützen die Kennungen sowohl von Factur-X als auch von ZUGFeRD.
- Je Profil und Regelstand eigene FeRD-Originale für XSD, Schematron-XSLT
  und Codelisten. Die XML-Profilkennung und `fx:Version=1.0` unterscheiden
  die beiden Ausgaben nicht zuverlässig. Die angezeigten Versionen bezeichnen
  deshalb die angewandten Prüfregeln.
- Echte Schema-, Datentyp-, Pflichtfeld-, Steuer-, Summen- und Codeprüfungen.
- Originale Regelkennungen, XPath-Fundstellen, SVRL, Regelstand, Zeit und
  SHA-256 der geprüften XML-Bytes im JSON-Bericht.
- Für die beiden aktuellen XML-Prüfungen liefert `xmlValidation.status`
  bei zweimaligem Erfolg `valid` und bei zwei Ablehnungen `invalid`.
  Besteht das XML nur einen Stand, lautet das Vergleichsergebnis
  `different`. Die XML-Bewertung in `xmlAssessment.status` bleibt dann
  `unknown`. Ein technischer Ausfall führt zu `not-checked`. Die andere Prüfung bleibt
  sichtbar. Für unbekannte Profile gilt weiterhin `unsupported`.

Beispielsweise scheitert ein leeres `unitCode` erst am XSD von 2.6.0.
Ein fehlender Lieferblock ist dagegen nach dem XSD von 2.5.2 ein Fehler
und nach 2.6.0 zulässig. Hinweise und Warnungen sind ihrem Regelstand
zugeordnet.

Bei PDFs zeigt der Viewer ein **technisches Gesamturteil je Ausgabe**.
XML und Hybridregeln müssen in derselben Ausgabe bestehen. Ein
nachgewiesener PDF/A-Verstoß betrifft beide Ausgaben. Eine fehlerfreie
PDF/A-Teilprüfung lässt das technische Urteil offen, sofern kein anderer
Fehler feststeht. Gegenwärtig kann der lokale Prüfer PDF/A nur teilweise
prüfen. Eine vollständige technische Bestätigung ist damit noch nicht möglich.

Zur **manuellen Sichtprüfung** öffnet man das Original-PDF und vergleicht
die angezeigten XML-Daten mit dem Rechnungsbild und den Anlagen. Lesbarkeit,
inhaltliche Übereinstimmung und Vollständigkeit bleiben beim Anwender.
Die automatische Textprüfung nach `BR-HYBRID-21` gehört weiterhin zum
technischen Urteil für 2.6.0.

Im JSON-Bericht enthält `summary` das angezeigte Gesamturteil. Die
[Einzelbefunde je Ausgabe](docs/zugferd-vollpruefung.md#gesamtbewertung-der-hybridrechnung)
stehen unter `pdfValidation.hybrid.versions`, die zugrunde liegenden
PDF/A-Regeln unter `pdfValidation.pdfA.rules`.

| Bei einem Verstoß | 2.5.2 | 2.6.0 | 2.6.0 bei zwei deutschen Parteien |
| --- | --- | --- | --- |
| `BR-HYBRID-01` · XML und menschenlesbarer PDF-Umschlag | Hinweis | Hinweis | Hinweis |
| `BR-HYBRID-02` · PDF/A-3a, -3b, -3u oder -4f | Fehler¹ | Fehler | Fehler |
| `BR-HYBRID-03` bis `-05` · Erweiterungsschema, URI und Präfix | Fehler¹ | Fehler | Warnung |
| `BR-HYBRID-06` und `-07` · Dokumenttyp und Profilcode | Fehler | Fehler | Warnung |
| `BR-HYBRID-08` · erlaubter Dateiname im XMP | Fehler | Fehler | Warnung |
| `BR-HYBRID-09` · zulässige Version, bei XRechnung gemäß § 7.7 | Fehler | Fehler | Warnung |
| `BR-HYBRID-10` · empfohlene Version für aktuelle Factur-X-Profile | Warnung | Warnung | Warnung |
| `BR-HYBRID-11` · profilspezifische `/AFRelationship` | Warnung | Fehler | Fehler |
| `BR-HYBRID-12` · Einbettung, Dokumentzuordnung und XML-MIME-Typ | Fehler | Fehler | Fehler |
| `BR-HYBRID-13` · vorgeschriebener Name des XML-Anhangs | Fehler | Fehler | Fehler |
| `BR-HYBRID-14` · identische Namen im PDF und in `fx:DocumentFileName` | Warnung | Fehler | Warnung |
| `BR-HYBRID-15` · Übereinstimmung von Profilcode und Rechnungs-XML | Warnung | Warnung | Warnung |
| `BR-HYBRID-16` · eindeutige primäre Rechnungsdatei | keine eigene Regel | Fehler | Fehler |
| `BR-HYBRID-17` · fachliche XML-Daten im PDF wiedergegeben (manuell) | keine eigene Regel | Fehler | Warnung |
| `BR-HYBRID-18` · widerspruchsfreie Zusatzangaben und vollständiges XML (manuell) | keine eigene Regel | Fehler | Fehler |
| `BR-HYBRID-19` · zulässiges Format und passender MIME-Typ jeder Zusatzanlage | § 6.4 | Fehler | Fehler |
| `BR-HYBRID-20` · ergänzende UBL- und EDIFACT-Darstellungen | § 6.4 | Fehler | Fehler |
| `BR-HYBRID-21` · textbasierte Rechnungsdarstellung | keine eigene Regel | Fehler | Warnung |
| `BR-HYBRID-22` · erkennbare Funktion der Begleitdateien | keine eigene Regel | Warnung | Warnung |

¹ Für die deutsche Ausnahmeregelung in 2.5.2 fehlt der Nachweis, dass sämtliche
anwendbaren deutschen Geschäftsregeln bestanden sind. Der Viewer weist
bei einem Verstoß auf diese Voraussetzung hin. Die [Quellen zur XMP-Prüfung](docs/zugferd-vollpruefung.md#xmp-erweiterungsschema-und-rechnungsfelder)
erklären auch die abweichenden URI-Angaben in 2.5.2.

Für `BR-HYBRID-12` müssen der Dokumentkatalog und der Namensbaum auf
dieselbe eingebettete Rechnungsdatei verweisen. Für die Rechnungs-XML
verlangt 2.5.2 `text/xml`. Seit 2.6.0 ist auch `application/xml` zulässig.
Der Viewer zeigt die primäre CII-Rechnung und die weiteren Anhänge getrennt.
Zwei mögliche CII-Rechnungen führen auch bei identischem Inhalt zum Abbruch.
Wiederholte Verweise auf dasselbe Dateiobjekt zählen einmal. Abweichende
Generationen, doppelte Schlüssel und fehlerhafte Baumstrukturen werden
gesondert gemeldet. Die Einzelheiten
stehen im JSON-Bericht unter `pdfValidation.hybrid.attachments` und in der
[Dokumentation zur Zuordnung](docs/zugferd-vollpruefung.md#zuordnung-der-rechnung-und-weiterer-anhänge).

Bei weiteren PDF-Anhängen zeigt der Viewer den erkannten Dateityp, den
deklarierten MIME-Typ und das Ergebnis für 2.6.0 an. Nicht eindeutig
bestimmbare Formate bleiben offen. Ergänzende Rechnungsdarstellungen
müssen `factur-xubl.xml` oder `factur-xedifact.edi` heißen. Bei UBL vergleicht der Viewer Rechnungsnummer, Datum und Rechnungsart
mit der CII. Bei EDIFACT kann er bestimmte Nummernkonflikte erkennen.
Ein vollständiger fachlicher Vergleich bleibt offen. Für andere
XML- und Textanlagen gibt es diese Namensvorgabe nicht. Ein unklarer
Verwendungszweck führt in 2.6.0 zu einer Warnung.

Die Regeln `-19`, `-20` und `-22` gibt es erst ab 2.6.0. Der Viewer weist die älteren
Vorgaben zu Formaten und Dateinamen unter `§ 6.4` aus. Bei PNG ist 2.5.2
widersprüchlich. In 2.6.0 gehören PNG-Dateien nicht zu den zulässigen
PDF-Anhängen. Das betrifft auch zwei der 183 Musterrechnungen im
[Archivtest](docs/zugferd-vollpruefung.md#dateiformate-und-funktion-der-zusatzanlagen).

**Strenge Prüfung und Kompatibilitätsmodus**

Die strenge Prüfung ist voreingestellt. Der optionale Kompatibilitätsmodus
wertet bei deutscher Anwendung unter 2.6.0 genau zwei Abweichungen als Warnung.

- `BR-HYBRID-11` bei `/Data` für BASIC, EN 16931 und EXTENDED.
- `BR-HYBRID-19` bei strukturell erkannten PNG-Anlagen mit `image/png`,
  sofern keine weiteren Formatfehler oder offenen Formatbefunde vorliegen.

Beide Urteile sind im Viewer und im JSON-Bericht sichtbar. `strictStatus`
enthält den Befund nach der Spezifikation einschließlich nationaler Ausnahmen.
`compatibility` nennt eine angewandte lokale Ausnahme. XML, PDF/A und die
Bewertung nach 2.5.2 bleiben unverändert. Ein offener Befund bleibt offen.

Für `BR-HYBRID-21` untersucht der Viewer die PDF-Seiten lokal. Er sucht
Rechnungsnummer und Gesamt- oder Zahlbetrag in gezeichnetem Text.
Reine Bildseiten mit unsichtbarer OCR-Schicht reichen nicht aus. Logos
auf der Seite sind zulässig. Bei gemischten oder unklaren Inhalten sollte
man prüfen, ob Angaben ausschließlich als Bild vorliegen. Fundseiten und
[Grenzen der Textprüfung](docs/zugferd-vollpruefung.md#textbasierte-rechnungsdarstellung)
helfen bei der Sichtkontrolle. Der technische Befund entscheidet nicht
über den Vorsteuerabzug.
Für Binärdaten innerhalb der Rechnungs-XML gelten eigene Regeln.

Die deutsche Anwendung verlangt `/Alternative` für BASIC, EN 16931,
EXTENDED und XRechnung 3.0. Für MINIMUM und BASIC-WL gilt `/Data`.
Der Viewer liest Verkäuferland (BT-40) und Käuferland (BT-55) aus der XML.
Bei `DE/DE` wählt er die deutsche Anwendung. Nur dann greift in 2.6.0 die
vorübergehende Ausnahme `BR-FX-DE-03` für die ausdrücklich genannten Regeln.
In der strengen Prüfung bleibt ein zusätzlicher PNG-Anhang auch im deutschen Inland ein Fehler.
Bei `FR/FR` wählt der Viewer die französische Anwendung. Für `/Source` und
`/Data` können weitere Angaben zur Erzeugung der Rechnung erforderlich sein.
Bei gemischten oder unklaren Ländern bleibt die automatische Auswahl offen.
Die manuelle Wahl der deutschen Anwendung gewährt keine Ausnahme.
Die nationalen Profilregeln stehen je Ausgabe im Prüfbericht. In 2.5.2
schließt das Länderpaar DE/DE MINIMUM und BASIC WL aus. In 2.6.0 gilt
der Ausschluss für die Verwendung als deutsche E-Rechnung, auch bei
manuell gewählter deutscher Anwendung. FR/FR schließt in beiden
Ausgaben das Referenzprofil XRECHNUNG aus, unabhängig vom Schalter.
[Länderauswahl und Grenzen](docs/zugferd-vollpruefung.md#gemeinsame-prüfung-für-deutschland-und-frankreich)

Der Prüfbereich zeigt die genaue Profilkennung aus BT-24. Sie identifiziert
häufig mehrere ZUGFeRD-Ausgaben. Ein Ergebnis für 2.5.2 und 2.6.0 entscheidet
deshalb nicht über ältere Regelstände oder den Vorsteuerabzug.
[Umfang und Ausbau der XML-Prüfung](docs/zugferd-vollpruefung.md#6-den-prüfumfang-ausbauen)

Die Prüfung nach XRechnung 3.0 CIUS startet automatisch bei der exakten Kennung
`urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0`.
Bei UBL ist die `CustomizationID` (BT-24) maßgeblich. Die `ProfileID`
bezeichnet den Geschäftsprozess. Rechnung und Gutschrift teilen die
Profilkennung, haben aber unterschiedliche Einstiegsschemata, Positionsfelder
und Fehlerstufen. Der JSON-Bericht nennt die Syntax und das verwendete
Einstiegsschema. Der Browser lädt die [UBL-Regeln](rules/xrechnung-ubl/PROVENANCE.md)
erst bei Bedarf. Das Paket ist im Repository enthalten und lässt sich mit
`npm run build:ubl` separat aus dem offiziellen KoSIT-Bundle erzeugen.

XRechnung 1.0 und weitere UBL-Profile haben noch keine eigene XML-Prüfung.
Die ZUGFeRD-Hauptrechnung bleibt CII.
Bei der PDF-Einbettung kann der Viewer auch
ältere XRechnung-Kennungen erkennen und etwa `xrechnung.xml` verlangen.
Ein Ergebnis gilt ausschließlich für den angegebenen
Regelstand und die erkannte Syntax.
MINIMUM und BASIC-WL werden als für vollständige
deutsche B2B-E-Rechnungen ungeeignet ausgewiesen. Der B2G-Schalter prüft nur das
Vorhandensein von BuyerReference bei anderen Profilen. Bei XRechnung wird BT-10
unabhängig vom Schalter durch die Regeln geprüft. Leitweg-ID-Prüfziffer und
Empfängerzuordnung werden nicht geprüft.

XRechnung übernimmt die ausdrücklich konfigurierten KoSIT-Fehlerstufen. Beispiel:
`CII-SR-465` wird zum Fehler, `BR-CL-23` zur Warnung. Eine falsche IBAN-Prüfziffer
ist laut Originalregel `BR-DE-19` eine Warnung. `valid` bedeutet daher: keine
Fehler; vorhandene Warnungen bleiben sichtbar. Originalstufe und angewendete
Overrides stehen im JSON-Bericht. Die Prüfung bestätigt kein existierendes Bankkonto.

Die Anzeige unterscheidet bestandene Prüfungen, Regelfehler, offene
Versionsfragen und fehlende Profilunterstützung. Ein erfolgreiches BASIC-/EXTENDED-Ergebnis bestätigt
die jeweils angegebenen Profilregeln, nicht pauschal alle EN16931-Ausprägungen.
Ein unbekanntes Profil oder ein Lade-/Laufzeitfehler kann keine grüne Bestätigung
erzeugen. Es gibt keinen automatischen Rückfall auf ein anderes Regelpaket.

Der Prüfbereich zeigt das Ergebnis, gegebenenfalls die Anzahl der
Warnungen sowie „Prüfbericht (JSON)“ und „Original-XML“. Bei einer PDF kann
man auch das lokale Original für den Sichtvergleich öffnen. Ein Klick auf die
Ergebniszeile öffnet alle Prüfdetails, Fehler, Hinweise und Prüfsummen. Bei jeder
neuen Dateiauswahl ist der Bereich wieder geschlossen, auch bei Regelfehlern.

Der hervorgehobene **Zahlbetrag** stammt aus `DuePayableAmount` (BT-115).
Der Viewer zeigt Bruttobetrag (BT-112), Vorauszahlungen (BT-113) und
Rundungsbetrag (BT-114) separat. Er übernimmt die Vorzeichen aus dem XML.
Ein fehlender Wert erscheint als „Nicht angegeben“, eine echte Null als
„0,00“ mit der Rechnungswährung. Bei zwei Steuersummen erscheint die Summe
in der Rechnungswährung (BT-110).

Die Zahlungsbedingungen stehen in XML-Reihenfolge mit den jeweils zugehörigen
Terminen, Teilbeträgen und Beschreibungen. Der Viewer berechnet keine Fristen
aus Freitext. Die deutschen Kurzbezeichnungen der Rechnungsarten (BT-3)
orientieren sich am FeRD-Paket 2.5.2, Codelisten v17b, Blatt 1001. Der Code
bleibt sichtbar. Über die Zulässigkeit im Profil entscheiden die Prüfregeln.

Die vorhandene PDF-Extraktion liefert die ursprünglichen XML-Bytes an denselben
Prüfkern. Mehrere mögliche Rechnungsanhänge führen zum Abbruch. Bei bestandenem
XML und offener PDF/A-Prüfung kann die Anzeige beispielsweise
**„XML bestanden · PDF/A-Prüfung offen“** lauten. Fehler der Einbettung,
der Metadaten oder der PDF/A-Dateiregeln bleiben auch bei gültigem XML sichtbar.
Die vollständige PDF/A-3-Prüfung ist noch nicht implementiert.
PDF-Bild und XML werden nicht inhaltlich abgeglichen. Echtheit von Kennungen,
steuerliche Sachverhalte und Archivprozesse werden nicht bestätigt. Downloads
und SHA-256 sind kein revisionssicheres Archiv.

Bei Dateiwechsel, Abbruch oder Lesefehler entfernt der Viewer die bisherigen
Rechnungsdaten und Prüfmeldungen und sperrt die Downloads. Auch ohne Stylesheet
bleibt die alte Rechnung ausgeblendet. Verspätete Ergebnisse früherer
Dateiauswahlen können die aktuelle Anzeige nicht überschreiben.

Für die Schematron-Prüfung und die zugehörige Anzeige verwendet der Viewer
dieselbe UTF-8-Serialisierung des von libxml2 eingelesenen Dokuments. Bei
fehlender Profilunterstützung oder abgebrochener Prüfung kann er weiterhin
lesbare Daten ohne positives Prüfurteil anzeigen. Für die Vorprüfung wird nur
die tatsächliche XML-Deklaration ausgewertet. Widersprüchliche Byte-Signaturen
und nicht sicher unterstützte Kodierungen führen zum Abbruch. Prüfsummen und
XML-Download beziehen sich auf die Originalbytes.

Maximal 5 MiB XML pro Prüfung, 20 MiB Originaldatei im Viewer. DTD/Entitäten
werden abgelehnt und externe XML-Ressourcen sind deaktiviert. Die erste
Browserversion läuft im Hauptthread; große Dateien können die Oberfläche kurz
blockieren. Pro Instanz ist nur eine gleichzeitige Prüfung möglich. Worker-
Isolation und abbrechbare Rechenzeit sind nächste Schritte.

## JavaScript-API

### Gemeinsame Gesamtbewertung

`validateInvoice` ist der gemeinsame Einstieg für Browser und Node. Der
Aufruf erhält die XML-Bytes, bei einer Hybridrechnung die extrahierte
Hauptrechnung. Er ermittelt die passenden Regelsätze aus BT-24 und der
Dokumentwurzel. Alle Prüfschritte verwenden denselben XML-Datenstand.
Das folgende Beispiel läuft in Node.

```js
import { readFile } from 'node:fs/promises';
import { createValidator } from './src/xml-validator/node.mjs';
const validator = await createValidator();
try {
    const result = await validator.validateInvoice(await readFile('rechnung.xml'));
    console.log(result.summary.label, result.assessment.reason);
    console.table(result.assessment.layers);
    console.log(result.assessment.history, result.issues);
} finally {
    validator.dispose();
}
```

Unter `assessment.layers` stehen die getrennten Ergebnisse für XML-Syntax,
zutreffende Profile, kaufmännische Plausibilität, deutsche Umsatzsteuerangaben und PDF/A. Bei Bedarf
kommen historische Ausgaben, Käuferreferenz und die Hybridprüfung hinzu.
Jeder Eintrag nennt `id`, `label`, `status` und `detail`. Bei reinem XML entfällt
PDF/A (`not-applicable`). Kaufmännische und umsatzsteuerliche Hinweise ändern das technische
Urteil nicht. `summary` enthält die Kurzfassung für die Anzeige. Die vollständigen
Einzelberichte einschließlich XML-Prüfsummen bleiben separat verfügbar.

Für PDFs liefert `assessment.technical` die Einträge `2.5.2` und `2.6.0`.
Jeder nennt `xml`, `pdfA`, `hybrid` und das technische Ergebnis `status`.
Bei einer lokalen Ausnahme zeigen `strictHybrid` und `strictStatus` zusätzlich
die strenge Bewertung. Ein Fehler hat Vorrang, danach folgen offene Befunde,
Warnungen und Erfolg. Ein technischer Erfolg in einer Ausgabe genügt für
eine ausdrücklich auf diese Ausgabe begrenzte Bestätigung. Sie belegt keine
ursprüngliche Dokumentversion. Ein historischer XML-Treffer begründet
keinen Erfolg einer aktuellen Ausgabe.

`assessment.visualReview.status` bleibt bei PDFs `manual`.
`visualReview.rules` enthält den Hinweis zur Lesbarkeit aus beiden Ausgaben
und die manuellen Vergleiche `BR-HYBRID-17` und `-18` für 2.6.0 mit ihren
wirksamen Schweregraden. Reine XML-Dateien haben weder `technical` noch
`visualReview`. Ihr technisches Ergebnis steht wie bisher in `assessment.status`.

| `assessment.status` | `assessment.reason` | Bedeutung |
| --- | --- | --- |
| `pass` | `passed` | Maßgebliche technische Prüfungen bestanden |
| `fail` | `technical-error` | Technische Anforderung im gewählten Prüfkontext verletzt |
| `unknown` | `version-uncertain` | Unterschiedliche aktuelle Urteile oder nur historischer FeRD-Treffer |
| `unknown` | `rules-unavailable` | Maßgebliches Regelpaket fehlt oder lässt sich nicht laden |
| `unknown` | `unsupported-profile` | Kein passendes Profil oder keine unterstützte Syntax |
| `unknown` | `historical-profile` | Historische XRechnung bestanden, heutige Verwendbarkeit offen |
| `unknown` | `engine-error`, `incomplete` | Laufzeitfehler oder offene Prüfung, etwa PDF/A |
| `unknown` | `reference-incomplete` | Optionale Mustang-Entwicklungsreferenz ist ausgefallen oder weicht ab |

`assessment.history` beschreibt unabhängig davon die Abdeckung des
FeRD-Vergleichs. `checked` und `matches` nennen geprüfte und bestandene
Ausgaben. `unavailable` nennt fehlende oder unvollständige Prüfungen.
Ein Fehler nach aktuellen Regeln belegt keine Ablehnung nach fehlenden
historischen Regeln.

| Option für `validateInvoice(bytes, options)` | Wirkung |
| --- | --- |
| `history: 'auto'` | Voreinstellung. Bei zwei FeRD-Ablehnungen passende ältere Pakete verwenden |
| `history: 'off'` | Keine historischen FeRD-Regeln laden |
| `history: 'all'` oder `history: ['2.1', '2.2']` | Alle installierten oder gezielt ausgewählte Ausgaben vergleichen |
| `availableReleases` | Optionales Inventar für Automatik und alle Ausgaben. Sonst ermittelt der Prüfkern die vollständigen Ausgaben selbst |
| `b2g: true` | Käuferreferenz auf Vorhandensein prüfen |
| `germanApplication: true` | Deutsche Umsatzsteuerangaben auch außerhalb der automatischen Länderauswahl auswerten |
| `pdfReport` und `sourceSha256` | Vorhandenen PDF-Prüfbericht und SHA-256 der Original-PDF übergeben. XML- und PDF-Prüfsumme müssen übereinstimmen |
| `signal` | Über ein AbortSignal weitere historische Prüfschritte abbrechen |

Die PDF-Extraktion und die PDF/A-Prüfung erfolgen vor dem XML-Aufruf.
`validateInvoice` verarbeitet keine PDF-Bytes. Bei einer PDF bindet der
Viewer den Bericht des PDF-Prüfers an die XML-Datei. Ein erfolgreicher
XML-Vergleich ersetzt keine fehlende PDF-Prüfung.

Für das technische Gesamturteil zählen die ausgewerteten Felder unter
`assessment.technical` und `assessment.layers`. `pdfValidation` enthält den
übergebenen Originalbefund zur Diagnose. Ein kopierter oder aus JSON geladener
Bericht kann trotz passender Prüfsummen kein positives PDF/A- oder Hybridurteil
begründen. Dafür müsste der lokale Viewer die Originaldatei erneut prüfen.
Ein Widerspruch zwischen den Prüfsummen von PDF, PDF/A-Teilbericht und
eingebetteter XML bricht die Zuordnung ab. Ein belegter Regelverstoß bleibt
auch bei einem widersprechenden positiven Gesamtstatus sichtbar.

### Aufruf im Browser

```html
<script src="./vendor/SaxonJS2.rt.js"></script>
<script type="module">
  import { createValidator } from './dist/xml-validator.mjs';
  const validator = await createValidator();
  // file stammt aus einem <input type="file">.
  // const result = await validator.validateInvoice(await file.arrayBuffer());
  // validator.dispose(); // nach Abschluss aller Prüfungen
</script>
```

Bei statischer Bereitstellung liest der Validator die angeforderte historische
Ausgabe aus `rules/historical/`. Für manuell ausgewählte Regeldateien lässt
sich der Browser-API eine eigene Auswahl übergeben.

```js
import { createValidator } from './dist/xml-validator.mjs';
import { selectHistoricalFiles } from './src/xml-validator/historical-browser.mjs';

async function compareSelected(bytes, fileList) {
    const { files, releases } = selectHistoricalFiles(fileList);
    const validator = await createValidator({ historicalFiles: files });
    try {
        return await validator.validateInvoice(bytes, { history: releases });
    } finally {
        validator.dispose();
    }
}
```

### Einzelprüfungen und bestehende Schnittstellen

`validateXml` bleibt für Einzelprüfungen verfügbar. Intern verwendet die
Gesamtbewertung für ZUGFeRD `release: 'both'` und `includeEn16931: true`.
Vollständige FeRD-Berichte desselben Regelstands lassen sich über
`assessXmlReleases(current, history)` aus `src/validation.js` zusammenführen.
Für einen einzelnen aktuellen Regelstand akzeptiert `validateXml` `'2.5.2'` oder `'2.6.0'` (auch `'2.6'`). Ohne Option bleibt der
Einzelbericht für 2.5.2 erhalten. Unbekannte Werte werden abgewiesen.
Im Vergleich stehen die beiden vollständigen Einzelberichte unter
`versions['2.5.2']` und `versions['2.6.0']`, im Viewer-Download unter
`xmlValidation.versions`. Beide enthalten den SHA-256 der identischen XML-Eingabe
sowie Prüfsummen von Quellarchiv, Schemabündel, Codeliste und kompilierten Regeln.
Der Kern prüft die beiden Stände nacheinander auf demselben eingelesenen Dokument.
Für XRechnung, nicht unterstützte Profile und Syntaxfehler bleibt es bei einem
einzigen Bericht ohne `versions`.

Die API akzeptiert `Uint8Array`/Node `Buffer`, `ArrayBuffer` und UTF-8-Text.
Originalbytes sind insbesondere für UTF-16 und andere Kodierungen vorzuziehen.
Der Prüfkern kopiert veränderliche Eingaben vor dem ersten asynchronen Schritt.
Der optionale Callback `validateXml(input, { onSourceText })` erhält nach
der ersten erfolgreichen XSD-Prüfung einmal die für Schematron verwendete XML-Zeichenfolge.
Sie ist kein Bestandteil des zurückgegebenen Berichts.
`createValidator({ assetBaseUrl })` erlaubt im Browser einen anderen Ablageort
der Regeln. Die URL bezeichnet den gemeinsamen Ordner `rules/` mit den
Unterordnern `basic/`, `en16931/`, `extended/` für 2.5.2, ihren Gegenstücken
mit der Endung `-260` für 2.6.0 sowie `xrechnung/`, `xrechnung-ubl/`
und `xrechnung-historical/` für KoSIT. Die eigenständige EN-Prüfung lädt
die Schemata aus `xrechnung/` oder `xrechnung-ubl/` und die europäischen
Regeln aus `en16931-eu/`. Statische Server müssen auch die
komprimierten Dateien mit der Endung `.sef.gz` bereitstellen.
`SUPPORTED_PROFILES` exportiert die automatisch erkannten Kennungen.
Der Viewer lädt Pakete bei Bedarf. Bei historischen XRechnungen hält er
je Instanz nur die zuletzt geprüfte Versionsreihe im Speicher. `dispose()` gibt alle geladenen XSD-Validatoren frei.
SaxonJS muss vorher geladen sein. Parameter- und Parallelitätsfehler werfen
Exceptions. Fehler beim Laden eines Regelpakets und bei seiner Ausführung
ergeben `not-checked` mit Detailmeldung. Ein fehlgeschlagener Ladevorgang wird
beim nächsten Prüfversuch wiederholt.

`schematron.stages` enthält je Stufe Status, Zahl ausgeführter Regeln,
Prüfsumme und, soweit vom Verfahren erzeugt, den SVRL-Bericht. Für
ältere XRechnung-Regeln ergänzt der Build fehlende `fired-rule`-Markierungen
in der Compilerkopie. Eine XRechnung muss zuerst `cen` und anschließend
`xrechnung` bestehen. Für einstufige XSLT-Prüfungen bleibt auch das Feld
`svrl` erhalten. Bei mehreren Stufen ist `rulesetSha256` der SHA-256
der in Ausführungsreihenfolge mit LF verbundenen Stufenprüfsummen.

### Herkunft und Konsistenz der XML-Berichte

Jeder ausgewählte Regelstand nennt `ruleSource` (FeRD, KoSIT oder CEN),
`ruleVersion`, `ruleSyntax` und `scenario`. Für KoSIT-Szenarien der
XRechnung kommt das Veröffentlichungsdatum des Konfigurationspakets als
`configurationDate` hinzu. Beispielsweise führt die CII-Kennung für
XRechnung 3.0 zum Szenario `EN16931 XRechnung (CII)` aus der Konfiguration
vom 31.08.2026 für 3.0.2. BT-24 allein belegt keine Korrekturfassung.

Der [Katalog](src/xml-rule-pins.js) enthält die erwarteten Profile,
Einstiegsschemata, Fehlerstufen, Prüfschritte und SHA-256-Werte.
Er umfasst 56 ZUGFeRD-Kombinationen, 32 XRechnung-Szenarien und
sechs eigenständige EN-Prüfungen. Auch bei einer XSD-Ablehnung bleiben die
verifizierten Herkunftsangaben sichtbar. Eine fehlende Regeldatei lässt
die betroffene Prüfung offen.

Beim Zusammenführen gleicht der Viewer die Befunde mit dem Bericht jeder
Stufe ab. Er prüft Reihenfolge, Regelkennungen, Fehlerstufen, Fundstellen
und Zahl ausgeführter Regeln. Die frühen FeRD-Prüfungen bis 2.2 liefern
für ihre native Stufe Zähler statt SVRL. Die zusätzliche CEN-Stufe für
EN16931 in 2.1, 2.1.1 und 2.2 hat einen eigenen SVRL-Bericht.
Bei XSD-Fehlern darf keine Schematron-Stufe als ausgeführt gelten.

Widersprüchliche oder verkürzte Ergebnisse bleiben offen. Das betrifft
auch ältere JSON-Berichte ohne die erforderlichen Prüfnachweise.
Bei abweichender Eingabeprüfsumme bricht die Zusammenführung der
aktuellen Berichte ab. Die Konsistenzprüfung liefert keinen Nachweis
über die Echtheit eines fremden JSON-Exports. Zur erneuten Prüfung
immer die ursprünglichen Rechnungsbytes verwenden.

## Bauen und testen

### XML-Freigabetests

`npm run test:xml:release` prüft die installierten Regelstände,
die Standardtests und die lokalen FeRD-, EN-, KoSIT- und Mustang-Referenzen.
Der [Ablauf und die benötigten Originalarchive](docs/xml-release.md)
sind dokumentiert. Alle Berichte bleiben unter `.test-artifacts/`.
Eine ausgelassene Pflichtprüfung verhindert ein positives Gesamtergebnis.

Für BASIC und EXTENDED vergleicht `npm run test:ferd:profiles` 1.187 Fälle
aus zwölf Ausgaben mit den ursprünglichen XSD und separat ausgeführten
Geschäftsregeln. `npm run test:mustang:profiles` vergleicht 59 Originale
und 38 Gegenproben mit Mustang. Beide Befehle benötigen die lokalen
Java-Werkzeuge nur für die Entwicklung.

Ein [lokaler Bestand anonymisierter Herstellerrechnungen](docs/practice-corpus.md)
kann mit `PRACTICE_XML_DIR` zugeschaltet werden.
`npm run test:xml:release -- --require-practice` macht diesen Teil verpflichtend.

### FeRD-Regression mit Originalmustern

Den Lauf aus dem Viewer-Repo mit Node.js 22.22.3 oder neuer starten.

```sh
npm ci
npm run test:ferd
```

Der Test liest das unveränderte ZIP `Beispiele-ZUGFeRD-2.6.0-2026-12-02.zip`
aus `../Referenzen/FeRD/`. Bei einer anderen Ablage setzt
`FERD_SAMPLES_ZIP` den Dateipfad. Der Lauf prüft die fest hinterlegte
Archive-SHA-256 vor dem Lesen der ZIP-Einträge. Nach `npm ci` läuft der
Test offline und liest die Muster direkt aus dem ZIP. Ein fehlendes oder
abweichendes Archiv führt zu einem Fehler. [Offizieller FeRD/AWV-Download](https://awv-git.de/api/v4/projects/16/packages/generic/beispiele/Beispiele_ZUGFeRD_2_6_0_02_12_2026/beispiele-Beispiele_ZUGFeRD_2_6_0_02_12_2026.zip)

- Je 57 Hybrid-PDFs und separate Rechnungs-XMLs durchlaufen den vorhandenen
  XML-Prüfkern. Die Fälle verteilen sich auf 3 BASIC, 26 EN16931 und
  28 EXTENDED. Der Abgleich berücksichtigt unterschiedliche Zeilenenden
  und doppelt vorkommende Inhalte. Validierung und Prüfsummen verwenden
  jeweils die unveränderten Originalbytes.
- Alle 57 PDF/A-3u-Muster bestehen die XML- und XMP-Basisprüfung und
  verwenden `/Data`. Bei 54 Rechnungen mit zwei deutschen Parteien meldet
  `BR-HYBRID-11` für 2.5.2 eine Warnung und für 2.6.0 einen Fehler. Bei drei
  grenzüberschreitenden Fällen bleibt die nationale Zuordnung offen.
  `BR-HYBRID-14` besteht bei allen 57. Der Gesamtstatus bleibt offen.
- Sechs synthetische Negativfälle prüfen fehlende Rechnungsnummer, falsche
  Rechnungssumme, fehlende Schrifteinbettung, falschen MIME-Typ, XMP-
  Profilwiderspruch und mehrdeutige Rechnungsanhänge. Ein zulässiger
  Profilcode, der vom XML abweicht, führt in beiden Versionen zu einer
  Warnung nach `BR-HYBRID-15`. Ein ungültiger Code verletzt `BR-HYBRID-07`.

Mit `npm run test:ferd:260` läuft zusätzlich das deutsche
[FeRD-Komplettpaket 2.6.0](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch).
Erwartet wird `../Referenzen/FeRD/ZUGFeRD_2.6.0_DE.zip` oder der
Pfad aus `FERD_SAMPLES_260_ZIP`. Der Test ordnet alle 65 Rechnungs-PDFs
ihren separaten XMLs zu. Für die 57 BASIC-, EN16931- und EXTENDED-PDFs
prüft er unter anderem `/Alternative` und die XMP-Metadaten. Die vier
XRechnung-Muster verwenden `xrechnung.xml`. Je zwei MINIMUM- und BASIC-WL-
Muster bleiben von einem positiven XML-Urteil ausgeschlossen.

`npm run test:ferd:all` prüft alle drei Archive. Bei den unterstützten
Factur-X-Profilen werden sowohl die separaten als auch die extrahierten
Originalbytes jeweils mit beiden Regelständen geprüft. Die synthetischen
[Tests zu den elf Regelunterschieden](tests/xml-release.test.mjs)
gehören zu `npm test` und benötigen keine FeRD-Archive.

```sh
npm run test:ferd:252
```

Dieser Lauf verwendet `../Referenzen/FeRD/Beispiele-ZUGFeRD-2.5.2-FNFE.zip`
oder den in `FERD_SAMPLES_252_ZIP` gesetzten Pfad. Er prüft je 61
Rechnungs-PDFs und separat gelieferte XML-Dateien. Das ZIP ist bei FNFE-MPE
unter „Complete EXAMPLES DE“ erhältlich. [FNFE-MPE-Downloadseite](https://fnfe-mpe.org/factur-x/factur-x_en/)

Die eingebetteten Originaldaten und die separat gelieferten Dateien werden einzeln geprüft,
da sich einige Paare im Archiv unterscheiden. Die 53 Beispiele pro Dateityp
für BASIC, EN16931 und EXTENDED müssen die XML-Prüfung bestehen. Bei 51 dieser
PDFs fehlen die Factur-X-Rechnungsfelder im XMP. In den übrigen zwei steht
`EN16931` statt des vorgeschriebenen Werts `EN 16931`. Der Test erwartet
die entsprechenden Metadatenbefunde. MINIMUM und BASIC-WL bleiben außerhalb
der beiden aktuellen XML-Regelpakete. Die Betriebskostenabrechnung mit
XRechnung 2.1 besteht einzeln und als PDF-Anhang die historische Prüfung
nach 2.1.1. Die drei XRechnung-3.0-Beispiele pro Dateityp
müssen nach der festgelegten KoSIT-Konfiguration vom 31.08.2026
`CII-SR-465` als Fehler melden.

Alle drei Archivtests vergleichen außerdem die Anzeigedaten mit dem XML der
jeweiligen Originaldatei. Das umfasst Rechnungsart, Währung, BT-112 bis
BT-115 sowie die Termine, Texte und Teilbeträge aller Zahlungsbedingungen.
Sie prüfen auch die Herkunft und Prüfsummen der Anlagen. In den 183 PDFs
und ihren eingebetteten Rechnungs-XMLs ergeben 42 PDF- und 32 XML-Einbettungen
zusammen 50 Downloads, jeweils pro Rechnung zusammengefasst.

Der [Stand der Vollprüfung und die Prioritäten](docs/zugferd-vollpruefung.md)
dokumentieren den Abgleich mit den offiziellen Regeln und die noch offenen
Prüfschritte.

Die Baseline des PDF-Zweigs läuft zusätzlich mit `npm test`. Der Browser-Test
prüft die synthetischen PDF-Fixtures in Chromium sowie Dateiwechsel, Abbruch,
Fehler bei deaktiviertem CSS, verzögerte Dateizugriffe und die XML-Anzeige.
Er liest die JSON-, XML- und Anlagendownloads im Speicher und schlägt bei
externen Anfragen fehl. Mit dem deutschen Komplettpaket 2.6.0 prüft er
zusätzlich, dass das Aufmaß und der gescannte Rapport des Elektron-Musters
sichtbar sind und sich bytegenau speichern lassen.
Chromium blockiert in diesem Test und im veraPDF-Abgleich
zusätzlich native Downloads. Diese Einstellung gilt nur für den Testbrowser.

Die erzeugten Testdateien und JSON-Berichte liegen im Git-ignorierten
Verzeichnis `.test-artifacts/pdf-browser/` im Viewer-Checkout. Ein weiterer
Lauf ersetzt den Bericht pro Testfall unter demselben Namen. Der Browser-Test
gibt den Pfad aus. Für einen separaten Vergleichsstand dient `--snapshot`.

```sh
npm run test:pdf-browser -- "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE"
```

`PDFJS_CHECKOUT` bezeichnet einen Checkout des in
[`vendor/pdfjs/manifest.json`](vendor/pdfjs/manifest.json) festgelegten Forks
mit installiertem Puppeteer. Alternativ genügt ein Verzeichnis mit
`node_modules/puppeteer`. Der Browser-Test nutzt die im Viewer enthaltenen
PDF.js-Dateien. Der Lauf wurde mit Node.js 24.22.3, Chromium 158.0.8127.36
und Puppeteer 25.10.0 auf Basis von `a3d83b2` geprüft.

### PDF.js-Zusatztests mit Chromium und Mustang

Dieser Lauf benötigt einen sauberen Checkout des im
[`manifest.json`](vendor/pdfjs/manifest.json) festgelegten PDF.js-Commits,
Chromium und [Mustang mit JDK 17+](#mustang-ausschließlich-als-entwicklungsreferenz).
`java` muss im Suchpfad liegen. Die beiden PDF.js-Builds einmal pro Stand
im Fork erstellen und den Test aus dem Viewer starten:

```sh
(
  set -e
  cd "$PDFJS_CHECKOUT"
  git submodule update --init -- packages/pdfa-validator
  npm ci
  npx gulp generic
  npx gulp generic-legacy
)
npm run test:pdfjs-extras -- "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE"
```

Chromium führt beide `PredictorStream`-Tests aus. Unter Node überspringt
PDF.js den Bildtest mit `OffscreenCanvas`. Anschließend läuft die gesamte
Testdatei für eingebettete Dateien einschließlich des Browser-Workers und
des Vergleichs von sechs Test-PDFs mit Mustang/PDFBox. Der Befehl schlägt
fehl, wenn ein erforderlicher Test fehlt oder übersprungen wird.
Der normale Viewer benötigt weder Java noch Mustang.

### 157 zusätzliche Ablehnungen mit veraPDF abgleichen

Im [Gesamtvergleich](docs/zugferd-vollpruefung.md#gesamtvergleich-und-offene-prüfungen)
akzeptiert veraPDF 1.30.2 diese 157 synthetischen Testdateien. Der Viewer
meldet in jeder mindestens einen belegbaren Verstoß. Das [Manifest](tests/fixtures/pdfa-strict.json)
enthält die SHA-256-Prüfsummen, 72 Prüfungen mit Profil 3b und 85 mit 3u
sowie die erwarteten Fehlerkennungen. Die Tests erzeugen die PDFs lokal.

```sh
node --test tests/pdfa-strict*.test.mjs
npm run test:pdfa-strict -- "$VERAPDF"
```

Der [Abgleich](tools/compare-pdfa-strict.mjs) verlangt für jede Eingabe
einen vollständigen Viewer-Bericht mit genau den erwarteten Fehlern und
eine erfolgreiche Prüfung durch veraPDF. Er bricht auch ab, wenn eine Datei
fehlt oder das Profil wechselt. Bei 119 Dateien betreffen die Fehler allein
das PDF-Grundformat, bei 35 allein die PDF/A-Profilregeln und bei drei beides.

| Testgruppe | Dateien | Ergebnis der Gegenprüfung |
| --- | ---: | --- |
| [Schriften und CMaps](docs/pdfa-streng-schriften.md) | 72 | Ein falscher Einzelbefund bei zwei gleichen, aber unzulässigen `/WMode`-Werten wurde korrigiert. |
| [JPEG 2000 und Bildressourcen](docs/pdfa-streng-jpx.md) | 66 | Unter anderem fehlen Bilddaten, Kanäle oder eine aufgerufene Ressource. |
| [Signaturen und Berechtigungen](docs/pdfa-streng-signaturen.md) | 12 | Die Prüfungen betreffen Struktur und Zuordnung der Signaturdaten. |
| [Ressourcen, Bildmasken und Farben](docs/zugferd-vollpruefung.md#strengere-befunde-bei-ressourcen-bildmasken-und-farben) | 7 | Die gezielte Korrektur des jeweiligen Fehlers beseitigt die Ablehnung. |

### 34 mögliche PDF/A-Fehlbestätigungen mit veraPDF abgleichen

Im [Ausgangsstand](https://github.com/Streetblock/zugferd-pdf-viewer/commit/a0298353ff952279472fe7b19c1e01b462c2ca61)
lehnte veraPDF 34 PDFs ab, bei denen der Viewer keine fehlgeschlagene oder
offene ISO-Einzelregel meldete. Das Gesamturteil lautete bereits damals
`partial`. Das [Manifest](tests/fixtures/pdfa-critical.json) fixiert die
Dateien mit SHA-256, dem jeweiligen Prüfprofil und den getrennten Erwartungen
für Viewer und veraPDF 1.30.2. Die Tests erzeugen alle PDFs lokal.

```sh
node --test tests/pdfa-critical*.test.mjs
npm run test:pdfa-critical -- "$VERAPDF"
```

Der [Abgleich](tools/compare-pdfa-critical.mjs) prüft für beide Seiten die
vollständigen Fehlerlisten. Eine zusätzliche oder fehlende Ablehnung lässt
ihn scheitern. Die Nummern entsprechen der Reihenfolge im Manifest.

| Fälle | Befund des Viewers |
| --- | --- |
| 1–2 | Die beiden [Signaturen](docs/pdfa-struktur-gegenproben.md#abdeckung-der-signierten-revision) decken die Revision bis auf den eigenen Signaturwert ab. |
| 3–27 | Alle 25 PDFs scheitern an der [Gerätefarbe](docs/zugferd-vollpruefung.md#kalibrierung-bei-der-farbwahl). 24 verwenden unkalibriertes Grau, drei unkalibriertes CMYK, zwei davon beides. |
| 28–33 | Die [JPEG-2000-Gegenproben](docs/pdfa-jpx-gegenproben.md) bestätigen die Filterreihenfolge und unterscheiden Farbkanäle von Deckkraft. |
| 34 | Der [rein unsichtbare Text](docs/pdfa-struktur-gegenproben.md#rein-unsichtbarer-text) benötigt keine Glyphenkontur. |

Damit ergeben sich 25 Urteile `invalid` und neun `partial`. Die 16 abweichenden
Einzelurteile umfassen auch drei zusätzliche Beanstandungen der Farbtonfunktion
bei den Fällen 23–25. Die jeweiligen Funktionen stimmen nach Auflösen der
Referenzen und Dekompression überein. Alle drei PDFs scheitern an der Gerätefarbe.

### Eingebettete Dateien mit veraPDF abgleichen

Für den Vergleich von `6.8-4` die zwölf PDFs aus dem
[veraPDF-Korpus für PDF/A-3b](https://github.com/veraPDF/veraPDF-corpus/tree/bb75f4f0073d9350dfd058c0162a367e6fadf25e/PDF_A-3b/6.8%20Embedded%20files)
außerhalb des Repos bereithalten. Das
[Manifest](tests/fixtures/pdfa-embedded-files.json) legt die SHA-256-Werte,
die erwarteten Befunde und veraPDF 1.30.2 fest.

```sh
npm run test:pdfa-embedded -- "/pfad/zu/6.8 Embedded files" "$VERAPDF" --generated
```

Ohne `--generated` läuft nur der Originalkorpus. Mit dem Schalter kommen
gezielte [Gegenproben](tests/pdfa-associated-files-cases.mjs) hinzu.
`differences` weist abweichende Regelurteile aus. Die zwölf Originale
stimmen überein. Bei neun Varianten der drei [Miniaturbild- und
Maskenfälle](docs/zugferd-vollpruefung.md#miniaturbilder-und-soft-masks)
ist die abweichende Bewertung beider Prüfer im Test hinterlegt.
`localOnly` nennt die zusätzlichen Fälle, die nur die lokale
Fehlerbehandlung testen.

### Vollständige PDF/A-Berichte vor und nach einem Umbau vergleichen

Für den Vergleich müssen beide [FeRD-Archive](#ferd-regression-mit-originalmustern)
vorliegen. Im Viewer vor dem Umbau die Referenzdateien erzeugen und den
ersten Lauf abschließen. Für den zweiten Lauf nur den zu prüfenden Code oder
PDF.js-Build wechseln. Testdaten, Testskript und Laufzeitversionen beibehalten.

```sh
node tools/prepare-pdfa-3u-reference.mjs
npm run test:pdf-browser -- "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  --snapshot .test-artifacts/vorher.jsonl

# Nach dem Umbau
npm run test:pdf-browser -- "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  --snapshot .test-artifacts/nachher.jsonl
cmp .test-artifacts/vorher.jsonl .test-artifacts/nachher.jsonl
```

Jeder Lauf vergleicht zuerst den vollständigen Bericht aus Chromium mit
dem aus Node. Pro Fall schreibt er den Namen und das Ergebnis von
`validatePdfA` samt SHA-256 der Eingabe, Regelstatus, Fundstellen, Begründungen
und Zählern in eine Zeile. Zu den regulären Browserfällen kommen die
PDF/A-3u-Referenzen und die Original-PDFs beider Archive hinzu. Für die
Originale ist die jeweils deklarierte PDF/A-Stufe im Test festgelegt.
Die Berichte bleiben lokal. Das Skript überschreibt keine vorhandene Datei.
Nur Dateien aus erfolgreich abgeschlossenen Läufen vergleichen.

Beim Auslagern der Typ-4-Analyse ergaben der
[Ausgangsstand mit bisherigem Worker](https://github.com/Streetblock/zugferd-pdf-viewer/commit/5b4eaaefb0fb889be60b5d51cd1028a3f2b9ec3e)
und der Worker aus `f7fcc42ae` bytegleiche Berichte. Die 1.046 regulären Fälle,
338 Referenzfälle und 118 Original-PDFs ergaben 1.502 Berichte zu 1.183
unterschiedlichen Eingabedateien. Der Vergleich belegt unveränderte Befunde
für diese Testmenge. Die PDF/A-Regelabdeckung bleibt unvollständig.

### PDF/A-Dictionaries mit veraPDF vergleichen

Mit einem aktuellen [Browser-/Node-Bericht](#vollständige-pdfa-berichte-vor-und-nach-einem-umbau-vergleichen)
lassen sich die Prüfungen für Berechtigungen, Grafikzustände, Halbtonraster,
Bild- und Form-XObjects sowie Schriftangaben reproduzieren.

```sh
node tools/compare-pdfa-dictionaries.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/pdfa-dictionaries.json
```

Chromium und Node prüfen alle 254 Gegenproben. Der Vergleich mit
veraPDF 1.30.2 umfasst 82 Dateien im Profil 3b und 171 im Profil 3u. Bei
`font-dictionary-cid-no-base.pdf` bricht diese veraPDF-Version intern ab,
wenn sie den fehlenden Schriftnamen des CID-Descendants auswertet.
Der lokale Test verlangt für diese Datei den Fehler `6.2.11.2-3`.

Bei 219 der 253 vergleichbaren Dateien stimmen die Fehlerlisten überein.
Das schließt fünf leere Signaturplatzhalter ein, bei denen beide Prüfer
Zertifikat und SignerInfo beanstanden. Für die übrigen 34 legt das Skript
die jeweiligen Differenzen pro Datei und Richtung fest. Dazu zählen beschädigte
Breitenangaben, aus denen sich kein sicherer Zahlenwert ableiten lässt.
Bei 15 der 114 neuen Schriftproben weichen die Fehlerlisten ab. Sechsmal
beanstandet der Viewer zusätzlich eine unvollständige CID-Liste, eine
ungültige Schreibrichtung oder ausschließlich symbolische Kodierungseinträge.
Acht Vergleiche bleiben mangels eindeutiger Daten offen. Ein weiterer
Fall betrifft ausschließlich unsichtbaren Text im Render-Modus 3.
Der Viewer beanstandet direkt gezeichnete 8-Bit-Schablonen sowohl im
Bildstream als auch im Inline-Bild. Nach
[ISO 32000-1, Tabelle 89](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=215)
ist für eine Schablone bei angegebener Bittiefe nur ein Bit zulässig.
Der Abgleich schlägt bei neuen oder weggefallenen Differenzen fehl.

### Anwendbarkeit von PDF/A-Regeln mit veraPDF vergleichen

Für 13 Regeln zu Sonderfarben, ICCBased-CMYK, eingebetteten Kodierungs-CMaps,
JPEG 2000 und Signaturen ermittelt der Viewer, ob Prüfobjekte vorkommen.
Die [Regelübersicht](docs/zugferd-vollpruefung.md#abdeckung-der-pdfa-regeln)
beschreibt die Grenzen der inhaltlichen Prüfungen für alle 13 Regeln.
Ein Fund und ein positives Prüfergebnis werden getrennt ausgewiesen.

Mit dem gleichen [Browser-/Node-Bericht](#vollständige-pdfa-berichte-vor-und-nach-einem-umbau-vergleichen)
lässt sich die Objektzählung reproduzieren.

```sh
node tools/compare-pdfa-applicability.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/pdfa-applicability.json
```

Chromium und Node prüfen 79 Gegenproben. Bei zwei beschädigten
`/Encoding`-Einträgen und einer reparierten Querverweistabelle liefert
veraPDF 1.30.2 keinen verwertbaren Prüfbericht. Für die übrigen 76 Dateien
prüft das Skript alle 988 Zähler aus `--success` gegen die Testvorgaben.
Bestandene und fehlgeschlagene Einzelprüfungen zählen gleichermaßen.
Ein fehlender Zähler oder ein vom Viewer ausgeschlossenes Prüfobjekt,
das veraPDF geprüft hat, lässt den Abgleich scheitern.

### Signaturregeln mit veraPDF im Profil 3u vergleichen

Der [Signaturvergleich](tools/compare-signature-rules.mjs) prüft
`6.4.3-1` bis `-3` anhand des
[Browser-/Node-Berichts](#vollständige-pdfa-berichte-vor-und-nach-einem-umbau-vergleichen).
Für jede Datei sind die Urteile beider Prüfer und die Zahl der Einzelprüfungen
von veraPDF 1.30.2 festgelegt.

```sh
node tools/compare-signature-rules.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/signature-rules.json
```

Zu [22 Fällen zur Anwendbarkeit](tests/pdfa-signature-applicability-cases.mjs)
kommen [66 Gegenproben](tests/pdfa-signature-rules-cases.mjs). Eine davon
enthält eine mit OpenSSL geprüfte, selbstsignierte Testsignatur. Die übrigen
Varianten testen gezielt einzelne Strukturen. Vier defekte `/ByteRange`-Angaben
und ein beschädigter Querverweis liefern bei veraPDF keinen auswertbaren
Bericht. Diese fünf Fälle bleiben im Browser- und Node-Test.

Für 83 Dateien stimmen 186 von 249 Regelurteilen überein. Die 63 Unterschiede
in 32 Dateien verteilen sich wie folgt.

| Viewer | veraPDF | Anzahl | Beispiele |
| --- | --- | ---: | --- |
| offen | keine Einzelprüfung | 32 | Unlesbare Verweise, unvollständige Feldbäume |
| offen | bestanden oder Fehler | 8 | Indirekte Werte, ungeklärte ASN.1-Kodierung |
| Fehler | bestanden | 16 | Falscher Aussteller oder falsche Seriennummer, zweites DER-Objekt, reelle Bereichsgrenzen |
| Fehler | keine Einzelprüfung | 4 | Fehlender Signaturwert oder falscher Objekttyp |
| bestanden | Fehler | 3 | Direkter Signaturwert als Dictionary, lückenlos aufgeteilte Bytebereiche, lesbare SignerInfo-Anzahl bei defektem Zertifikat |

Der Viewer prüft die Signaturstruktur. Bei einer Gegenprobe mit geändertem
kryptografischem Signaturwert bleiben die drei Struktururteile bewusst
unverändert. Sie belegen weder die Echtheit des Dokuments noch das Vertrauen
in den Unterzeichner.

### CID-Obergrenze mit veraPDF im Profil 3u vergleichen

Der [CID-Abgleich](tools/compare-cid-limit.mjs) prüft für `6.1.13-10` den
[Browser-/Node-Bericht](#vollständige-pdfa-berichte-vor-und-nach-einem-umbau-vergleichen)
gegen die erwarteten Einzelurteile und Prüfzähler von veraPDF 1.30.2.

```sh
node tools/compare-cid-limit.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/cid-limit.json
```

Zu den [14 bisherigen CMap-Fällen](tests/pdfa-cmap-applicability-cases.mjs)
kommen [70 Gegenproben](tests/pdfa-cid-limit-cases.mjs). Bei vier Dateien
bricht veraPDF ab. Sie bleiben im Browser- und Node-Test. Für die übrigen
80 Dateien enthält der Referenzbericht 84 Einzelprüfungen, da einige
Dateien mehrere CMaps verwenden und andere keine.

| Ergebnis für die CID-Obergrenze | Dateien |
| --- | ---: |
| Gleiches Urteil in beiden Validatoren | 56 |
| Viewer lässt die Prüfung wegen unklarer Zuordnungen oder lückenhafter Suche offen | 20 |
| Viewer meldet einen Verstoß, veraPDF besteht die Prüfung | 4 |

Die vier zusätzlichen Fehler betreffen zwei Ersatz-CIDs über 65535
(`notdefchar` und `notdefrange`), die CID 4294967297 und einen Bereich bis
CID 2147483649. Die [Regelübersicht](docs/zugferd-vollpruefung.md#abdeckung-der-pdfa-regeln)
erklärt den Umgang mit mehrdeutigen Mehrbyte-Bereichen.

Bei `cmap-applicability-excessive-cid.pdf` ist die Ziel-CID 65536
der einzige nachgewiesene Verstoß. Das PDF wechselt mit der neuen Prüfung
von `partial` auf `invalid`.

### Sonderfarben und Überdruck mit veraPDF im Profil 3b vergleichen

Der [Farbvergleich](tools/compare-color-rules.mjs) verwendet den vollständigen
[Browser-/Node-Bericht](#vollständige-pdfa-berichte-vor-und-nach-einem-umbau-vergleichen)
und die lokale veraPDF-CLI 1.30.2. Er prüft für jede Datei die vier
Einzelurteile beider Validatoren. Null Prüfobjekte sind ein eigener Befund.

```sh
node tools/compare-color-rules.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/color-rules.json
```

Zu den [24 Fällen zur Anwendbarkeit](tests/pdfa-color-applicability-cases.mjs)
kommen [77 Gegenproben](tests/pdfa-color-rules-cases.mjs). Von 404 Regelpaaren
stimmen 366 überein. Bei 32 bleibt die lokale Prüfung offen, beispielsweise
wegen widersprüchlicher ICC-Angaben, unlesbarer Ressourcen oder der
Farbwahl in Type-3-Zeichenprogrammen.

In `color-applicability-stroke.pdf` fehlt die Definition für die Sonderfarbe
`/Ink`. Der Viewer meldet dafür wie veraPDF einen Verstoß gegen
`6.2.4.4-1`. Die Kalibrierung der Gerätefarben ist eine
[gesonderte Prüfung](#34-mögliche-pdfa-fehlbestätigungen-mit-verapdf-abgleichen).

Bei sechs Einzelurteilen ergeben sich gegensätzliche Ergebnisse.

| Fall | Viewer | veraPDF 1.30.2 |
| --- | --- | --- |
| Eine Form malt beim zweiten Aufruf mit geändertem Überdruckzustand | Verstoß | bestanden |
| Eine direkt gemalte Bildmaske verwendet die aktuelle ICCBased-CMYK-Füllfarbe mit aktiviertem Überdruck und Modus 1 | Verstoß | bestanden |
| Der Schlüssel in `/Colorants` stimmt, der Farbname im zugehörigen Separation-Array weicht ab | Verstoß | bestanden |
| Gleiche Farbtonfunktion als direktes oder indirektes Objekt, auch bei einer verschachtelten Referenz (zwei Fälle) | bestanden | Verstoß |
| Gleiche Funktionsdaten im ungefilterten und im Flate-komprimierten Stream | bestanden | Verstoß |

Die [Regelübersicht](docs/zugferd-vollpruefung.md#abdeckung-der-pdfa-regeln)
erklärt die Entscheidungen. Ändert sich einer der hinterlegten Befunde,
schlägt der Vergleich fehl.

### JPEG 2000 mit veraPDF im Profil 3b vergleichen

Der PDF/A-3u-Referenzsatz enthält keine JPX-Bildstreams. Der gezielte
[Regelvergleich](tools/compare-jpx-rules.mjs) nutzt den vollständigen
[Browser-/Node-Bericht](#vollständige-pdfa-berichte-vor-und-nach-einem-umbau-vergleichen)
und die lokale veraPDF-CLI 1.30.2 mit Java.

```sh
node tools/compare-jpx-rules.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/jpx-rules.json
```

Zu den 131 bisherigen JP2-Fällen kommen 19 Fälle zur Anwendbarkeit und
[42 gezielte Gegenproben](tests/pdfa-jpx-rules-cases.mjs). Für alle 192
Dateien prüft das Skript die Ergebnisse beider Validatoren für jede der
fünf Regeln `6.2.8.3-1` bis `-5`. Null Einzelprüfungen in veraPDF zählen
als `not-applicable`. Die [Erwartungen](tests/pdfa-jpx-reference-cases.mjs)
halten auch bekannte Unterschiede fest. Neue oder weggefallene Unterschiede
lassen den Abgleich scheitern.

Mit veraPDF 1.30.2 stimmen 791 von 960 Regelpaaren überein. Die übrigen
169 verteilen sich auf 51 Testfälle. Das sind gezielt konstruierte
Grenzfälle, aus denen sich keine Fehlerquote für Rechnungen ableiten lässt.

| Viewer | veraPDF | Anzahl | Grund |
| --- | --- | ---: | --- |
| offen | bestanden, verletzt oder kein Prüfobjekt | 148 | Unter anderem unvollständige Bilddaten, unklare Auswahl der Farbdefinition oder eine nicht abgeschlossene Suche |
| bestanden | kein Prüfobjekt | 5 | Alle fünf Regeln für das Vorschaubild unter `/Thumb` |
| bestanden | verletzt | 14 | Zehn Befunde nach Flate- oder ASCIIHex-Dekodierung, drei bei Grau mit Alpha, einer bei vorzeichenbehafteten 8-Bit-Werten |
| verletzt | bestanden | 2 | Zwei verbleibende Farbkanäle nach Abzug der Deckkraftkanäle bzw. verschiedene Farbkanaltiefen im SIZ-Marker |

Die Auswertung von Vorzeichen und Kanalrollen folgt
[ITU-T T.800, Anhang I, Tabellen I.6 und I.16](https://www.itu.int/rec/dologin_pub.asp?id=T-REC-T.800-201906-S%21%21PDF-E&lang=f&type=items).

Für den Vergleich der bisherigen Alpha- und Codestream-Prüfungen vor und
nach einer Änderung das folgende Skript im jeweiligen Quellstand ausführen.

```sh
node tools/compare-jpx-reference.mjs .test-artifacts/vorher.jsonl "$VERAPDF" \
  > .test-artifacts/jpx-vorher.json
node tools/compare-jpx-reference.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/jpx-nachher.json
cmp .test-artifacts/jpx-vorher.json .test-artifacts/jpx-nachher.json
```

Das Skript erzeugt die JPEG-2000-Testdateien erneut im temporären Verzeichnis
und prüft für jeden Fall den Namen, den SHA-256-Wert, die PDF/A-Stufe und
die erwarteten lokalen Befunde. Der Bericht stellt die lokalen Befunde dem
veraPDF-Ergebnis gegenüber. Ein erfolgreicher Lauf erlaubt Unterschiede
im Prüfumfang. `cmp` zeigt, ob sich die Ergebnisse beim Umbau geändert haben.

Die 43 Alpha-, 54 Codestream- und 34 Fälle mit offenem Tile-Part umfassen
128 unterschiedliche PDF-Dateien. Beim Wechsel von `d5765ed14` auf
`256ec1fdb` im PDF.js-Fork änderten sich drei von 1.552 Browser- und
Node-Berichten. Alle drei betreffen JPEG 2000. Bei zwei Bildern ist die
Transparenz belegt, obwohl die Vormultiplikation unklar bleibt. Für beide
fehlt der erforderliche Blendfarbraum der Seite (`6.2.10-2`). Im dritten
Fall enthält der Stream nur die JPEG-2000-Kodierung ohne den erforderlichen
Dateirahmen. Beide JPX-Prüfungen schlagen fehl.

| veraPDF 1.30.2 | Viewer meldet `partial` | Viewer meldet `invalid` |
|---|---:|---:|
| PDF/A-3b bestanden | 54 | 62 |
| PDF/A-3b nicht bestanden | 5 | 10 |

Die fünf Fälle mit `partial` in der letzten Zeile
betreffen vier verschiedene PDFs und die Regeln
`6.2.8.3-1` und `6.2.8.3-5`. Drei Fälle haben einen vorgeschalteten
Flate-Filter, einer einen ASCIIHex-Filter und einer Grau mit Alpha.
Nach dem Entfernen der äußeren Filter sind die JP2-Daten bytegleich
mit ihren direkten Gegenproben. Beim Graubild belegt `cdef` einen
Farbkanal und einen Deckkraftkanal. Der Viewer bewertet die fünf
JPEG-2000-Regeln bei diesen Dateien als bestanden.
Die [Gegenproben im Validator](https://github.com/Streetblock/pdfa-validator/tree/e47bc8f4efd9b52a2650ce5bc29905e70b951b76#jpeg-2000-reference-cases)
dokumentieren die Unterschiede. Bei den 62 Gegenproben melden die lokalen Prüfungen Fehler in
Kanaldefinitionen, Masken oder der Codestream-Struktur. `partial` lässt
die vollständige Konformität offen.

### Type 1 mit veraPDF im Profil 3u vergleichen

Der reguläre Referenzsatz enthält 46 der 121 gezielten Type-1-Fälle.
Der zusätzliche Lauf prüft auch die übrigen 75 Fälle, darunter beschädigte
Konturen, unvollständige Counter-Gruppen und mehrdeutige `OtherSubrs`.
Er nutzt dieselben vollständigen Browser-/Node-Berichte und dieselbe
lokale veraPDF-CLI wie der JPEG-2000-Vergleich.

```sh
node tools/compare-type1-reference.mjs .test-artifacts/vorher.jsonl "$VERAPDF" \
  > .test-artifacts/type1-vorher.json
node tools/compare-type1-reference.mjs .test-artifacts/nachher.jsonl "$VERAPDF" \
  > .test-artifacts/type1-nachher.json
cmp .test-artifacts/type1-vorher.json .test-artifacts/type1-nachher.json
```

Das Skript prüft die lokalen Regelerwartungen und stellt die Befunde den
von veraPDF gemeldeten Fehlern gegenüber. Beim Wechsel von `956daa7b9` auf
`b38b01a33` im PDF.js-Fork waren alle 121 Vergleiche und alle 1.502
vollständigen Berichte vor und nach der Auslagerung bytegleich.

Für `6.2.11.4.1-2` meldete der Viewer bei der Auslagerung 46-mal `pass`,
33-mal `fail`, 41-mal `unknown` und einmal `not-applicable`. veraPDF 1.30.2
akzeptierte 120 der 121 Dateien. Bei `composition-type1-seac-bad-width.pdf`
meldete veraPDF einen Fehler in `6.2.11.5-1` und der Viewer in
`6.2.11.4.1-2`. Die übrigen 32 lokalen Fehler betreffen gezielte
Gegenproben, die veraPDF akzeptierte.

### PDF/A-3u mit veraPDF abgleichen

Der optionale Entwicklertest nutzt dieselbe Chromium- und Puppeteer-Einrichtung
wie der Browser-Test. Zusätzlich benötigt er das lokale FeRD/AWV-ZIP und die
veraPDF-CLI 1.30.2 mit Java. `VERAPDF` enthält den Pfad zur Kommandozeile.
[veraPDF-Releases](https://software.verapdf.org/rel/1.30/) ·
[Installationsanleitung](https://docs.verapdf.org/install/)

```sh
node tools/prepare-pdfa-3u-reference.mjs
npm run --silent test:pdfa-reference -- tests/fixtures/pdfa-3u-reference.json \
  .test-artifacts/pdfa-3u-reference "$VERAPDF" "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  > .test-artifacts/pdfa-3u-comparison.json
```

Der erste Befehl erzeugt für den Hauptvergleich 388 Test-PDFs aus zwei
unveränderten FeRD-Mustern und gezielten Varianten. Die Dateihashes und
erwarteten Befunde stehen im
[Testmanifest](tests/fixtures/pdfa-3u-reference.json). Die Auswertung vergleicht
alle Fehler-IDs und die vorgegebenen Einzelbefunde auf denselben Dateibytes.
Der JSON-Bericht hält PDF/A-Stufe, Versionen, Dateihashes und Fundstellen fest.
Eine Abweichung von den erwarteten Befunden führt zu einem Fehler im Testlauf.

Die sieben Vergleichsreihen umfassen 739 Fälle. Einige PDFs kommen in
mehreren Reihen vor. Alle Reihen erfassen je Datei unter `browser.openFontRules`
sämtliche Schriftregeln (`6.2.11.*`, `PDF-FONT-FLAGS`,
`PDF-FONT-FLAGS-RESERVED` und `PDF-FONT-REPERTOIRE`) mit Status `unknown`, einschließlich
Fundstelle und verfügbarer Begründung. Ein neuer, entfallener oder anders
bewerteter offener Befund erfordert eine Überprüfung des Manifests.
Bei 36 der 388 Hauptfälle ist wegen eingeschränkt lesbarer Inhalte,
Inline-Bilder, Anmerkungen oder Muster die Schriftverwendung offen.
Das Manifest hält dort alle 24 Schriftregeln aus Abschnitt 6.2.11
als `unknown` fest. In den sieben Reihen bleibt der Breitenvergleich
bei insgesamt 168 Fällen offen. Neben den 36 Fällen mit unklarer
Schriftverwendung fehlen bei 132 Fällen eindeutige Glyphen- oder
Breitenangaben. Die bisherigen Fehlerlisten und Ablehnungen bleiben
in allen 739 Fällen unverändert.
Die Zusammenfassung `summary` zählt die betroffenen Fälle insgesamt (`all`),
unter den von veraPDF akzeptierten Dateien (`referenceCompliant`) und unter
den Dateien mit Viewer-Status `partial` (`browserPartial`). Innerhalb jeder
Gruppe zählt `withOpenFontRules` eine Datei einmal, `byRule` zählt sie
für jede betroffene Regel. `differentDecisions` nennt die Dateien, bei denen
nur einer der beiden Prüfer die Datei ablehnt. `partial` lässt die vollständige
PDF/A-Konformität offen.

Bei zwölf TrueType-Dateien prüft der Abgleich die Kodierung und die
Glyphenabdeckung zusätzlich zur Unicode-Zuordnung. Drei Dateien haben
ein Kodierungswörterbuch ohne `/BaseEncoding`. Bei einer weiteren fehlt
die über `/Differences` ausgewählte Glyphe B. Eine fünfte Datei verbindet
eine fehlende Basiskodierung mit einem unzulässigen Unicode-Zielwert.
Bei einer sechsten fehlen die PDF-Kodierung, eine geeignete native Tabelle
und eine explizite Unicode-Zuordnung. Zwei Dateien belegen die Glyphen über
eine native Macintosh-Tabelle, ohne eine Unicode-Quelle im PDF bereitzustellen.
Eine weitere enthält ein leeres `/Differences`-Array ohne Basiskodierung
und ohne Schriftprogramm. Die drei Gegenproben verwenden WinAnsi oder MacRoman.

Weitere 46 TrueType-Dateien prüfen unter anderem `/Flags 0` und `/Flags 36`,
Glyphenindizes außerhalb der Schrift, Windows-Format 0 und doppelte
`cmap`-Einträge. 35 dieser Dateien hatten zuvor trotz eines veraPDF-Fehlers
den Status `partial`. Elf Gegenproben sichern die Fälle ab, die veraPDF
akzeptiert. In 24 dieser 46 Dateien erkennt der Worker zusätzlich zur
fehlerhaften Kodierung eine fehlende Glyphenzuordnung. Bei 19 fehlt die
native Tabelle, bei fünf der exakte Glyphenname.

Das Hauptmanifest verzeichnet vier Dateien mit `expectedMissingFailures`
und 50 mit `expectedAdditionalFailures`. Eine Datei gehört zu beiden Gruppen.
Jede zusätzliche oder entfallene Abweichung lässt den Test fehlschlagen.
Bei beiderseitiger Ablehnung muss mindestens eine Fehler-ID übereinstimmen.

- Bei 14 Dateien widerspricht die deklarierte Klasse dem
  [eingebetteten Zeichenvorrat](docs/zugferd-vollpruefung.md#zeichenvorrat-der-eingebetteten-schrift).
  veraPDF akzeptiert neun davon. Bei den übrigen fünf scheitern beide
  Prüfer zusätzlich an der Unicode-Zuordnung.
- Bei je 18 Dateien mit `/Flags 0` und `/Flags 36` erkennt der Viewer
  [widersprüchliche Schriftkennzeichen](docs/zugferd-vollpruefung.md#schriftkennzeichen-im-fontdescriptor).
  veraPDF 1.30.2 hat dafür keine eigene Regel. Acht der 18 Dateien mit
  `/Flags 0` akzeptiert veraPDF. Bei `ttf-zero-flags-notdefUnused.pdf`
  kommt ein zweiter Fehler hinzu. Der
  [unbenutzte Name `.notdef`](docs/zugferd-vollpruefung.md#notdef-bei-truetype)
  verletzt `6.2.11.6-2`. Die Datei ist bytegleich mit
  `more/nonsymFlag0-notdefUnused.pdf` im erweiterten TrueType-Vergleich.
- Bei `ttf-zero-flags-std.pdf` beanstandet der Viewer die unzulässige
  `/StandardEncoding`. veraPDF 1.30.2 bricht beim Lesen der Kodierung
  des Schriftprogramms ab. Das eingebettete `/FontFile2` ist vorhanden
  und die Auswahl von `.notdef` ist nicht nachgewiesen. Die zusätzlichen
  Fehler `6.2.11.4.1-1` und `6.2.11.8-1` werden daher nicht übernommen.
- Bei `native-ttf-no-embedded-program.pdf` sind die fehlende Einbettung
  und die unzulässige Basiskodierung belegt. Für Code 65 ergibt sich aus
  dem [Kodierungswörterbuch](docs/zugferd-vollpruefung.md#implizite-truetype-namen)
  der Name `A` und damit U+0041. Nur veraPDF meldet `6.2.11.7.2-1`.
- Bei `xmp-serialization-malformed-xml.pdf` und
  `xmp-serialization-conflicting-rdf-subjects.pdf` ist die XML- bzw.
  RDF-Struktur fehlerhaft (`6.6.2.1-4`). Die Bytes sind gültiges UTF-8.
  Der Viewer lässt die Kodierungsregel `6.6.2.1-5` für das unlesbare
  XMP-Paket offen. veraPDF meldet beide Regeln als fehlerhaft.

Chromium und veraPDF melden denselben Regelfehler, wenn beim synthetischen
CID-Font die Zuordnung für einen verwendeten Code oder die gesamte ToUnicode-CMap
fehlt. Beim fehlenden, unbenutzten Code bestehen beide diese Regel. Drei
weitere Fälle prüfen fortlaufende und einzeln aufgelistete Zielwerte in
`bfrange` sowie einen verwendeten Code außerhalb der Zuordnung. Acht Fälle
prüfen erlaubte und unzulässige Unicode-Zielwerte in Einzel- und
Bereichszuordnungen.
Sechs weitere Fälle prüfen die Präfixe der PDF/A-Kennung einschließlich
optionaler Angaben und eines Elements im Standardnamensraum.
Vier Fälle prüfen unzulässige Präsentations- und Anforderungseinträge im
Katalog und auf Seiten.
Fünf Fälle prüfen den Metadatenstrom im Dokumentkatalog. Neun weitere
Gegenproben behandeln fehlende, leere und doppelte Namen von Ebenenkonfigurationen
sowie verbotene `/AS`-Einträge in Standard- und Alternativkonfigurationen.
Fünf Fälle prüfen XMP-Paketköpfe im Katalog, auf Seiten und in Form-XObjects.
Sechs Fälle vergleichen vollständige und unvollständige `/Order`-Listen,
einschließlich verschachtelter Listen und einer neueren PDF-Revision.
Sieben weitere Fälle prüfen XMP/RDF-Serialisierung und UTF-8-Kodierung.
18 Fälle prüfen Streamlängen, Zeilenumbrüche, externe Schlüssel und Filter.
Sie umfassen indirektes `/Length`, komprimierte Nutzbytes und einen
Querverweisstream ohne abschließenden Zeilenumbruch.
18 weitere Fälle prüfen PDF-Hexadezimalstrings und Inline-Bildfilter in
Dateiobjekten, Seiteninhalten, Form-XObjects und Anmerkungsdarstellungen.
18 Fälle prüfen physische Objektgrenzen und PDF-Namen mit gültigen oder
ungültigen UTF-8-Bytes in Separation, DeviceN und Strukturtypen.

### Erweiterter TrueType-Vergleich

`node tools/prepare-pdfa-3u-reference.mjs` erzeugt auch 246 TrueType-Proben
mit 243 unterschiedlichen Bytefolgen. Die beiden Testreihen variieren unter
anderem die ursprünglichen Schrifttabellen, die PDF-Kodierung, `ToUnicode`,
die Einbettung und unsichtbaren Text. Einige Fälle kommen auch im
Hauptvergleich vor. Die Fallzahlen dürfen daher nicht addiert werden.

```sh
npm run --silent test:pdfa-reference -- tests/fixtures/pdfa-truetype-reference.json \
  .test-artifacts/pdfa-truetype-reference "$VERAPDF" "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  > .test-artifacts/pdfa-truetype-comparison.json
```

`npm test` erzeugt die Proben im Speicher und vergleicht den Viewer mit den
[festgeschriebenen Prüfergebnissen](tests/fixtures/pdfa-truetype-reference.json).
Der obige Befehl prüft die gleichen Dateibytes erneut mit veraPDF 1.30.2 und Chromium.
Der Bericht zeigt fehlende und zusätzliche Fehler-IDs je Datei. Doppelte
Regelkennungen führen auch bei widersprüchlichen Statusangaben zum
Testfehler. Nur die explizit hinterlegten Unterschiede sind zulässig.
Auch nach einer Korrektur muss das Manifest aktualisiert werden. Wenn beide
Prüfer die Datei ablehnen, muss mindestens eine gemeinsame Fehler-ID bleiben.

Die Fehlerlisten stimmen bei 177 von 246 Proben vollständig überein.
Beide Prüfer lehnen 182 Proben ab, davon 59 mit unterschiedlichen
Einzelbefunden. Von den 64 durch veraPDF akzeptierten Dateien erhalten
54 im Viewer `partial`. Der Viewer lehnt acht wegen `/Flags 0` und drei
wegen eines unbenutzten `.notdef`-Eintrags ab. Eine Datei enthält beide Fehler.

Bei 189 der 246 Proben bleibt mindestens eine Schriftregel offen. Das
betrifft auch 39 der 64 von veraPDF akzeptierten Proben. Bei 32 ist der
Zeichenvorrat ungeklärt, bei 19 die Verwendung von `.notdef`, bei 13 die
Kodierung und bei jeweils neun die Glyphenabdeckung und der Breitenvergleich.
Von den 54 Dateien mit `partial` haben 31 offene Schriftbefunde.
Mehrere Regeln können dieselbe Datei betreffen.

Die 69 abweichenden Fehlerlisten verteilen sich auf folgende Gruppen.
Drei Proben mit fehlerhaften Schriftkennzeichen kommen auch bei
`.notdef` oder `/StandardEncoding` vor.

| Fälle | Beobachtung |
| ---: | --- |
| 38 | Bei je 19 Dateien mit `/Flags 0` und `/Flags 36` meldet nur der Viewer den [Verstoß gegen Tabelle 123](docs/zugferd-vollpruefung.md#schriftkennzeichen-im-fontdescriptor). 36 dieser Proben sind auch im Hauptvergleich enthalten. |
| 8 | [Auswertung zu `.notdef`](docs/zugferd-vollpruefung.md#notdef-bei-truetype) bestätigt die verbotene Verwendung. Die Unicode-Zuordnung fehlt. U+0000 stammt aus der internen Tabelle von veraPDF. Bei `badGid-notdef.pdf` betrifft der defekte Index den Buchstaben A. |
| 8 | Unter `more/` beanstandet der Viewer den Namen `.notdef` in vier benutzten und vier unbenutzten Zuordnungen. Drei Dateien mit unbenutzter Zuordnung lehnt allein der Viewer ab. Bei der vierten fehlt auch das Schriftprogramm. |
| 12 | [Gegenproben zu `/StandardEncoding`](docs/zugferd-vollpruefung.md#standardencoding-bei-truetype) bestätigen den Kodierungsfehler und acht fehlende Unicode-Zuordnungen. Elf Meldungen über fehlende Einbettung widersprechen den Schriftbytes. Für zwölf Meldungen über `.notdef` fehlt der Nachweis. |
| 5 | [Fehlende Schriftprogramme](docs/zugferd-vollpruefung.md#truetype-ohne-schriftprogramm). Beide Prüfer erkennen die fehlende Einbettung. Nur der Viewer erkennt zusätzlich die fünf unzulässigen Namen in `/Differences`. |
| 1 | Bei `native-ttf-no-embedded-program.pdf` liefert die [implizite Kodierung](docs/zugferd-vollpruefung.md#implizite-truetype-namen) den Namen `A`. veraPDF meldet zusätzlich eine fehlende Unicode-Zuordnung. Die Probe kommt auch im Hauptvergleich vor. |

Der Bericht erfasst mit `reference.trueTypeEncodingError`, ob veraPDF beim
Lesen der TrueType-Kodierung abbricht. Die Manifeste erwarten diesen
Lesefehler nur bei den zwölf geprüften Dateien und der bytegleichen Probe
im Hauptvergleich. Fehlt er oder tritt er neu auf, schlägt der Vergleich
fehl. Die Diagnose ändert weder die PDF/A-Befunde noch die Liste der
erwarteten Unterschiede.

### Gegenproben zu .notdef

Nach `node tools/prepare-pdfa-3u-reference.mjs` stehen 18 zusätzliche
Vergleichsfälle bereit. Für jede der acht Schriften wird der Code `0x41`
einmal auf U+0041 und einmal auf U+0000 abgebildet. Zwei Kontrollen
trennen den Zielwert von der Glyphenauswahl und dem defekten Index für A.

```sh
npm run --silent test:pdfa-reference -- tests/fixtures/pdfa-notdef-reference.json \
  .test-artifacts/pdfa-notdef-reference "$VERAPDF" "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  > .test-artifacts/pdfa-notdef-comparison.json
```

Beide Prüfer lehnen alle 18 Proben ab. Bei drei stimmen die Fehlerlisten
überein. Bei 15 beanstandet nur der Viewer die Kodierung wegen `.notdef`
in `/Differences`. Bei den beiden `badGid-notdef-*`-Varianten meldet nur veraPDF
eine fehlende Glyphe. Zwei Proben mit U+0041 sind bytegleich mit
`more/default-notdef.pdf` und `more/macOnly-notdef.pdf` aus dem erweiterten
Vergleich. Die [Erwartungen](tests/fixtures/pdfa-notdef-reference.json)
werden auch in `npm test` gegen die lokal erzeugten PDFs geprüft.

### Implizite TrueType-Namen prüfen

Bei `native-ttf-missing-code.pdf` erkennen beide Prüfer U+0042. Wegen der
fehlenden Glyphe und der unzulässigen Basiskodierung lehnen beide die Datei
ab. Die [Normauswertung](docs/zugferd-vollpruefung.md#implizite-truetype-namen)
erklärt, wann die Standardtabelle einen Namen liefern kann.

Der Vorbereitungsschritt des Hauptvergleichs erzeugt zwölf
[Gegenproben](tests/fixtures/pdfa-implicit-truetype.json). Zwei sind
bytegleich mit Proben im erweiterten TrueType-Vergleich.

```sh
npm run --silent test:pdfa-reference -- tests/fixtures/pdfa-implicit-truetype.json \
  .test-artifacts/pdfa-implicit-truetype "$VERAPDF" "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  > .test-artifacts/pdfa-implicit-truetype-comparison.json
```

Beide Prüfer lehnen alle zwölf Dateien ab. Neun Fehlerlisten stimmen
überein. Bei zwei Dateien fehlt das Schriftprogramm, bei einer ist
Code 128 in der Standardtabelle unbesetzt. Die einzelnen Abweichungen
sind im Manifest festgehalten. `npm test` prüft die Dateihashes,
die Schriftbytes und die Herkunft der Unicode-Zuordnungen.

### Gegenproben ohne Schriftprogramm

`node tools/prepare-pdfa-3u-reference.mjs` erzeugt auch 14 Testdateien mit
sieben Glyphennamen und zwei Textmodi. Sechs davon sind bytegleich mit
Dateien aus dem erweiterten TrueType-Vergleich. `npm test` prüft die
erzeugten Dateien und die lokalen Befunde gegen das
[Manifest](tests/fixtures/pdfa-no-program.json). Der folgende Befehl
vergleicht alle 14 Fälle direkt mit veraPDF und Chromium.

```sh
npm run --silent test:pdfa-reference -- tests/fixtures/pdfa-no-program.json \
  .test-artifacts/pdfa-no-program "$VERAPDF" "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  > .test-artifacts/pdfa-no-program-comparison.json
```

Beide Prüfer lehnen die sieben sichtbaren Varianten wegen der fehlenden
Einbettung ab. Der Viewer beanstandet bei fünf davon auch den Glyphennamen
in `/Differences` (`6.2.11.6-2`). Bei unsichtbarem Text akzeptiert
veraPDF 1.30.2 alle sieben Varianten. Der Viewer lehnt dieselben fünf Namen
ab und meldet bei den zwei Kontrollen `partial`. Bei allen 14 Dateien
bleibt die Verwendung von `.notdef` offen.

Nur das vollständige Manifest dieser Reihe erlaubt die fünf dokumentierten
[Abweichungen im Gesamturteil](docs/zugferd-vollpruefung.md#truetype-ohne-schriftprogramm).
Der Test prüft Profil, Version, Dateihashes, beide Urteile und die genauen
Fehlerlisten. Auch eine entfallene Abweichung muss überprüft werden.

### Gegenproben zu reservierten Schriftkennzeichen

`node tools/prepare-pdfa-3u-reference.mjs` erzeugt 27 PDFs mit identischer
Schrift und identischem Text. Die Reihe prüft jedes der 23 reservierten
Bits einzeln, zwei Kombinationen und zwei zulässige Kontrollwerte.
Die [festgeschriebenen Befunde](tests/fixtures/pdfa-reserved-flags.json)
werden in `npm test` mit den erzeugten PDF-Bytes abgeglichen.

```sh
npm run --silent test:pdfa-reference -- tests/fixtures/pdfa-reserved-flags.json \
  .test-artifacts/pdfa-reserved-flags "$VERAPDF" "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  > .test-artifacts/pdfa-reserved-flags-comparison.json
```

Der Viewer meldet bei 25 Dateien `PDF-FONT-FLAGS-RESERVED`. Die zwei
Kontrollen bestehen die Prüfung. veraPDF 1.30.2 lehnt nur die Datei
mit gesetztem Bit 32 wegen der Ganzzahlgrenze ab. Der Vergleich lässt die
24 abweichenden Ablehnungen nur für das vollständige geprüfte Manifest zu.
Für die [beiden Bitprüfungen im Schriftdeskriptor](docs/zugferd-vollpruefung.md#schriftkennzeichen-im-fontdescriptor)
gibt es im Referenzbericht keine eigene Regel.

### Gegenproben zum Zeichenvorrat

`node tools/prepare-pdfa-3u-reference.mjs` erzeugt 15 PDFs mit einfachen
Schriften und 19 mit CIDFontType2. Die [Testreihe](tests/fixtures/pdfa-repertoire.json)
enthält Paare mit identischem Text und Schriftprogramm, bei denen nur
`/Flags` wechselt. Andere Paare unterscheiden sich in unbenutzten Glyphen.

```sh
npm run --silent test:pdfa-reference -- tests/fixtures/pdfa-repertoire.json \
  .test-artifacts/pdfa-repertoire "$VERAPDF" "$PDFJS_CHECKOUT" "$CHROMIUM_EXECUTABLE" \
  > .test-artifacts/pdfa-repertoire-comparison.json
```

veraPDF 1.30.2 akzeptiert alle 34 PDFs. Das verwendete Profil hat keine
eigene Regel für den Abgleich von Kennzeichnung und Zeichenvorrat.

| `PDF-FONT-REPERTOIRE` | Bestätigt | Widerspruch | Offen |
| --- | ---: | ---: | ---: |
| Type 1, Type 1C, OpenType-CFF und einfaches TrueType | 7 | 6 | 2 |
| CIDFontType2 ohne Glyphennamen und ohne `cmap` | 4 | 7 | 8 |

Die CID-Proben prüfen vier Adobe-Zeichensammlungen, unbenutzte Zeichen,
Supplementgrenzen und die optionale `CIDSet`-Bitmaske. Bei den vier
CFF-Proben bleiben unabhängig davon die Glyphenabdeckung und die
Verwendung von `.notdef` offen.

### Build und Standardtests

```powershell
npm run build
npm test
node tools/prepare-browser-tests.mjs
```

Der Build benötigt kein Java und keine Netzverbindung. Er prüft die Original-
Hashes aus `rules/<profil>/source-lock.json`, bündelt XSDs, kompiliert das XSLT
mit `xslt3` zum SEF und baut das Browsermodul mit eingebettetem libxml2-WASM.
Nur die Compilerkopie erhält ein virtuelles `xml:base`, damit persönliche
Dateipfade nicht im SEF landen. Für EXTENDED enthält `tools/compiler-input.mjs`
zusätzlich eine explizite SaxonJS-2.7-Kompatibilitätsanpassung an zwei numerischen
Ausdrücken. Grenzen und Rundungen bleiben erhalten; Originale und SVRL-Testtexte
bleiben unverändert. Die Anpassung und ihr Compiler-Eingabehash stehen im Manifest,
die Anpassung auch im JSON-Prüfbericht. Siehe [EXTENDED-Regelherkunft](rules/extended/PROVENANCE.md).
Für XRechnung verwendet die IBAN-Funktion in der Compilerkopie `xs:decimal`
statt `xs:integer`, um die Modulo-97-Rechnung jenseits der JS-Ganzzahlpräzision
exakt auszuführen. Der Build prüft außerdem Kennung, Regelstufen und Fehlerstufen
gegen das unveränderte KoSIT-Szenario. Siehe [XRechnung-Regelherkunft](rules/xrechnung/PROVENANCE.md).
Der Build übernimmt bei unverändertem ausführbarem Inhalt die bisherigen,
per SHA-256 geprüften SEF-Dateien. Damit erzeugt allein der Zeitstempel
des Compilers keinen neuen Regelstand. Mit
`npm run build -- basic basic-260` lassen sich beide BASIC-Pakete neu bauen.
Entsprechend heißen die Schlüssel für die anderen Profile `en16931`,
`en16931-260`, `extended`, `extended-260` und `xrechnung`.

Ein normaler Build aktualisiert auch den [Regelkatalog](tools/build-xml-rule-pins.mjs).
`npm run check:xml-rules` vergleicht ihn mit den verfügbaren Paketdaten.
Ein sauberer Checkout benötigt dafür keine historischen FeRD-Originale.
Mit vollständig vorbereiteten historischen Regeln prüft
`npm run check:xml-rules -- --historical` auch deren Einzelwerte erneut.
Bei einer beabsichtigten Änderung dieser Regeln zuerst
`node tools/build-xml-rule-pins.mjs --historical` und dann `npm run build` ausführen.

Normale Tests brauchen kein Java. Sie umfassen positive und negative Rechnungen,
Summen, Steuerangaben, Codes, XSD-Datentypen, Kodierungen, nicht unterstützte
Profile, beschädigte Regeln, DTD-Abwehr, Instanz-Lebensdauer, Prüfanzeige und Server.
Die erzeugten Dateien unter `.test-artifacts/browser/` sind synthetische
Positiv- und Negativfälle und werden nicht eingecheckt.

## Mustang ausschließlich als Entwicklungsreferenz

Optional JDK 17+ und die separat installierte, gepinnte JAR verwenden:

```powershell
./tools/install-validator.ps1
npm run test:reference
npm run reference -- tests/fixtures/invoice.xml referenz.json
```

Unter Linux kann die JAR im Viewer-Checkout auch so installiert werden.
Die Prüfsumme stammt aus [`tools/mustang.mjs`](tools/mustang.mjs).

```sh
(
  set -eu
  jar=tools/Mustang-CLI-2.26.0.jar
  hash=$(node --input-type=module -e "import { JAR_HASH } from './tools/mustang.mjs'; console.log(JAR_HASH)")
  curl -fL --proto '=https' --proto-redir '=https' -o "$jar.download" \
    https://github.com/ZUGFeRD/mustangproject/releases/download/core-2.26.0/Mustang-CLI-2.26.0.jar
  printf '%s  %s\n' "$hash" "$jar.download" | sha256sum --check
  mv "$jar.download" "$jar"
)
```

27 Fälle für EN16931, BASIC und EXTENDED werden mit Mustang verglichen,
einschließlich Profilaliasen, Summen-/Codefehlern, XSD-Fehlern und der Abgrenzung
EXTENDED-spezifischer Felder. Acht Fälle prüfen separat die positiven und negativen
Toleranzgrenzen der beiden angepassten EXTENDED-Rechenregeln. Dort wird die konkrete
Regelmeldung verglichen, da Mustang zusätzlich eigene Rechenprüfungen ausführt.
Mustang ergänzt außerdem
Rechenprüfungen, XRechnung-Hinweise und kontextabhängig weitere Regeln. Diese
Zusatzprüfungen sind nicht Teil der JS-Engine; vollständige Meldungslisten und
Regelanzahlen müssen daher nicht gleich sein.

Für den ausdrücklichen Vergleich im Viewer gibt es weiterhin:

```powershell
npm run dev:reference
```

Vorher einen laufenden Server auf Port 8765 beenden. **Nur dieser Modus** sendet
Originaldateien zusätzlich an den lokalen Mustang-Dienst. Sein Bericht inklusive
PDF/A/veraPDF und Einbettungsprüfung steht separat unter `referenceValidation`
im JSON-Download. Er überschreibt das JS-Ergebnis nicht.

Die JAR gehört weder ins Repository noch in die Auslieferung. `npm install`,
`npm start`, `npm run build` und `npm test` laden oder starten sie nicht.
Temporäre Referenzdateien werden nach Abschluss und abgefangenen Fehlern gelöscht;
bei einem Rechner-/Prozessabsturz können Kopien im Temp-Verzeichnis verbleiben.

## KoSIT als zusätzliche XRechnung-Entwicklungsreferenz

Der [KoSIT-Validator](https://github.com/itplr-kosit/validator) 1.6.3
läuft ausschließlich im lokalen Entwicklungstest mit der
[XRechnung-Konfiguration](https://github.com/itplr-kosit/validator-configuration-xrechnung)
vom 31.08.2026. Der Viewer benötigt weder Java noch einen API-Schlüssel.
Die Dateien werden nicht an einen Dienst übertragen.

Mit dem offiziellen Bundle geht die Einrichtung auf allen Plattformen offline.
Der Standardpfad ist `../Referenzen/KoSIT/xrechnung-3.0.2-bundle-2026-08-31.zip`.
Zum Ausführen der Referenz wird ein JDK ab Version 17 benötigt.

```sh
npm run setup:kosit
npm run test:kosit
```

Alternativ nimmt `npm run setup:kosit -- /pfad/zum/Bundle.zip` den
Archivpfad entgegen. Für den Test an einem abweichenden Ort setzt man
`KOSIT_TESTSUITE_ZIP` auf das Bundle oder die darin enthaltene originale
`xrechnung-3.0.2-testsuite-2026-08-31.zip`. Die vorhandene
`./tools/install-kosit.ps1` lädt bei Bedarf nur JAR und Konfiguration.
Das Skript prüft die SHA-256-Werte. Die Dateien stehen außerhalb der
ausgelieferten Anwendung und bleiben von Git ausgeschlossen.

Der aktuelle CIUS-Vergleich umfasst 117 Dokumente. Die offizielle
CIUS-Testsuite liefert 39 CII-Rechnungen und 39 UBL-Rechnungen mit je
33 Geschäftsbeispielen und sechs technischen Fällen. Hinzu kommen 20
eigene CII-Fälle, zehn UBL-Rechnungen und neun UBL-Gutschriften.
Das verwendete CIUS-Paket enthält keine UBL-Gutschriften. Dafür verwenden
wir [eigene Gegenproben](tests/kosit-ubl-cases.mjs). Fehlt das optionale
Standardarchiv, wird die Originalserie als übersprungen gemeldet. Bei einem
falschen oder explizit angegebenen fehlenden Archiv schlägt der Test fehl.

Der Test vergleicht Eingabe-Hash, Szenario, Annahmeentscheidung und
XSD-Ergebnis. Bei bestandenem XSD vergleicht er außerdem beide
Schematron-Stufen, Regelkennungen, ursprüngliche und wirksame Fehlerstufen
sowie XPath-Fundstellen. Die Einstufungen stammen aus dem jeweiligen
KoSIT-Szenario im Originalbericht. Der Prozessstatus muss zur Zahl der
Ablehnungen passen. Im Referenzlauf haben beide Validatoren alle 78
Originale akzeptiert und dieselben 23 gezielt fehlerhaften Dateien abgelehnt.

Hinzu kommen 38 [Gegenproben für die Profilkennung BT-24](tests/kosit-identifiers-reference.test.mjs).
Bei sechs absichtlich aufgeteilten Kennungen prüft der Viewer strenger.
Die [Auswertung](docs/zugferd-vollpruefung.md#geteilte-profilkennungen-und-kosit)
zeigt die betroffenen CII-Rechnungen und UBL-Gutschriften und erläutert
die abweichende Auswahl der Regeln.

Die [zwölf kaufmännischen Gegenproben](tests/kosit-plausibility-reference.test.mjs)
prüfen je vier Fälle in CII, UBL Invoice und UBL CreditNote. KoSIT akzeptiert
das Original, die um 0,99 EUR abweichende Steuer und den um einen Cent
geänderten Stückpreis. Den falschen Zahlbetrag lehnt KoSIT mit BR-CO-16 ab.
Der Viewer reproduziert diese technischen Entscheidungen und weist die
drei Abweichungen je Syntax separat aus. Bei den 39 originalen CII-/UBL-Paaren
stimmen die kaufmännischen Hinweise jeweils überein.

Ein separater Test vergleicht die deutschen Umsatzsteuerhinweise des Viewers
für alle 39 CII-/UBL-Paare. KoSIT bewertet diese Hinweise nicht.
Der Browsertest vergleicht die Berichte für die 19 eigenen UBL-Fälle und
bei vorhandenem Archiv für die 39 UBL-Originale mit den Node-Ergebnissen.
Weitere Tests prüfen unter anderem IBANs mit Leerzeichen, Buchstaben und
langen Kontonummern, fehlende oder beschädigte Regelstufen, unvollständige
Berichte und das erneute Laden der Regeln nach einem Fehler.

### KoSIT-Abgleich der zusätzlichen Szenarien

`npm run build:xrechnung:variants` liest die Szenarien der per SHA-256
festgelegten [Archivpakete](rules/xrechnung-historical/PROVENANCE.md) ab 2.0
und des aktuellen Bundles. Vor der Wiederverwendung einer CIUS-Regeldatei
vergleicht der Build BT-24, XPath, Namensräume, Schema und beide Stylesheet-Pfade.
`npm run test:kosit:variants` verifiziert die erzeugte Tabelle und vergleicht
für Extension 24 Originalbeispiele und 50 Gegenproben mit den Java-Berichten.
Für CVD kommen zwei Originalrechnungen und 40 eigene Testfälle hinzu.
Die [eigenen CVD-Beispiele](tests/xrechnung-cvd-cases.mjs) schließen
UBL-Gutschriften ein, für die das Bundle kein CVD-Muster enthält.
Dazu werden die Konfigurationen und Testsuiten der vier historischen
2.x-Reihen sowie das vollständige 3.0.2-Bundle benötigt. Den Pfad des Bundles
kann `KOSIT_BUNDLE_ZIP` vorgeben. Die Originalpakete bleiben außerhalb des Repositories.

### Historischer KoSIT-Abgleich

`npm run test:kosit:historical` verwendet dieselbe lokale Java-Laufzeit und
die sechs [geprüften Originalkonfigurationen](src/xml-validator/xrechnung-archives.mjs).
Die Konfigurations-ZIPs gehören unter `../Referenzen/KoSIT/` oder in
`KOSIT_HISTORICAL_DIR`. Die [Testsuiten und das 1.1-Quellarchiv](tests/kosit-historical-samples.mjs)
liegen im selben Standardordner oder in `KOSIT_HISTORICAL_SAMPLES_DIR`.
Die [zusätzlichen FeRD-Fälle](tests/kosit-ferd-samples.mjs) verwenden
`../Referenzen/FeRD/`, `FERD_HISTORICAL_DIR` und `FERD_SAMPLES_252_ZIP`.
Fehlende optionale Standardarchive werden als übersprungen gemeldet.
Fehlende explizite Pfade, eine falsche Prüfsumme oder ein fehlendes
KoSIT-Regelpaket lassen den Test scheitern.

Der vollständige Vergleich enthält 270 KoSIT-Geschäftsbeispiele, 132
eigene Fälle und 23 FeRD-Dateien mit historischen XRechnungen. Im
Referenzlauf nahmen beide Validatoren 370 Rechnungen an und lehnten 55 ab.
Im 1.1-Quellarchiv tragen sieben Beispiele nur die allgemeine EN-Kennung.
Sie dienen separat als Gegenproben für die Profilerkennung. Zwei bestehen
die EN-Prüfung 1.3.17, vier scheitern an Geschäftsregeln und eine am XSD.
Eindeutige 1.1-Kennungen und UBL-Gutschriften prüfen wir mit eigenen
Dateien gegen den Java-Validator. Bei den Konfigurationen 1.1 und 1.2
kann der Prozess auch Warnungen als Ablehnungen zählen. Der Test gleicht
die Entscheidung im XML-Bericht und den Exitcode getrennt ab.

Für den Neubau aus den unveränderten Originalkonfigurationen gibt es
`npm run build:xrechnung:historical`. Nach einer Änderung der Prüfsummen
mit `npm run build` auch das Browsermodul erneuern.
[Quellen, Prüfsummen und Anpassungen](rules/xrechnung-historical/PROVENANCE.md)

## ELSTER als Referenz für die Rechnungsanzeige

Der E-Rechnungsviewer der Finanzverwaltung bietet eine unverbindliche
Darstellung von XRechnung und ZUGFeRD. Für einen manuellen Gegencheck dieselbe
veröffentlichte Musterrechnung in beiden Viewern öffnen und die angezeigten
Rechnungsdaten vergleichen, etwa Rechnungsnummer, Positionen, Steuer und
Summen. Die technischen Gegenproben verwenden die dokumentierten FeRD- und
KoSIT-Regeln sowie den separaten PDF/A-Referenzlauf mit veraPDF.
[ELSTER-E-Rechnungsviewer](https://www.elster.de/eportal/e-rechnung) ·
[BMF-FAQ, Frage 12a](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html)

## Herkunft und Lizenzen

Die vollständigen deutschen FeRD-Archive bleiben außerhalb des Repositories.
Für die XML-Prüfung liegen die verwendeten Originalartefakte mit Prüfsummen
und Herkunftsnachweis je Profil vor.

| FeRD-Paket | BASIC | EN16931 | EXTENDED |
| --- | --- | --- | --- |
| [ZUGFeRD 2.5.2 / Factur-X 1.09.2](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch) | [BASIC](rules/basic/PROVENANCE.md) | [EN16931](rules/en16931/PROVENANCE.md) | [EXTENDED](rules/extended/PROVENANCE.md) |
| [ZUGFeRD 2.6.0 / Factur-X 1.10.0](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-26-deutsch) | [BASIC](rules/basic-260/PROVENANCE.md) | [EN16931](rules/en16931-260/PROVENANCE.md) | [EXTENDED](rules/extended-260/PROVENANCE.md) |

Siehe auch die [Nutzungsbedingungen von FeRD](https://www.ferd-net.de/ueber-uns/ressourcen-1/veroeffentlichungen/haftungsausschluss-und-nutzungsrechte),
die Regelherkunft für [EN 16931](rules/en16931-eu/PROVENANCE.md), [XRechnung CII](rules/xrechnung/PROVENANCE.md),
[XRechnung UBL](rules/xrechnung-ubl/PROVENANCE.md) und
[historische XRechnungen](rules/xrechnung-historical/PROVENANCE.md) sowie die
[Drittanbieter-Hinweise](vendor/NOTICE.txt). SaxonJS ist kostenlos nutzbar,
aber **nicht Open Source**. Die Browserdatei bleibt unverändert; ihre Bedingungen
gelten auch bei einer späteren eigenständigen Bibliotheksauslieferung.

- [Mustangproject 2.26.0](https://github.com/ZUGFeRD/mustangproject/releases/tag/core-2.26.0)
- [SaxonJS](https://www.saxonica.com/html/saxonjs/index.html)
- [libxml2-wasm](https://github.com/jameslan/libxml2-wasm)
- [BMF-FAQ](https://www.bundesfinanzministerium.de/Content/DE/FAQ/e-rechnung.html)
- [FeRD: Profile](https://www.ferd-net.de/standards/zugferd-faq)

Der nächste Schritt zur vollständigen ZUGFeRD-Prüfung ist der Ausbau der
PDF/A-Prüfung im Browser. veraPDF dient als optionales Vergleichswerkzeug
für die Entwicklung. Die weiteren Schritte stehen in der
[Roadmap](docs/zugferd-vollpruefung.md#3-pdfa-prüfung-im-browser-ausbauen).

## Lokaler PDF.js-Fork: experimentelle PDF-Basisprüfungen

Der Viewer verwendet einen mitgelieferten API-/Worker-Build aus dem
[PDF.js-Fork von Streetblock](https://github.com/Streetblock/pdf.js).
Herkunft, Fork-Commit, SHA-256-Dateihashes und Buildvariante stehen in
[`vendor/pdfjs/manifest.json`](vendor/pdfjs/manifest.json). Apache-Lizenz und
Änderungshinweis liegen daneben. Ein gemeinsamer Legacy-Build wird für Browser
und Node verwendet.

Der Viewer zeigt neben den versionsabhängigen Hybridregeln und der Liste der Anhänge drei Basisprüfungen.

- **XML-Einbettung (Basisprüfungen):** eindeutige Rechnungsquelle, F-/UF-Verweise,
  Streamtyp, XML-MIME-Typ, Namensbaum und Dokument-AF. Exakte XML-Bytes und Original-PDF
  werden gehasht. Die Auswahl berücksichtigt alle vom Parser gelieferten
  EF-Verweise und die Namensbaumeinträge. Mehrere Rechnungen, widersprüchliche
  Rechnungsstreams und nicht sicher lesbare weitere XML-Kandidaten führen
  zum Abbruch. Eindeutig erkannte Factur-X-1.0-Standardprofile benötigen
  `factur-x.xml` in Dateiverweis und XMP. Die Schwere eines Verstoßes
  richtet sich nach dem Regelstand und den Ländercodes. Parser-Reparaturen
  bleiben offen.
- **Metadaten (Basisprüfungen):** wohlgeformtes XMP ohne DTD/Entitäten, PDF/A-3-
  Kennung sowie Dateiname/Profil im Abgleich mit dem tatsächlichen XML. Erkannt
  werden Factur-X-1.0- und ältere ZUGFeRD-Namensräume sowie XRechnung 3.0 CII
  mit Factur-X-Namensraum, Version `3.0` und `xrechnung.xml`. Unbekannte
  Varianten bleiben offen. Die optionale PDF/A-4f-Kennung nach BR-HYBRID-02
  wird als `unsupported` gemeldet. Die Bewertung des PDF-Containers bleibt
  offen. Einbettungs- und XML-Fehler werden weiterhin separat ausgewiesen.
  Mehrere ZUGFeRD-Ausgaben verwenden dieselben Kennungen.
- **PDF/A-3-Konformität:** Die Dateiregeln prüfen Header an Byte 0,
  Binärkommentar, Datei-ID, den verbotenen Trailer-Eintrag /Encrypt und zusätzliche
  Daten nach dem letzten erkennbaren EOF. Der Bericht enthält die Regelnummern
  6.1.2-1, 6.1.2-2 und 6.1.3-1 bis 6.1.3-3 mit Fundstelle und Status.
  Hinzu kommen `/Perms`, Signaturreferenzen bei `/DocMDP`, die Anzahl
  der indirekten Objekte, Grafikzustände, Halbtonraster, Rendering Intents,
  verwendete Bild- und Form-XObjects und die ursprünglichen Schriftdictionaries.
  Die [Übersicht zur Regelabdeckung](docs/zugferd-vollpruefung.md#abdeckung-der-pdfa-regeln)
  beschreibt auch die Prüfung von Bytebereichen, Signaturzertifikaten und
  der Anzahl der Unterzeichner. Die Schreibweise des Signaturwerts prüft
  der Viewer getrennt als `PDF-SIGNATURE-HEX`.
  Die Regeln 6.6.4-1 bis 6.6.4-3 vergleichen das XMP-Identifikationsschema,
  die PDF/A-Teilnummer und die deklarierte Stufe mit dem gewählten Prüfprofil.
  Die Regeln 6.6.4-4 bis 6.6.4-7 prüfen das Präfix von `part`, `conformance`,
  `amd` und `corr` im PDF/A-Identifikationsnamensraum.
  Regel 6.6.2.1-1 prüft den vorgeschriebenen Katalog-Metadatenstrom mit
  `/Type /Metadata` und `/Subtype /XML`. Regeln 6.6.2.1-2 und 6.6.2.1-3
  suchen die verbotenen Attribute `bytes` und `encoding` in den XMP-Paketköpfen
  erreichbarer PDF-Objekte. Regeln 6.6.2.1-4 und 6.6.2.1-5 prüfen XML,
  die unterstützten XMP/RDF-Formen und die UTF-8-Kodierung der ursprünglichen
  Paketbytes. Nicht ausgewertete RDF-Formen und DTDs lassen den Befund offen.
  Mehrere RDF-Blöcke für dasselbe Dokument können die Strukturprüfung
  bestehen, wenn ihre Eigenschaften eindeutig und unabhängig sind.
  Die Hybridprüfung warnt weiterhin. Bei konkurrierenden Angaben bleibt
  die Zuordnung offen.
  Die Regeln 6.9-1 bis 6.9-4 prüfen nichtleere,
  eindeutige Namen der Ebenenkonfigurationen, die Gruppenreferenzen in
  vorhandenen `/Order`-Listen und das Verbot des `/AS`-Schlüssels.
  Die Regeln 6.10-1, 6.10-2 und 6.11-1 prüfen `/AlternatePresentations` im
  Katalog-Namensverzeichnis, `/PresSteps` auf Seiten und `/Requirements`
  im Katalog. PDF-Nullwerte gelten als fehlende Einträge. Bei unauflösbaren
  Verweisen bleibt der Befund offen.
  Hinzu kommt der einzelne Zeilenumbruch nach dem klassischen xref-Schlüsselwort
  ([6.1.4-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-614-2)).
  Die Streamregeln `6.1.7.1-1` bis `6.1.7.1-3` und `6.1.7.2-1` prüfen
  kodierte Byteanzahl und Zeilenumbrüche, externe Datenquellen und Filter.
  Der Worker verwendet dafür ursprüngliche PDF-Bytes und die
  Querverweisregionen. Unauflösbare Verweise oder nicht eindeutig bestimmbare
  Streamgrenzen lassen den betroffenen Befund offen.
  Die Regeln `6.1.6-1` und `6.1.6-2` prüfen die Anzahl und das Alphabet
  der Bytes in Hexadezimalstrings. Regel `6.1.10-1` prüft die Filter in
  Inline-Bilddictionaries, einschließlich der dort zulässigen Kurzformen.
  Bei nicht eindeutig bestimmbarem Ende eines Inline-Bilds bleibt die
  Prüfung des nachfolgenden Inhalts offen.
  Regel `6.1.8-1` prüft die UTF-8-Bytefolgen in Schrift-, Farbmittel- und
  Strukturtypnamen nach Auflösung von `#xx`. Regel `6.1.9-1` kontrolliert
  Trennbytes und Zeilenenden unmittelbar am Anfang und Ende indirekter
  PDF-Objekte anhand der ursprünglichen Bytes.
  Die Regeln `6.1.13-1` bis `6.1.13-5` prüfen die Zahlenbereiche sowie
  die dekodierte Länge von PDF-Strings und PDF-Namen. Der Worker prüft
  Objektwerte und die Operanden der erkannten Inhaltsströme. Bei nicht
  eindeutig lesbarer Syntax bleibt der betroffene Befund offen.
  In Inhaltsströmen prüft der Worker auch die definierten PDF-Operatoren
  und höchstens 28 verschachtelte `q`/`Q`-Paare. Mehrere
  `/Contents`-Teile einer Seite teilen sich den Grafikzustand. Ein
  Form-XObject hat eine eigene Zählung.
  Regel `6.1.13-11` prüft die fünf Seitenrahmen auf 3 bis 14.400
  PDF-Einheiten pro Achse. Die Prüfung verwendet die deklarierten Maße
  und berücksichtigt den geerbten `/MediaBox`- und `/CropBox`-Wert.
  Regel `6.2.2-2` prüft die lokale Zuordnung referenzierter Ressourcen,
  etwa einer Schrift unter `/Resources/Font` und eines Bilds unter
  `/Resources/XObject`. Bei gemeinsam genutzten Inhaltsströmen wird
  jede Seite mit ihrem eigenen Ressourcenwörterbuch geprüft.
  Die Strukturprüfungen untersuchen startxref, Tabelleneinträge,
  Objekt-Offsets und Generationen, XRef-Streams, die Zuordnung komprimierter
  Objekte und die Verweise zwischen Revisionen. Diese Befunde tragen eigene
  PDF-XREF- bzw. PDF-OBJECT-STREAM-Kennungen und nennen die einschlägigen
  Abschnitte von [ISO 32000-1](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf).
  Für Dokumentobjekte prüft der Worker den Katalog, die Kind- und
  Elternverweise und die Seitenanzahl im Seitenbaum. Bei Anmerkungen prüft er
  Typ, Flags und die normale Darstellung unter `/AP /N`. Button-Widgets
  brauchen ein Dictionary mit Darstellungszuständen, andere Anmerkungen
  einen Form-XObject-Stream. Der Worker berücksichtigt den geerbten
  Feldtyp. Er prüft außerdem `/NeedAppearances`, `/XFA` und
  `/NeedsRendering`. Bei Aktionen
  prüft er die erlaubten Typen und Namen sowie die Verbote für zusätzliche
  Aktionen im Katalog, auf Seiten und in Formularen. Die PDF/A-Regeln dazu
  stehen in den Abschnitten 6.3, 6.4 und 6.5 der
  [veraPDF-Regelreferenz](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-631-1).
  Die Regeln 6.8-1 bis 6.8-4 prüfen PDF/A-3-Anhänge allgemein, einschließlich
  zusätzlicher Dateien neben dem Rechnungs-XML. Sie untersuchen MIME-Typ,
  `/F`, `/UF`, `/AFRelationship` und die Zuordnung über `/AF`. Jede
  Dateispezifikation braucht eine eigene Zuordnung. Eine Zuordnung zur
  Seite, zu einem Miniaturbild, zur Form einer Soft Mask oder zu markiertem
  Inhalt kann diese PDF/A-Regel erfüllen. Die ZUGFeRD-Basisprüfung
  kontrolliert separat die Einbettung des Rechnungs-XML im Dokumentkatalog.
  Für XMP werden Erweiterungsdeklarationen, ihre RDF-Container und
  Pflichtfelder, definierte Eigenschaften und unterstützte Wertetypen geprüft.
  Die Schriftprüfung folgt Textoperatoren auf Seiten und in erreichbaren
  Form-XObjects. Sie prüft die Einbettung verwendeter Schriftprogramme,
  das Vorhandensein und die Breiten verwendeter Glyphen, die Kodierung von TrueType-Schriften,
  vorhandene Glyphenlisten eingebetteter Teilschriften,
  die Zeichensammlungen und Encoding-CMaps von Type-0-Schriften sowie
  die Nutzung von .notdef
  ([Schriftregeln in veraPDF](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621141-1)).
  Die Farbprüfung untersucht Output Intents, die Struktur eingebetteter
  ICC-Profile, verwendete Gerätefarbräume, CMYK-Überdruck und Sonderfarben
  ([Regeln 6.2.3 und 6.2.4](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-623-1)).
  Die Transparenzprüfung kontrolliert Blend-Modi, Transparenzgruppen,
  Soft Masks und Deckkraft. Bei transparenter Seitendarstellung prüft sie auf
  einen PDF/A-Output-Intent oder einen expliziten Seiten-Blendfarbraum
  ([Regeln 6.2.10-1 und 6.2.10-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6210-1)).
  Ein eindeutiger Verstoß ergibt einen Fehler. Die Vollprüfung bleibt ohne
  Verstoß offen. Dazu fehlen u. a. vollständige Schrift-, Farb- und
  Transparenzprüfungen.

Ein grünes **Basis**-Ergebnis ist bewusst nur eine Aussage zu diesem Teilumfang.
Es bestätigt keine vollständige Factur-X-, ZUGFeRD- oder PDF/A-Konformität.
Der JSON-Bericht enthält PDF-Befunde, Einschränkungen, Struktur und Byte-Hashes,
aber keine zweite Kopie der XML-/Anhangsbytes. Original-XML bleibt unverändert
herunterladbar. Der normale Betrieb nutzt weiterhin keinen Java-Server.

Die Dateiregeln lassen sich in Browser und Node auch ohne Rechnungs-XML ausführen:

~~~js
import { validatePdfA } from './src/pdfa-validation.mjs';
const report = await validatePdfA(pdfBytes, { profile: '3b' });
~~~

Die API akzeptiert bis zu 20 MiB als Uint8Array oder Node Buffer. Der
Prüfbericht liefert `partial` oder `invalid`, die SHA-256-Prüfsumme des Originals
und den Regelstand `streetblock-pdfa-3/2+verapdf-1.30.2`. Das
[Regelverzeichnis](src/pdfa-profiles.mjs) legt die erwarteten Befunde je Profil
unabhängig vom PDF.js-Worker fest. Eine vollständige Liste kann weiterhin
offene Einzelprüfungen enthalten. Einzelheiten stehen unter
[Abdeckung der PDF/A-Regeln](docs/zugferd-vollpruefung.md#abdeckung-der-pdfa-regeln).
Der Viewer übernimmt eine eindeutige PDF/A-3-Stufe aus XMP. Die implementierten
Datei- und Strukturregeln gelten für 3a, 3b und 3u. Die vollständigen Anforderungen
der Stufen sind offen. Der PDF.js-Worker untersucht die originalen Querverweise
auch dann, wenn der normale Leser sie für die Darstellung reparieren musste.
Nach einer Reparatur bleiben die Prüfungen des wirksamen Trailers offen.
Die ID-Prüfung kontrolliert die Struktur aus zwei nichtleeren PDF-Strings.
Die Stabilität der ID über mehrere Revisionen und indirekte IDs sind noch offen.
Bei linearisierten Dateien, überschrittenen Inspektionsgrenzen oder nicht
unterstützten Streamfiltern bleiben die betreffenden Prüfungen offen. Wenn PDF.js
die Datei nicht öffnen kann, sind nur die direkt auf Originalbytes ausgeführten
Dateiregeln verfügbar. Die Objektstream-Prüfung bewertet Kopf und Index. Die
vollständige Syntax der eingebetteten Objekte und die Freiliste sind noch offen.
Der JSON-Bericht führt die erfassten Revisionen, Tabellen, Streams und Einträge
unter structureCounts auf.

Die Objektprüfung folgt den erreichbaren Einträgen für Katalog und Seiten,
Anmerkungen, Lesezeichen, Formularfelder, benannte JavaScript-Aktionen und
Aktionsketten. Dabei wird keine Aktion ausgeführt. Bei beschädigten Verweisen,
überschrittenen Traversierungsgrenzen oder nicht auswertbaren Aktionspfaden
können betroffene Regeln offen bleiben. Inhalt und Zustände von
Darstellungsstreams sind noch offen. Der Bericht zählt die erfassten
Dokumentobjekte unter documentCounts.

Die Anhangprüfung liest die Dateispezifikationen und Stream-Dictionaries im
Worker. Sie wertet Zuordnungen im Katalog, auf Seiten, in Annotationen, im
Strukturbaum und an erreichbaren XObjects aus. Mögliche Zuordnungen im
Seiteninhalt, beschädigte Verweise und nicht eingeordnete Beziehungsnamen
können offen bleiben. Die optionale /Params-Struktur und die vollständigen
Namensbaumregeln sind noch offen.

XMP-Erweiterungen werden auf den Originalmetadaten geprüft. Der Browser
verwendet DOMParser, Node den vorhandenen libxml2-WASM-Parser. DTDs und externe
Entitäten werden nicht verarbeitet. Unbekannte oder nicht vollständig
interpretierbare Wertetypen können offen bleiben. Der JSON-Bericht enthält die
Zähler embeddedFileCounts und xmpCounts, soweit die Daten lesbar waren.

Die Glyphenprüfung arbeitet mit den ursprünglichen Schriftprogrammen. Sie
unterstützt einfache TrueType- und Type-1-Schriften, Type-3-Zeichenprogramme
mit nachvollziehbarer Zeichenkodierung sowie TrueType in CIDFontType2 mit
Identity-H/V und auflösbarer CID-Zuordnung.
Für weitere Schrifttypen kann die Einbettung geprüft werden, während die
Glyphenzuordnung offen bleibt. Eine Schrift, die nur in Ressourcen eingetragen
ist, gilt dadurch noch nicht als benutzt. Für Text im Render-Modus 3 gelten die
Regeln zur Einbettung, zur Glyphenpräsenz, zum Breitenvergleich und
zur nichtsymbolischen TrueType-cmap nicht. Die Prüfung der PDF-Kodierung
und der Verwendung von .notdef bleibt auch dort anwendbar.
Bei fehlender Zuordnung, CFF-Breiten oder nicht untersuchten Darstellungsstreams
können [einzelne Prüfungen offen bleiben](docs/zugferd-vollpruefung.md#abdeckung-der-pdfa-regeln).
Der JSON-Bericht enthält fontCounts.

Bei TrueType zählt eine leere Kontur mit gültigem Glyphenindex als vorhandene
Glyphe, etwa für ein Leerzeichen. Ein belegtes Mapping auf Glyphenindex 0 ist
hingegen die .notdef-Glyphe nach der
[OpenType-Spezifikation](https://learn.microsoft.com/typography/opentype/spec/cmap).
veraPDF 1.30.2 meldete im entsprechenden CID-Testfall keinen .notdef-Verstoß.
Die Wiederherstellung des Textmodus bei q/Q folgt dem PDF-Grafikzustand. Auch
hier ließ die Referenzversion einen gezielt erzeugten Einbettungsfehler durch.

Die Farbprüfung verfolgt den Grafikzustand bei der Farbauswahl und beim
Zeichnen von Pfaden, Text, Bildern und Form-XObjects. Schon die explizite
Auswahl einer Gerätefarbe erfordert einen passenden Standardfarbraum oder
einen geeigneten eingebetteten PDF/A-Output-Intent.
Die Prüfung liest ICC-Header und Tag-Verzeichnisse aus dem Original und prüft
unter anderem Profilklasse, Farbraum, Version und die Komponentenzahl bei
ICCBased-Farbräumen. Bei mehreren Output Intents wird der Verweis auf den
gemeinsamen Profilstream geprüft. Die [vier Farbregeln](#sonderfarben-und-überdruck-mit-verapdf-im-profil-3b-vergleichen)
prüfen außerdem die Komponentenanzahl, die Zuordnung der Sonderfarben,
die Konsistenz gleichnamiger Separationen und den Überdruck beim Malen.
Der JSON-Bericht enthält colorCounts.
ICC-Transformationen und weitere ICC-Anforderungen bleiben offen. Das gilt
auch für Farbnutzung in Mustern, Schattierungen, Inline-Bildern, Type-3-Glyphen
und vom Viewer erzeugten Anmerkungsdarstellungen.

Die Transparenzprüfung verfolgt die tatsächlich verwendeten Grafikzustände
auf Seiten und in aufgerufenen Form-XObjects. Sie berücksichtigt die Reihenfolge
der Blend-Modi, separate Deckkraft für Kontur und Füllung, das Speichern und
Wiederherstellen mit q/Q sowie die Gruppen beim Zeichnen eines Forms. Ein
Blendfarbraum innerhalb eines Forms erfüllt die Anforderung an die Seite
allein nicht. Der Worker untersucht Soft-Mask-Dictionaries mit /Alpha oder
/Luminosity und Soft Masks an Bild-XObjects. Bei einer /Alpha-Maske dient
der Inhalt der Form der Maskenform. Bei einer Bildmaske dient deren Grau der
Maske. Diese Werte zählt die Farbprüfung nicht als sichtbare Gerätefarben.
Der JSON-Bericht enthält transparencyCounts. Die Prüfung lässt unter anderem
JPEG-2000-Pixelprüfungen, nicht abschließend bewertbare Rechnerfunktionen sowie Transparenz in Mustern,
Inline-Bildern und Type-3-Glyphen offen. Die Prüfung
arbeitet auf PDF-Objekten und Grafikoperatoren. Pixel und ICC-Transformationen
sind außerhalb dieses Prüfumfangs.

Im Worker untersucht das [Streetblock-Paket](https://github.com/Streetblock/pdfa-validator/tree/f06c7489f128a48fc2b4bae4dfd6a57242696f23#jpeg-2000-api-v1)
die unveränderten JP2-Bytes mit `checkJpxPdfA(bytes, { hasColorSpace })`,
`inspectJpxAlpha(bytes, mode)` und `inspectJpxCodestream(bytes)`. PDF.js
liest die Streams, entfernt äußere Filter, hält die Lesegrenzen ein und
ordnet die Ergebnisse den Fundstellen im PDF zu. Die drei Prüfungen
verwenden denselben Bytebereich unabhängig von der Bilddarstellung.
Die [fünf PDF/A-Regeln](docs/zugferd-vollpruefung.md#abdeckung-der-pdfa-regeln)
prüfen Farbkanäle, Auswahl und Methode des Farbraums, den Ausschluss
von CIEJab und die Bittiefe. Sie setzen eine direkte Kanalzuordnung und
einen einzelnen JP2-Codestream voraus.

Bei JPEG-2000-Bildern prüft der Worker für /SMaskInData 1 oder 2 die originalen
JP2-Header, Kanalbeschreibungen und den SIZ-Marker des ersten Codestreams.
Ein einzelner vorzeichenloser Alphakanal muss alle Farbkanäle abdecken.
Die Prüfung akzeptiert auch mehrere Zuordnungen desselben Alphakanals.
Modus 0 und der fehlende Eintrag ignorieren die eingebettete Deckkraft.
Ein positiver Alpha-Modus darf keinen zusätzlichen /SMask-Eintrag haben.
Nachgewiesene Bildtransparenz fließt in die Prüfung des Seiten-Blendfarbraums
ein. Die Befunde tragen die Kennung PDF-JPX-ALPHA, der Bericht zählt
untersuchte Streams unter transparencyCounts.jpxAlphaStreams.
Unterstützt sind direktes JPXDecode sowie ein vorgeschalteter Flate- oder
ASCIIHex-Filter mit neutralen Parametern. Die ASCIIHex-Prüfung erlaubt
Hexziffern und PDF-Leerraum und verlangt das Endezeichen `>`. Nach dem
Endezeichen ist nur Leerraum zulässig. Paletten, abweichende Kanalabbildungen, JPX-Ebenen,
uneindeutige Alpha-Modi und überschrittene Prüfgrenzen bleiben offen.
Bestätigt wird die deklarierte Header- und Kanalstruktur. Die vollständige
Paket- und Pixelprüfung, tatsächliche Vormultiplikation und die
Übereinstimmung der PDF-Farbraumangabe mit den kodierten Farbdaten bleiben
offen.
[ISO 32000-1, Abschnitt 7.4.9 und Tabelle 89](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf),
[ITU-T T.800, Anhang I](https://www.itu.int/rec/T-REC-T.800/en)

Die eigene Regel PDF-JPX-CODESTREAM untersucht zusätzlich die Struktur des
ersten JP2-Codestreams, auch ohne eingebettetes Alpha oder bei Modus 0.
Sie prüft SOC und SIZ, die erforderlichen COD- und QCD-Hauptheader,
Markersegmentlängen, Tile-Indizes, Tile-Part-Folgen und deklarierte Anzahlen,
SOT/SOD-Grenzen sowie den abschließenden EOC-Marker. Die vollständige
Tile-Abdeckung wird mit dem SIZ-Raster verglichen. Komprimierte Bilddaten
werden anhand der originalen Psot-Längen übersprungen. Markerähnliche Bytes
in diesen Daten verändern die nachgewiesenen Grenzen nicht.
Bei einem letzten Tile-Part mit Psot 0 untersucht der Worker die originalen
Daten nach SOD bis zum EOC am exakten Codestream-Ende. Auf FF folgende Bytes
bis einschließlich 8F sind dabei Nutzdaten; auch SOC- oder SIZ-ähnliche
Bytefolgen beenden das Tile-Part nicht. Ein weiteres SOT oder SOD und ein
vorzeitiges EOC ergeben einen Fehler. Physische FF-FF-Folgen außerhalb von
SOP-Feldern bleiben offen: Sie werden nicht als Füllbytes übersprungen;
ein gekürztes letztes Paket lässt sich hier noch nicht abschließend bewerten.
SOP muss die feste Segmentlänge 4 haben, EPH besteht aus zwei Bytes. Beide
Marker müssen durch die wirksamen COD-Flags erlaubt sein. Die Hauptheader-Flags
können im ersten Tile-Part überschrieben werden und gelten dann auch für
spätere Teile desselben Tiles. Die SOP-Sequenznummer wird als Feld gelesen,
ihre Zuordnung zu konkreten Paketen bleibt offen. Andere Erweiterungsmarker,
gepackte Paketheader und überschrittene Prüfgrenzen bleiben offen.
Die bestehenden Grenzen für Originaldaten gelten auch für diesen Scan.
Ein bestandenes Ergebnis bestätigt diese Struktur. Entropiecodierung,
Paketsemantik, die wirksamen Mehrkomponententransformationen und dekodierte
Pixel bleiben offen.
Die Zähler jpxCodestreams, jpxHeaderSegments, jpxTileParts und
jpxOpenEndedTileParts stehen unter transparencyCounts. Die Prüfung liest
begrenzte Originaldaten und verwendet keinen Bilddecoder.
[ITU-T T.800, Anhang A sowie B.11 und C.3.4](https://www.itu.int/rec/T-REC-T.800/en)

Bei einer Masken-Transferfunktion unter /TR untersucht der Worker Typ 2
anhand der originalen Funktionsparameter. Er prüft genau einen Eingang und
einen Ausgang, die geordneten Intervalle /Domain und optional /Range, die
Koeffizienten /C0 und /C1 sowie den Exponenten /N. Fehlende optionale
Koeffizienten verwenden die Standardwerte. Gebrochene Exponenten verlangen
einen nichtnegativen Eingabebereich. Bei negativen Exponenten muss der
Bereich die Null ausschließen. Werte außerhalb von [0,1] sind bei Domain,
Range und Koeffizienten zulässig, da Eingabe und Ausgabe nach den jeweiligen
Clipping-Regeln begrenzt werden. Die Prüfung folgt indirekten Verweisen und
untersucht die deklarierten Typ-2-Parameter in Dictionaries und
Stream-Dictionaries. Streamdaten, Filter und die Pixelberechnung sind
außerhalb dieser Parameterprüfung. Nicht auflösbare Parameter bleiben offen.
Die Befunde erscheinen unter PDF-SOFT-MASK mit Fundstelle im /TR-Pfad.
[ISO 32000-1, Abschnitte 7.10.1, 7.10.3 und Tabelle 144](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf)

Für Typ 0 prüft der Worker die Sampletabelle im Originalstream. Die Funktion
muss genau einen Eingang und einen Ausgang deklarieren. Geprüft werden
Domain, Range, Sampleanzahl, Bittiefe, Interpolationsordnung und die
Mapping-Paare Encode und Decode. Anschließend müssen mindestens
ceil(Size × BitsPerSample / 8) dekodierte Bytes vorliegen. Zusätzliche Bytes
und ungenutzte Paddingbits sind zulässig. Encode und Decode dürfen
umgekehrte Endpunkte haben. Die Prüfung unterstützt ungefilterte Streams
und einzelnes Flate mit neutralen DecodeParms. Andere Filter, externe
Sampledaten und überschrittene Decodergrenzen bleiben offen. Kubische
Interpolation wird strukturell geprüft. Die numerische Interpolation und
Pixelberechnung liegen außerhalb dieses Prüfumfangs.
[ISO 32000-1, Abschnitt 7.10.2 und Tabelle 39](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf)

Typ 3 verbindet Teilfunktionen über die Intervalle in Domain und Bounds.
Der Worker prüft die Anzahl und Reihenfolge der Intervallgrenzen, die
Encode-Paare und optional Range. Alle Teilfunktionen müssen einen Eingang
und einen Ausgang haben. Funktionen der Typen 0, 2, 3 und 4 werden rekursiv
untersucht, einschließlich indirekter und wiederverwendeter Definitionen.
Der letzte Bounds-Wert darf der oberen Domain-Grenze entsprechen. Bei
einer einzigen Teilfunktion sind leere Bounds und gleiche Domain-Endpunkte
zulässig. Encode-Paare dürfen umgekehrt sein. Zyklische Verweise,
nicht abschließend bewertbarer Rechnercode und überschrittene Besuchs- oder Tiefengrenzen bleiben
offen. Bekannte Fehler in einer anderen Teilfunktion werden weiterhin
gemeldet. Die Befunde nennen den jeweiligen Pfad unter /TR/Functions.
[ISO 32000-1, Abschnitt 7.10.4 und Tabelle 41](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf)

Bei Typ 4 liest der Worker den Originalstream und prüft die vorgeschriebene
Rechnersprache. Domain und Range müssen jeweils einen skalaren Bereich
angeben. Die Analyse verfolgt Operandentypen, Stack und Zahlenintervalle
durch die Anweisungen und Bedingungen. Ein bestandenes Ergebnis verlangt
einen nachgewiesenen numerischen Einzelwert am Ende jedes untersuchten
Pfads. Ungültige Syntax und eindeutig nachgewiesene Typ-, Stack- oder
Rechenfehler ergeben einen Befund. Ungewisse Zweigbedingungen, mögliche
Rechenfehler, nicht bewertbare Operationen und überschrittene Analysegrenzen
können offen bleiben. Der Worker erzeugt aus dem Stream keine ausführbare
JavaScript- oder WASM-Funktion.
[ISO 32000-1, Abschnitt 7.10.5 und Tabelle 42](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf)

Die skalare Typ-4-Analyse liegt im selben JavaScript-Paket wie die JP2-Prüfung.
`inspectCalculator(bytes, domain)` erhält die dekodierten Bytes und das
Eingabeintervall. Die Funktion liefert `pass`, `fail` oder `unknown` mit
Begründung. PDF.js löst die Objekte auf, begrenzt die Dekodierung, prüft
Domain und Range und ordnet den Befund der Regel und der Fundstelle zu.
Das Paket hat keine Laufzeitabhängigkeiten. Seine Tests lassen sich im
Fork mit `node --test packages/pdfa-validator/test/*.test.mjs`
ohne PDF.js-Build ausführen.

Für Anmerkungen untersucht der Worker die gespeicherte Normaldarstellung
unter /AP /N mit eigenem Grafikzustand und eigenen Ressourcen. Eine
Schaltfläche mit gültigem /AS wird in allen gespeicherten Normalzuständen
geprüft, da auch der momentan inaktive Zustand angezeigt oder gedruckt
werden kann. Bei einer gespeicherten Darstellung kommt die Deckkraft aus
ihrem Grafikzustand. Das /CA der Anmerkung spielt dabei keine Rolle.
Fehlende oder nicht auflösbare Zustände und vom Viewer erzeugte Darstellungen
mit Farbangaben oder Deckkraft können offen bleiben. Der Bericht zählt
gelesene Anmerkungsstreams unter transparencyCounts.annotationAppearances.
Die Regeln zur Struktur des Appearance-Wörterbuchs bleiben separat.
[ISO 32000-1, Abschnitt 12.5.5 und Tabelle 170](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf)

### PDF.js aktualisieren

Der PDF.js-Fork bindet [Streetblock/pdfa-validator](https://github.com/Streetblock/pdfa-validator)
als Git-Submodul ein. Änderungen an der Bibliothek zuerst in ihrem eigenen
Repository veröffentlichen und dann den Verweis auf den neuen Commit im
Fork aktualisieren und committen. Der fertige Worker enthält die Prüfmodule
und lädt im Browser keinen Code von GitHub nach.

Im Fork den festgelegten Bibliotheksstand auschecken und den Worker bauen.

```powershell
git submodule update --init -- packages/pdfa-validator
npm ci
npx gulp generic-legacy
```

Im Viewer:

```powershell
npm run vendor:pdfjs -- "PFAD_ZUM_PDFJS_FORK"
npm test
npm run test:pdf-browser -- "PFAD_ZUM_PDFJS_FORK" "PFAD_ZU_CHROME.EXE"
```

Der Import prüft den festgelegten Submodul-Commit, beide Arbeitsverzeichnisse
und die Build-Kennung des Forks. Er gleicht die in der Worker-Source-Map
enthaltenen Prüfmodule mit dem Paketquelltext ab. Die Source Map bleibt im
Build-Verzeichnis. Das [Manifest](vendor/pdfjs/manifest.json) hält beide
Quellrepositories und Commits sowie Paketversion, API-Version, Quellpfade
und SHA-256 der eingebundenen Prüfmodule fest.

Die Browserprüfung verwendet Puppeteer aus dem vorhandenen Fork und
prüft echte Uploads, Worker, XML-Regeln und Berichtdownloads anhand gezielter
Teilbefunde.
Ein unverändertes PDF/A-3b-Beispiel, gezielt veränderte Fassungen und synthetische
Strukturfälle prüfen identische Befunde in Browser und Node. Dazu gehören
klassische Tabellen, XRef- und Objektstreams, inkrementelle und hybride
Querverweise sowie gezielte Defekte in Seitenbaum, Anmerkungen und Aktionen.
Die Anhang- und XMP-Fälle enthalten unter anderem PDF/A-Zuordnungen an Seiten,
einen zusätzlichen Anhang mit fehlerhaftem MIME-Typ und fehlende oder fehlerhafte
XMP-Erweiterungsdeklarationen bei weiterhin gültigem Rechnungs-XML.
Schriftfälle unterscheiden verwendete, unbenutzte und unsichtbar verwendete
Schriften, fehlende Glyphen und belegte .notdef-Zuordnungen.
Bei PDF/A-3a und 3u prüft der Worker auch die Unicode-Zuordnung verwendeter
Zeichencodes (`6.2.11.7.2-1`). Die Regel liest bei Identity-H/V-Schriften
explizite ToUnicode-CMaps mit `codespacerange`, `bfchar` und `bfrange`. Fehlt bei der
Adobe/Identity-Sammlung eine notwendige Zuordnung, meldet der Worker einen
Fehler. Der Worker übernimmt eingebettete Basis-CMaps über `/UseCMap`.
Lokale Einträge überschreiben geerbte Werte. Innerhalb einer CMap gilt
für denselben Quellcode die spätere Definition. Einfache Schriften
werden mit ein Byte breiten ToUnicode-Codes geprüft. Als Unicode-Quelle
können dort auch die PDF-Standardkodierungen oder nachvollziehbare
Glyphennamen dienen. Eingebettete und benannte `/Encoding`-CMaps von
Type-0-Schriften liefern die Codegrenzen für ein bis vier Byte breite Codes.
Der Worker berücksichtigt auch benannte `/UseCMap`-Basen. Fehlt für einen
verwendeten Code eine explizite Unicode-Zuordnung, kann der Worker sie über
eine belegte CID der passenden Sammlung Adobe-GB1, Adobe-CNS1,
Adobe-Japan1 oder Adobe-Korea1 bestimmen. Der Viewer lädt die gepackten
CMaps und die vier Unicode-Tabellen bei Bedarf aus dem eigenen Paket.
Unauflösbare Basiskarten und mehrdeutige oder nicht belegbare Kodierungen
lassen den Befund offen.
[Lizenz der Adobe-CMaps](vendor/pdfjs/cmaps/LICENSE) ·
[ISO 32000-1, Abschnitt 9.10.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=301)

Bei Type-0-Schriften vergleicht der Worker Registry, Ordering und Supplement
von CIDFont und Encoding-CMap. Für `Identity-H` und `Identity-V` gilt die
Ausnahme aus [Regel 6.2.11.3.1-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621131-1).
Die Bibliothek verwendet die vordefinierten CMaps aus ISO 32000-1:2008,
Tabellen 118 und 119. Eine zusätzliche CMap wie `UniJIS-UTF32-H` kann
PDF.js lokal decodieren. Als bloßer Name verletzt sie trotzdem die
[Einbettungspflicht](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621133-1).
Für die Basis einer Encoding-CMap in `/UseCMap` prüft der Worker
[Regel 6.2.11.3.3-3](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621133-3).
Die [CID-Obergrenze](#cid-obergrenze-mit-verapdf-im-profil-3u-vergleichen)
gilt auch für ungenutzte und überschriebene Ziele in diesen eingebetteten CMaps.
Die Unicode-Zuordnung bleibt ein eigener Befund.

Ergänzende Namen aus der Adobe Glyph List stehen unter der mitgelieferten
[BSD-Lizenz](vendor/pdfjs/ADOBE-GLYPH-LIST.LICENSE).
Eingebettete Type-1- und CFF-Schriften können den verwendeten Codes eigene
Glyphennamen zuordnen. Der Worker liest diese Kodierungen einschließlich
namebasierter OpenType-CFF-Schriften und beachtet die PDF-`/Differences`.

Der [TrueType-Parser des Pakets](https://github.com/Streetblock/pdfa-validator/tree/e47bc8f4efd9b52a2650ce5bc29905e70b951b76#truetype-api-v1)
liest das ursprüngliche Schriftprogramm. Er prüft die Tabellenbereiche und
die Verweise von `loca` auf `glyf`. Bei nicht-symbolischen Schriften ermittelt
er Glyphenindizes aus der Microsoft-Unicode- oder Macintosh-Roman-`cmap`
und liest bei Bedarf die Glyphennamen aus `post`. PDF.js verbindet diese
Ergebnisse mit der PDF-Kodierung und der Adobe Glyph List. Unsichere
Zuordnungen bleiben offen.
[ISO 32000-1, Abschnitt 9.6.6](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=273)

Für nichtsymbolische TrueType-Schriften prüft der Worker in PDF/A-3a,
-3b und -3u die [Regel 6.2.11.6-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-2).
Die Basiskodierung muss über `/Encoding` oder `/BaseEncoding` als
`/WinAnsiEncoding` oder `/MacRomanEncoding` festgelegt sein. Der Worker
prüft alle Namen in `/Differences`, auch unbenutzte und überschriebene.
Schon bei einer leeren Liste benötigt das eingebettete Schriftprogramm
eine Microsoft-Unicode-Tabelle (3, 1). Eine beschädigte Liste lässt die
Glyphenauswahl offen. Bereits belegte Fehler der Basis oder einzelner
Namen bleiben erhalten. Der Name `.notdef` fehlt in der Adobe Glyph List
und verletzt damit die Kodierungsregel. Nur wenn ein Textoperator
`.notdef` tatsächlich auswählt, scheitert zusätzlich `6.2.11.8-1`.

Die [Regel `6.2.11.4.1-2`](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621141-2) prüft die verwendete Glyphe unabhängig von
`ToUnicode`. Findet der Worker weder in der unterstützten `cmap` noch
über den Namen in `post` die ausgewählte Glyphe, meldet er die fehlende
Abdeckung. Bei privaten Namen und Adobe-Namen für mehrere Unicode-Zeichen
zählt der exakte Name in `post`. Der Worker entfernt keine Namenszusätze
und deutet etwa `uni0041` nicht als `A`. Die Prüfung der Kodierung bleibt
davon unabhängig. Ein belegter Index außerhalb des Glyphenbestands ist ein Fehler.
Bei doppelten Microsoft-Unicode-Einträgen müssen die Tabellen für den
untersuchten Code übereinstimmen. Solche Einträge und Windows-Format 0
können die Glyphenfrage klären. Die für `/Differences` benötigte
Unicode-Tabelle bleibt in diesen Fällen unbestätigt.

Die [Bibliothek](https://github.com/Streetblock/pdfa-validator/tree/e47bc8f4efd9b52a2650ce5bc29905e70b951b76#font-descriptor-flags-api-v1)
prüft für `PDF-FONT-FLAGS`, ob in einem Schriftdeskriptor genau eines der
Kennzeichen Symbolic und Nonsymbolic gesetzt ist. Unabhängig davon prüft
`PDF-FONT-FLAGS-RESERVED`, ob die Bits 5, 8–16 und 20–32 null sind.
Beide Regeln gelten auch für CID-Schriften und unbenutzte Ressourcen.
`PDF-FONT-REPERTOIRE` vergleicht zusätzlich die Kennzeichnung einfacher
Schriften mit sämtlichen belegten Glyphennamen des eingebetteten Programms.
Bei CIDFontType2 genügt ein [nachgewiesenes Schriftzeichen außerhalb
des Adobe-Lateinzeichensatzes](docs/zugferd-vollpruefung.md#cid-schriften-ohne-glyphennamen),
um `Symbolic` zu bestätigen oder `Nonsymbolic` zu widerlegen. Bei
`Adobe-Identity` bleibt die Bedeutung der Kennungen offen.
Der Worker erfasst die Deskriptoren
beim Durchlaufen der PDF-Objekte. Eine unvollständige Prüfung bleibt offen,
sofern kein Verstoß nachgewiesen ist.

Bei einfachen TrueType-Schriften entscheidet das Symbolic-Bit in `/Flags`
über den Prüfpfad. `0` führt zur nichtsymbolischen Prüfung, `36` trotz
widersprüchlicher Bits zur symbolischen. Fehlende oder unlesbare Flags
lassen die Einordnung offen. Die [Regeln 6.2.11.6-3 und -4](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-3)
prüfen die PDF-Kodierung und die Einträge in der eingebetteten `cmap`.
Bei einer symbolischen Schrift ist eine benannte PDF-Kodierung unzulässig.
Ein Kodierungswörterbuch ohne auflösbare Basis bleibt hier offen.
Bei mehreren Einträgen ist Microsoft Symbol (3, 0) erforderlich, auch wenn
mehrere Einträge denselben Tabellenbereich verwenden. Bei symbolischen
Schriften und bei fehlendem `/Encoding` wählt der Worker zuerst Microsoft
Symbol (3, 0), danach Macintosh Roman (1, 0), sofern der Symbol-Eintrag fehlt.
Fehlen nachweislich beide, ist die Abdeckung sichtbarer Zeichen verletzt.
Das allein belegt keine Verwendung von `.notdef`. Unlesbare Tabellen und
mehrdeutige Zuordnungen bleiben offen. Bei symbolischen Schriften braucht
jeder verwendete Code eine explizite `ToUnicode`-Zuordnung.

Die native Macintosh-Tabelle bestimmt die Glyphe. Für die Textentnahme
braucht der Worker eine belegte Zuordnung, etwa über `/MacRomanEncoding`,
einen zulässigen Glyphennamen oder `ToUnicode`. Ein [impliziter Name](docs/zugferd-vollpruefung.md#implizite-truetype-namen)
aus einem Kodierungswörterbuch kann trotz fehlender Glyphe genügen.
Eine direkt angegebene
`/StandardEncoding` liefert diese Grundlage nicht. Ein gültiges
`ToUnicode`-Ziel hat Vorrang, auch bei unsichtbarem Text. Die
[Adobe Glyph List](https://github.com/adobe-type-tools/agl-specification#3-examples)
ordnet `.notdef` eine leere Zeichenfolge zu. Der Worker prüft einen
verbotenen Nullwert nur dort, wo er tatsächlich als Zielwert steht.
[ISO 32000-1, § 9.10.2](https://opensource.adobe.com/dc-acrobat-sdk-docs/standards/pdfstandards/pdf/PDF32000_2008.pdf#page=300) ·
[veraPDF-Regeln zur Unicode-Zuordnung](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-1)

Bei eingebetteten Type-1-Schriften liest der Worker den binären
`eexec`-Abschnitt und prüft, ob ausgewählte Glyphen in `CharStrings`
definiert sind. Für sichtbare Glyphen verfolgt er die Pfadoperationen,
Operanden und Aufrufe lokaler Subroutinen bis zum Ende des Programms.
Der Worker grenzt bei gefüllten Konturen die Bézier-Extrempunkte ein und
berücksichtigt erkannte Flex-Abläufe und `seac`-Verschiebungen. Bei `OtherSubrs`
prüft er unter anderem Counter Control und begrenzte Verzweigungen mit
`if` oder `ifelse`. Dazu kommen `repeat`-Blöcke mit feststehender
Wiederholungszahl und `for`-Blöcke mit festen ganzzahligen oder binär exakt
darstellbaren reellen Schleifenwerten.
Er bestätigt Rückgaben, deren Anzahl, Werte und Reihenfolge dem
Type-1-Ersatzverhalten entsprechen. Mehrdeutige Operationen und
unentscheidbare Konturgrenzen lassen den Befund offen.
[Adobe Type 1 Font Format, Kapitel 6 und 8](https://adobe-type-tools.github.io/font-tech-notes/pdfs/T1_SPEC.pdf#page=54)

Die [Type-1-Funktionen des Pakets](https://github.com/Streetblock/pdfa-validator/tree/e47bc8f4efd9b52a2650ce5bc29905e70b951b76#type-1-api-v1)
berechnen Konturgrenzen, prüfen Counter-Control-Gruppen und bestimmen
statisch nachweisbare Stack-Rückgaben von `OtherSubrs`. Der Fork übernimmt
weiterhin Entschlüsselung, Glyphenauflösung und CharString-Verarbeitung.
Er prüft, ob gleichnamige Glyphen die unterstützten PostScript-Operatoren
verdecken, und übergibt die gemeinsamen Rechengrenzen für die Konturprüfung.
Die Prüfungen laufen im bestehenden Worker ohne zusätzliche Laufzeitabhängigkeiten.

`6.2.11.7.2-2` beanstandet U+0000, U+FEFF und U+FFFE an jeder Stelle einer
verwendeten Zuordnung. Bei einer vollständig gelesenen CMap prüft der Worker
auch Zielwerte, die als Zeichenfolgen aus mehreren Unicode-Zeichen bestehen.
[veraPDF-Regelreferenz](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621172-1)
Die Farbfälle verwenden das RGB-Profil aus dem folgenden veraPDF-Beispiel.
Sie prüfen unter anderem passende und fehlende Output Intents, Standardfarbräume,
gleichlautende Profile in getrennten Streams und gezielt beschädigte ICC-Profile.
Die [Gegenproben zur Farbauswahl](tests/pdfa-color-cases.mjs) decken auch
das Überschreiben einer Farbe und die Wiederherstellung des Grafikzustands
vor dem Zeichnen ab. Bei ungültiger ICC-Signatur,
ungültigen Tag-Offsets und abweichender Komponentenzahl meldet die lokale
Strukturprüfung Befunde, die veraPDF 1.30.2 in diesen Testfällen ausließ.
Transparenzfälle prüfen unter anderem q/Q, Alpha-Konstanten, Blend-Listen,
Seiten- und Formgruppen sowie Soft Masks in Grafikzuständen und Bildern.
veraPDF 1.30.2 meldete bei /Compatible, bei einem Blend-Array mit /Normal
als erstem Eintrag und bei einer vom Bild überschriebenen Soft Mask eine
fehlende Seitenkalibrierung. Ungültige spätere Blend-Einträge blieben dort
ohne Befund. Die lokale Prüfung folgt der Auswahlreihenfolge nach
ISO 32000-1 §11.6.3 und dem Maskenvorrang nach §11.6.4.3.
Bei Anmerkungen bestätigte veraPDF 1.30.2 die Befunde für deckende und
transparente Stempel und für die inaktive Normaldarstellung einer
Schaltfläche. Bei fehlendem oder ungültigem /AS prüfte die Referenz auch die
übrigen Zustände und meldete im Test fehlende Seitenkalibrierung. Der lokale
Worker lässt die Transparenzprüfung dieser Darstellung in dem Fall offen.
Die Transferfunktionsfälle prüfen gültige Standardwerte, indirekte Parameter,
Clipping-Intervalle, Exponenten und gezielt beschädigte Definitionen. veraPDF
1.30.2 akzeptierte alle 45 Fälle für Profil 3b, darunter auch fehlendes /N,
mehrere Ein- oder Ausgänge und unzulässige Kombinationen von Exponent und
Domain. Die neuen Strukturbefunde beruhen auf den Anforderungen aus
ISO 32000-1, Abschnitten 7.10.1 und 7.10.3 sowie Tabelle 144.
Die Typ-0-Fälle prüfen zusätzlich reale Samplebytes, alle zulässigen
Bittiefen, Packung, Flate, Mapping-Standardwerte und abgeschnittene Daten.
veraPDF 1.30.2 bestätigte die gültigen Parameter und Sampletabellen der
Referenzfälle. Fehlerhafte Typ-0-Definitionen und zu kurze Sampledaten
blieben dort ohne entsprechenden Befund. Externe Daten und einen
unbekannten Filter lehnte die Referenz über ihre allgemeinen Streamregeln
ab. Der lokale Typ-0-Prüfumfang lässt die nicht gelesenen Sampledaten
in diesen beiden Fällen offen.
Für Typ 3 bestätigte veraPDF 1.30.2 die gültigen Intervallzuordnungen,
gemeinsam genutzten Teilfunktionen und verschachtelten Samplefunktionen.
Auch die gezielt beschädigten Bounds, Encode-Arrays und Teilfunktionen
akzeptierte die Referenz. Die lokale Prüfung bewertet diese Definitionen
nach ISO 32000-1, Abschnitt 7.10.4 und Tabelle 41.
Für Typ 4 bestätigte veraPDF 1.30.2 die positiven Rechenbeispiele.
Ungültige Syntax, falsche Operanden- und Ergebnistypen, Stackfehler und
eindeutige Rechenfehler blieben in diesem Referenzlauf ohne entsprechenden
Befund. Die lokalen Befunde beruhen auf den Anforderungen aus
ISO 32000-1, Abschnitt 7.10.5 und Tabelle 42.
Die ursprünglichen JP2-Testbilder wurden mit Pillow/OpenJPEG verlustfrei erzeugt und vor
dem Einbetten als Base64 auf ihre Pixel zurückgeprüft. Abwandlungen der
Header isolieren die Regeln und können absichtlich inkonsistent sein. Die Laufzeitprüfung
verwendet den lokalen JavaScript-Worker. veraPDF 1.30.2 bestätigte die
normalen RGBA-Beispiele und den Fehler bei fehlendem Seiten-Blendfarbraum.
Bei Grau plus Alpha und Flate-verpacktem JP2 meldete die Referenz zusätzliche
Farbregelfehler. Viele gezielt beschädigte Kanaldefinitionen, abgeschnittene
Codestream-Boxen und widersprüchliche Bildmaße blieben dort ohne Befund.
Diese Unterschiede sind durch die gemeinsamen Node-/Browser-Fälle erfasst.
Der zusätzliche Codestream-Vergleich mit veraPDF 1.30.2 bestätigte sieben
ausgewählte kleine Dateien als PDF/A-3b, jeweils mit 242 Assertions. Darunter
waren die echten Ein- und Vier-Tile-Bilder sowie eine reine Paketdatenänderung.
Die Referenz akzeptierte auch fehlendes EOC, falsches Psot, fehlendes COD und
einen ungültigen Wavelet-Wert. Die eigene Strukturprüfung meldet diese vier
Defekte anhand der T.800-Headeranforderungen. Die Referenz liefert für diese
Defekte daher keine Bestätigung. Gemeinsame Node-/Browser-Fälle prüfen
zusätzlich Headerreihenfolge, Komponenten- und Tile-Überschreibungen,
Tile-Part-Folgen und die Trennung von Alpha- und Codestream-Befunden.
Für Psot 0 wurden zusätzlich drei echte 1×1-Bilder mit RGBA, RGB und Grau
plus Alpha unabhängig dekodiert. Pillow 13.0.0 mit OpenJPEG 2.5.4 lieferte
nach alleiniger Änderung des Psot-Felds auf 0 dieselben Pixel, Bildmaße und
Farbmodi wie bei den Originalen. Dieser Entwicklungsvergleich bestätigt
diese positiven Beispiele; die Laufzeitprüfung dekodiert weiterhin keine
Bildpakete.

Die Datei tests/fixtures/verapdf-3b-6-8-t02-pass-a.pdf stammt aus dem
[veraPDF-Testkorpus](https://github.com/veraPDF/veraPDF-corpus/blob/bb75f4f0073d9350dfd058c0162a367e6fadf25e/PDF_A-3b/6.8%20Embedded%20files/veraPDF%20test%20suite%206-8-t02-pass-a.pdf)
(veraPDF Consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)).
SHA-256: 5b8fdee7090f0a0fb7266d10dd0f6f1f8a37d286e3c06b1aa82e01d6d4f0a8a4.
veraPDF 1.30.2 bestätigte die Originaldatei für Profil 3b. Der Vergleich
bestätigte außerdem die fünf Einzelbefunde anhand gezielter Defekte. Beim
Trailer prüft der JavaScript-Kern zusätzlich die beiden ID-Werte als Strings
und meldet auch einen vorhandenen /Encrypt-Schlüssel mit Nullwert. Bei EOF
zählt CR, LF oder CRLF jeweils als ein Zeilenumbruch. Diese Grenzfälle stimmen
mit dem Verhalten der Referenzversion nicht vollständig überein.
Bei den neuen Fällen bestätigt veraPDF 1.30.2 insbesondere 6.1.4-2. Ein kaputter
Objektoffset oder Revisionszeiger kann dort schon beim Laden zum Abbruch führen.
Einige abweichende Tabelleneinträge behandelt die Referenz als Parserwarnung.
Bei Anmerkungen und Aktionen bestätigt veraPDF 1.30.2 die Befunde unter anderem
für versteckte Flags, zusätzliche Aktionen und verbotene Aktionen in Ketten.
Der lokale Prüfer findet zusätzlich JavaScript-Aktionen im Namensbaum. Die
Referenzversion meldete bei diesem Testfall keinen Verstoß.

`src/pdf-validation.mjs` trennt PDF-Inspektion und Berichtbildung von der UI.
Die Funktion `extractInvoice(bytes, { parseXml, decodeXml, profileOf })` kann auch
in Node genutzt werden. Die drei Funktionen bilden einen strikten XML-Parseradapter
(wie `InvoiceValidation` im Browser). Node-Tests nutzen den bereits vorhandenen
jsdom-Parser. Mit selbst übergebenen Parsern oder PDF.js-Instanzen bleiben
die Befunde diagnostisch. Nur der eingebaute Prüfpfad kann die lokale Herkunft
einer künftigen Vollprüfung bestätigen. PDF.js kann in Node fehlende optionale
Canvas-Polyfills melden. Der getestete lesende Prüfpfad benötigt sie nicht.
