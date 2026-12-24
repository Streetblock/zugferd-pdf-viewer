# Freigabetests für die XML-Validierung

Der [Freigabelauf](../tools/test-xml-release.mjs) kontrolliert die installierten
Regelpakete, den JavaScript-Prüfkern und dessen Übereinstimmung mit separaten
Prüfprogrammen. Eine bestandene Gegenprobe kann eine erwartete Ablehnung
oder einen dokumentierten Unterschied bedeuten. Die Ergebnisse beziehen sich
auf die geprüften Eingaben. Sie belegen keine vollständige Abdeckung aller
möglichen Rechnungen oder jeder einzelnen Regel.

## Vorbereitung und Aufruf

Benötigt werden Node ab 22.22.3, die Abhängigkeiten aus `npm ci`, ein JDK ab
17 mit `java` im Suchpfad und die folgenden lokalen Referenzen.

- [Zehn historische FeRD-Vollpakete](../README.md#regeldateien-einmalig-vorbereiten)
  in `../Referenzen/FeRD/` bzw. `FERD_HISTORICAL_DIR`. Einmalig mit
  `npm run setup:ferd:historical` für den Viewer vorbereiten.
- [Aktuelle FeRD-Muster und Komplettpaket 2.6.0 DE](../README.md#ferd-regression-mit-originalmustern)
  sowie das deutsche Vollpaket `Factur-X-1.09.2-Zugferd-2.5.2-2026-08-04-FINAL-DE.zip`
  im selben Referenzordner. Die Musterarchive lassen sich über
  `FERD_SAMPLES_ZIP`, `FERD_SAMPLES_252_ZIP` und `FERD_SAMPLES_260_ZIP` auswählen.
- [Europäische Referenzarchive](../README.md#eigenständige-en-16931-prüfung),
  [KoSIT-JAR und aktuelles Bundle](../README.md#kosit-als-zusätzliche-xrechnung-entwicklungsreferenz)
  einschließlich Testsuite und [historische KoSIT-Archive](../README.md#historischer-kosit-abgleich).
  Die im Einzeltest optionalen KoSIT-Quellarchive und Beispielsammlungen
  sind für eine vollständige Freigabe erforderlich.
- [Mustang-CLI 2.26.0](../README.md#mustang-ausschließlich-als-entwicklungsreferenz)
  als lokal geprüftes JAR. Die JARs und Original-ZIPs bleiben außerhalb des Git-Bestands.

```sh
npm run test:xml:release
```

Der Lauf arbeitet nach der Vorbereitung offline. Er prüft das ausgelieferte
Browsermodul bytegenau gegen einen frischen Build im Arbeitsspeicher sowie die
Prüfsummen des XML-Regelkatalogs einschließlich historischer Pakete,
die XRechnung-Varianten und die EN-16931-Quellen. Er führt anschließend
die in [package.json](../package.json) festgelegten Tests in getrennten
Node-Prozessen aus. Die Standardtests starten zeitweise einen lokalen
HTTP-Server. Es werden keine Rechnungen an externe Plattformen übertragen.

Jeder Lauf legt ein neues Verzeichnis `.test-artifacts/xml-release-…/`
mit Protokollen und einer `summary.json` an. Bei einer fehlenden Prüfung,
einem Fehler, einem Abbruch oder einem übersprungenen Test schlägt der
Lauf fehl. Für eine Freigabe müssen der Prozess erfolgreich enden und
`passed` im aktuellen Bericht wahr sein. Browserprüfungen laufen separat
über `npm run test:historical-browser` und `npm run test:pdf-browser`
mit den [lokalen Testwerkzeugen](../README.md#pdfjs-zusatztests-mit-chromium-und-mustang).

### Praxisbestand

Die KoSIT-Tests enthalten unter anderem 33 fachliche CII-/UBL-Paare und
sechs technische Paare der aktuellen CIUS. KoSIT beschreibt die
[Herkunft der fachlichen Testfälle](https://projekte.kosit.org/xrechnung/xrechnung-testsuite/-/commit/9df25ce26df95ea9d2737a58fa0074829acdaf76)
als anonymisierte Geschäftsfälle. Eine unabhängige Zuordnung zu konkreten
Rechnungserzeugern ist damit nicht belegt.

Mit einem [gesonderten anonymisierten Herstellerbestand](practice-corpus.md)
liest der Lauf nur die dort ausdrücklich bezeichneten XML-Dateien. Ohne
`PRACTICE_XML_DIR` bleibt dieser Teil sichtbar offen und
`practiceConfigured` ist falsch. Mit `--require-practice` führt der fehlende
Bestand zum Abbruch. Mit gesetztem Pfad ist ein erfolgreicher Abgleich
immer erforderlich. Der Einzelaufruf lautet `npm run test:practice`.

## BASIC und EXTENDED mit den Originalartefakten

`npm run test:ferd:profiles` vergleicht für jedes Profil zwölf Ausgaben von
2.0.1 bis 2.6.0. Die [Testdaten](../tests/ferd-profile-cases.mjs) enthalten
pro Ausgabe 42 BASIC- und 52 EXTENDED-Kontrollen. Die 1.128 Kombinationen
prüfen unter anderem Codelistenwechsel, Rundung, Steuerbeträge, Vorauszahlungen,
fehlende Pflichtangaben und die Behandlung von Gruppenpositionen. Dazu
kommen 28 unveränderte XML-Rechnungen aus dem deutschen Beispielsatz 2.5.2
und 31 aus dem deutschen Vollpaket 2.6.0.

| Profil | XML bestanden | Schema abgelehnt | Geschäftsregeln abgelehnt | Gesamt |
| --- | ---: | ---: | ---: | ---: |
| BASIC | 199 | 109 | 202 | 510 |
| EXTENDED | 320 | 46 | 311 | 677 |
| Gesamt | 519 | 155 | 513 | 1.187 |

Der [Loader](../tests/ferd-profile-originals.mjs) kontrolliert den Hash jedes
vollständigen Originalarchivs. Für 2.5.2 und 2.6.0 verifiziert er auch jede
entnommene Quelldatei gegen die lokalen Quellprüfsummen. Für alle 24
Kombinationen wird aus den vier Original-XSD die Prüfsumme des Schemaindex
ermittelt und mit dem Viewerbericht abgeglichen. Der
[Java-Test](../tests/FerdProfileReference.java) verwendet für die XSD-Prüfung
den Standardprozessor des JDK. Nach einem Schemafehler endet die Prüfung
des jeweiligen Falls. Bei gültigem Schema wertet SaxonJ aus dem KoSIT-JAR
die jeweilige FeRD-Prüfstufe mit der zugehörigen lokalen Codeliste aus.
Dabei kommt kein KoSIT-Szenario für XRechnung zum Einsatz.

| Regelstände | Unabhängig ausgeführte Quelle |
| --- | --- |
| 2.0.1, 2.1, 2.1.1, 2.2 | Originales Schematron mit dem ISO-Skeleton für XSLT 1 aus dem geprüften Mustang-JAR. 2.0.1 teilt sich das BASIC-Regelpaket mit EN16931. |
| 2.3, 2.3.2, 2.3.3, 2.4 | Unveränderte Original-XSLT. Bei 2.3 liegt die Codeliste lokal unter der von der XSLT angeforderten URI. |
| 2.5, 2.5.1 | Originale `.sch` mit dem ISO-Skeleton für XSLT 2. Die mitgelieferten XSLT unterscheiden diese beiden Ausgaben trotz korrigierter Gruppenregel nicht. |
| 2.5.2, 2.6.0 | Original-XSLT einschließlich der ursprünglichen numerischen Ausdrücke für EXTENDED. |

Bei 2.2 EXTENDED verwenden zwei Ausdrücke `xs:decimal`, ohne `xs` zu
deklarieren. Der Test bindet am erzeugten Stylesheet ausschließlich diesen
Präfix an `http://www.w3.org/2001/XMLSchema`. Die Prüfausdrücke und Codelisten
bleiben unverändert. Der Referenzlauf verwendet weder den Schematron-Compiler
des Viewers noch dessen vorübersetzte Regeldateien.

Der [Abgleich](../tests/ferd-profiles-reference.test.mjs) prüft pro Rechnung
Schemaentscheidung, Regelentscheidung, Anzahl ausgelöster Regeln und
die einzelnen Befunde. Er vergleicht unter anderem Schweregrad, Meldung,
Prüfausdruck und Fundstelle. Bei älteren Quellen ohne Regel-ID prüft er
den Kontext und die XML-Zeile anhand des XPath im Referenzbericht.
Die 722 Befunde umfassen auch Warnungen und erfolgreiche
Schematron-`report`-Bedingungen. Bei der Gruppenprobe von 2.5 erwartet
der Test die ursprüngliche Ablehnung und bei 2.5.1 die korrigierte Annahme.

## Vergleich mit Mustang

`npm run test:mustang:profiles` vergleicht [dieselben 59 Originale und
38 weitere Gegenproben](../tests/mustang-profiles-reference.test.mjs) mit
Mustang 2.26.0 und beiden aktuellen FeRD-Regelständen des Viewers.
Der Test bindet jeden Bericht über SHA-256 an die Eingabedatei.

Alle 59 Originale werden akzeptiert. Bei X10 und X15 aus 2.5.2 bleibt in
allen drei Auswertungen die Warnung `BR-FXEXT-E-08rev` sichtbar.
Bei 31 der 38 Gegenproben stimmen die Entscheidungen überein. In vier Fällen
folgt Mustang der Entscheidung von 2.5.2. Ein leeres `unitCode` scheitert
erst mit 2.6.0 am Schema, während ein fehlender Lieferblock in 2.6.0
zulässig ist. Beide Änderungen betreffen BASIC und EXTENDED. Bei drei
unbekannten Profilkennungen meldet der Viewer `unsupported` und Mustang
`invalid`. Eigene Rechenwarnungen von Mustang bleiben gesondert sichtbar.
Die in den Mustang-Berichten genannten Stylesheets liegen unter `ZF_250`.
Für Aussagen zu einer konkreten FeRD-Ausgabe zählt der direkte Vergleich
mit ihren Originalartefakten.
