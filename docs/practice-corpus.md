# Optionaler lokaler Abgleich mit Praxisrechnungen

Die Testmails mit offiziellen Mustern und die künstlichen Gegenproben
belegen keine Abdeckung realer Rechnungserzeuger. Im Projekt ist derzeit
kein zur Nutzung freigegebener, anonymisierter Bestand verschiedener
Hersteller hinterlegt. Ohne einen solchen Bestand bleibt diese Prüfung offen.

## Lokalen Bestand vorbereiten

1. Ausschließlich bereits anonymisierte und für diesen internen Test
   freigegebene XML-Dateien verwenden. Vorher auch Freitext, Adressen,
   Kontodaten, Identifikatoren, Anhänge und deren Metadaten kontrollieren.
   Das Testprogramm anonymisiert keine Daten und kann eine Freigabe nicht
   selbst feststellen.
2. In einem lokalen Verzeichnis außerhalb der Repositories je Hersteller
   ein stabiles neutrales Kürzel vergeben, beispielsweise `V01` und `V02`.
   Die Fall-ID `V01-001` bezeichnet `V01-001.xml` im selben Verzeichnis.
   Die Zuordnung zu den tatsächlichen Herstellern gehört weder ins Manifest
   noch in den Prüfbericht.
3. Den SHA-256-Wert der **anonymisierten** Bytes und die Sollentscheidung
   für genau diesen Datenstand unabhängig festlegen. Dazu eignen sich etwa
   der lokale KoSIT-Abgleich für XRechnung und die Originalregeln des
   zutreffenden ZUGFeRD-Profils. Bei Änderungen der Anonymisierung auch
   Sollwerte und Prüfsumme neu prüfen.
4. Eine lokale `manifest.json` mit `version` 1 und `kind`
   `anonymized` anlegen. Die Kennzeichnung bestätigt die zuvor erfolgte
   Prüfung durch den Korpusverantwortlichen. Die Testdaten und das
   Manifest bleiben außerhalb von Git.

Das Manifest enthält 2 bis 256 Fälle aus mindestens zwei unterschiedlichen
Herstellerkürzeln. Die Fall-IDs folgen dem Muster `V00-000`. IDs und
Prüfsummen müssen eindeutig sein. Zulässig sind reguläre Dateien im
Korpusverzeichnis bis 5 MiB je XML und 256 KiB für das Manifest.
Symbolische Links sind für diese Dateien ausgeschlossen.

| Feld je Fall | Erwartung |
| --- | --- |
| `id` | Neutrale Fall-ID ohne Dateiendung |
| `sha256` | 64 hexadezimale Kleinbuchstaben oder Ziffern |
| `syntax` | `cii`, `ubl-invoice` oder `ubl-creditnote` |
| `profileId` | Vom Viewer erwartete Spezifikationskennung BT-24 |
| `status` | Technische Gesamtentscheidung `pass`, `fail` oder `unknown` |
| `reason` | `passed` bei `pass`, `technical-error` bei `fail`. Bei `unknown` nur `historical-profile`, `version-uncertain` oder `unsupported-profile` |

## Synthetisches Konfigurationsbeispiel

Die beiden folgenden Fälle entsprechen den Testdateien
[`invoice-basic.xml`](../tests/fixtures/invoice-basic.xml) und
[`invoice-xrechnung-ubl.xml`](../tests/fixtures/invoice-xrechnung-ubl.xml)
mit LF-Zeilenenden. Beide Herstellerkürzel sind erfunden. Der Praxislauf
lehnt ein Manifest mit der Kennzeichnung `synthetic` ab.

```json
{
  "version": 1,
  "kind": "synthetic",
  "cases": [
    {
      "id": "V01-001",
      "sha256": "9bcd3de9a6855e99f1ead7c3b40d6cb5410bdd4a87148fa7b47a309e24270ae1",
      "syntax": "cii",
      "profileId": "urn:cen.eu:en16931:2017#compliant#urn:factur-x.eu:1p0:basic",
      "status": "pass",
      "reason": "passed"
    },
    {
      "id": "V02-001",
      "sha256": "4b1ed9d16c8023a2abe5147873804c0edfc61ce9f6b363e41b8ef9cbe1b3e416",
      "syntax": "ubl-invoice",
      "profileId": "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0",
      "status": "pass",
      "reason": "passed"
    }
  ]
}
```

## Ausführen

Der [Selbsttest](../tests/practice-corpus.test.mjs) erzeugt seine
eigenen synthetischen Kontrollen in einem temporären Verzeichnis.
Er benötigt keinen Praxisbestand.

```sh
node --test tests/practice-corpus.test.mjs
```

Für den [expliziten Praxislauf](../tests/practice-reference.test.mjs)
muss der absolute Pfad zum freigegebenen lokalen Korpus angegeben sein.

```sh
PRACTICE_XML_DIR=/absoluter/lokaler/pfad node --test tests/practice-reference.test.mjs
```

Der Lauf liest ausschließlich aufgelistete XML-Dateien und überprüft
die Prüfsummen vor der Validierung und im Ergebnis von `validateInvoice`.
Geprüft wird das technische Gesamturteil mit der normalen automatischen
Regelauswahl. Parser und Validator laufen in einem eigenen Prozess ohne
Weitergabe von Standardausgabe oder Fehlerausgabe. Der Test meldet nur
Fallzahl und Zahl der Herstellerkürzel oder die laufende Fallnummer mit
einer festen Fehlerkategorie. Es gibt keinen Upload und keine Ausgabe
von Rechnungsdaten. Fehlender Bestand, abweichende Sollwerte oder
Laufzeitfehler lassen den expliziten Praxislauf scheitern.
