# Drei Abweichungen zu veraPDF 1.30.2 bei PDF/A-3u

Die [Gegenproben](../tests/pdfa-critical-structure.test.mjs) prüfen die
betroffenen Einzelregeln. Sie bestätigen weder die Echtheit einer Signatur
noch die vollständige Konformität der PDF-Datei.

## Abdeckung der signierten Revision

[Regel 6.4.3-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-643-1)
fordert die gesamte Revision mit Ausnahme des eigenen Signaturwerts.
Der Test zählt für jedes Byte, wie oft es in den angegebenen Bereichen liegt.
Bei beiden Dateien ist allein die Zeichenkette von `/Contents` einschließlich
der beiden Begrenzer ausgespart. Der Viewer meldet jeweils `pass`.

* **`signature-rules-direct-dictionary.pdf`** enthält das Signaturwörterbuch
  direkt als Feldwert `/V`. [ISO 32000-1, 12.7.4.5](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=454)
  erlaubt hier ein Wörterbuch. [Abschnitt 12.8.1](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=474)
  verlangt direkte Werte **im** Wörterbuch. Die gesonderte Vorgabe für
  [`/DocMDP`, Tabelle 258](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=485)
  greift bei diesem gewöhnlichen Signaturfeld nicht. Im
  [veraPDF-Modell](https://github.com/veraPDF/veraPDF-validation/blob/94caa46c1a594512247fbd46c808edae39469542/validation-model/src/main/java/org/verapdf/gf/model/impl/pd/signature/GFPDSignature.java#L57-L65)
  bleibt der Startoffset bei direktem `/V` auf `-1`.
* **`signature-rules-split.pdf`** teilt den Abschnitt vor der Signatur bei
  Byte 25 in zwei direkt benachbarte Teile. [Tabelle 252](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=476)
  beschreibt Paare aus Start und Länge. Für die Abdeckung betrachten wir
  lückenlos aufeinanderfolgende Paare zusammen. So ergeben sich die beiden
  getrennten Bereiche vor und nach dem Signaturwert. Der
  [Vergleich in veraPDF](https://github.com/veraPDF/veraPDF-validation/blob/94caa46c1a594512247fbd46c808edae39469542/validation-model/src/main/java/org/verapdf/gf/model/impl/pd/signature/GFPDSignature.java#L116-L139)
  setzt die Darstellung mit zwei Paaren voraus.

Eine Aufteilung nach der Signatur besteht ebenfalls. Ein fehlendes, ein
doppelt gezähltes Byte oder eine um ein Byte verschobene Aussparung führen
jeweils zu `fail` bei `6.4.3-1`. Die beiden übrigen Strukturregeln bestehen.

## Rein unsichtbarer Text

Bei **`font-cmap-symbol-only-invisible.pdf`** enthält die als nichtsymbolisch
deklarierte TrueType-Schrift ausschließlich eine Symbol-`cmap`.
[Regel 6.2.11.6-1](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-1)
bezieht sich auf zur Darstellung verwendete Schriften. Die veröffentlichte
Prüfbedingung von veraPDF betrachtet am Schriftprogramm die Kennzeichnung und
die `cmap`-Einträge. Im Beispiel kommt ausschließlich `3 Tr` vor, daher lautet
unser Befund `not-applicable`.

Ändert der Test allein die Ziffer des Textmodus, scheitert die Regel in allen
sieben anderen Modi. Auch `7 Tr` benötigt die Kontur für den Beschneidungspfad
([ISO 32000-1, Tabelle 106](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=254)).
Die sichtbare Kontrollschrift mit passender Windows-Zuordnung besteht.
