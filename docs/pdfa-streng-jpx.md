# 66 strengere Befunde in den JPEG-2000-Tests

Für keine der 66 von veraPDF 1.30.2 im Profil 3b akzeptierten Gegenproben
ist ein Fehlalarm belegt. Bei 63 PDFs scheitern ausschließlich ergänzende
PDF- oder JPEG-2000-Strukturprüfungen. Zwei PDFs verletzen zusätzlich je
eine JPEG-2000-Regel von PDF/A. Beim letzten PDF fehlt die aufgerufene
Ressource. Es enthält gar kein JPEG-2000-Bild.

| Testgruppe | PDFs | Nachgewiesene Fehler |
| --- | ---: | --- |
| [Alpha und JP2-Container](../tests/pdfa-jpx-alpha-cases.mjs) | 12 | Unzulässiger Maskenmodus, gleichzeitige Masken, fehlerhafte Kanalzuordnung, Boxgrenzen oder widersprüchliche Bildmaße |
| [Codestream](../tests/pdfa-jpx-codestream-cases.mjs) | 35 | Fehlende oder beschädigte Markierungen, falsche Längen, unvollständige Kacheln oder fehlerhafte Kodier- und Quantisierungsparameter |
| [Offenes Kachelteil](../tests/pdfa-jpx-open-ended-cases.mjs) | 15 | Unzulässige Fortsetzung nach einem offenen Kachelteil, fehlender Abschluss, unvollständige Kacheln oder unzulässige Paketmarkierungen |
| [Bittiefe](../tests/pdfa-jpx-rules-cases.mjs) | 3 | Widerspruch zwischen Bildkopf und SIZ |
| [Ressource](../tests/pdfa-jpx-applicability-cases.mjs) | 1 | `/X Do` ohne zugeordnetes XObject |

Die ersten 62 Dateien entsprechen den [einzeln aufgeschlüsselten
Bibliotheksproben](https://github.com/Streetblock/pdfa-validator/tree/9aa743d9572a13d0189efc1cfa32fc3fca999481#jpeg-2000-reference-cases).
Mehrere Fehler können dieselbe Datei betreffen. Insgesamt erscheinen
`PDF-JPX-CODESTREAM` 56-mal, `PDF-JPX-ALPHA` 13-mal und `PDF-SOFT-MASK`
zweimal. Diese Kennungen bezeichnen eigene Prüfungen.

## Entscheidende Gegenproben

- **Deckkraft.** [ISO 32000-1, 7.4.9](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=45)
  fordert bei aktivem `/SMaskInData` einen Deckkraftkanal für alle Farben
  und schließt eine separate `/SMask` aus. Mehrere Zuordnungen desselben
  Kanals sind nach [T.800, I.5.3.6](https://www.itu.int/rec/dologin_pub.asp?id=T-REC-T.800-201906-S%21%21PDF-E&lang=f&type=items#page=164)
  möglich. In einer Probe deklariert `cdef` zwei verschiedene Deckkraftkanäle
  und nur zwei Farbkanäle. Das verletzt zusätzlich [6.2.8.3-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6283-1).
  Wird der dritte Kanal wieder als Blau deklariert, stimmen alle Bytes mit
  dem RGBA-Kontrollfall überein.
- **Vollständigkeit.** [T.800, I.5.4](https://www.itu.int/rec/dologin_pub.asp?id=T-REC-T.800-201906-S%21%21PDF-E&lang=f&type=items#page=169)
  fordert einen vollständigen Codestream gemäß Anhang A.
  [A.4.2–4](https://www.itu.int/rec/dologin_pub.asp?id=T-REC-T.800-201906-S%21%21PDF-E&lang=f&type=items#page=27)
  regelt Kachelteile und Endmarkierung. `Psot = 0` ist beim letzten Teil
  zulässig. Auch dann muss der Codestream mit EOC enden. Eine nachfolgende
  separate JP2-Box ist zulässig. Die [Kodierparameter](https://www.itu.int/rec/dologin_pub.asp?id=T-REC-T.800-201906-S%21%21PDF-E&lang=f&type=items#page=34)
  bestimmen unter anderem, ob SOP und EPH vorkommen dürfen. Die Ausgabe
  einzelner Pixel durch einen toleranten Decoder belegt keine Vollständigkeit.
- **Bittiefe.** [T.800, I.5.3.1](https://www.itu.int/rec/dologin_pub.asp?id=T-REC-T.800-201906-S%21%21PDF-E&lang=f&type=items#page=156)
  schließt widersprüchliche Angaben im Bildkopf und im ersten Codestream
  ausdrücklich aus. Alle drei Bildköpfe melden acht Bit. Nur bei
  `mixed-siz` belegen die SIZ-Werte 9/8/8 zusätzlich einen Verstoß gegen
  [6.2.8.3-5](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6283-5).
  Bei `inconsistent-siz` (9/9/9) und `opacity-siz` (8/8/8 plus neun Bit
  Deckkraft) bleibt diese Einzelregel offen. Die Korrektur der SIZ-Werte
  stellt jeweils das gesamte ursprüngliche Kontroll-PDF bytegenau wieder her.
- **Ressource.** In `jpx-applicability-missing-resource.pdf` fehlt die von
  [6.2.2-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-622-2)
  verlangte Definition. Das Bildformat bleibt unbekannt. Ersetzt man
  ausschließlich den Aufruf durch `q Q`, entfällt der Ressourcenfehler.

Die [fünf Reparaturtests](../tests/pdfa-strict-jpx.test.mjs) verwenden
gleich lange Änderungen, sodass die PDF-Objektpositionen unverändert bleiben.
Sie prüfen den Wegfall der jeweiligen Ablehnungsgründe. Alle korrigierten
Kontrollen behalten das Gesamturteil `partial`.
