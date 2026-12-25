# 72 strengere Ablehnungen bei Schriften und CMaps

Im Vergleich mit veraPDF 1.30.2 betreffen 72 der 157 zusätzlichen
Ablehnungen Schriften und CMaps. Alle 72 sind synthetische PDF/A-3u-Proben.
Für jede gibt es mindestens einen belegbaren Verstoß. Die Tabelle zählt
jedes Dokument einmal. Die [Gegenproben](../tests/pdfa-strict-font.test.mjs)
ändern gezielt einzelne Angaben und prüfen den betroffenen Einzelbefund.

| Dateien | Hauptbefund | Entscheidender Nachweis |
| ---: | --- | --- |
| 24 | `PDF-FONT-FLAGS-RESERVED` | [ISO 32000-1, 9.8.2 und Tabelle 123](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=291) reserviert die Bits 5, 8–16 und 20–32. Sie müssen null sein. In dieser Auswahl sind 22 einzelne Bits bis Position 31, eine Kombination und der Wert 16 enthalten. Bei Bit 32 lehnt auch veraPDF wegen der Ganzzahlgrenze ab. |
| 8 | `PDF-FONT-FLAGS` | Bei `/Flags 0` fehlen beide Symbolkennzeichen. Von Bit 3 und Bit 6 muss genau eines gesetzt sein. |
| 22 | `PDF-FONT-REPERTOIRE` | Die [Originalprogramme](zugferd-vollpruefung.md#zeichenvorrat-der-eingebetteten-schrift) zeigen zehn rein lateinische, als symbolisch markierte Schriften und zwölf fälschlich als nichtsymbolisch deklarierte Schriften. Letztere enthalten fünf Fälle mit Namen außerhalb D.2 und sieben mit [nachgewiesenen CJK-Zeichen](zugferd-vollpruefung.md#cid-schriften-ohne-glyphennamen). |
| 7 | [6.2.11.6-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-2) | Zweimal steht ein unbenutztes `.notdef` in `/Differences`. Fünf weitere Namen fehlen ebenfalls in der [Adobe Glyph List](https://github.com/adobe-type-tools/agl-aglfn/blob/master/glyphlist.txt). Auch bei unsichtbarem Text ohne Schriftprogramm gilt die Anforderung an die Namen. |
| 3 | [6.2.11.4.2-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621142-2) | Unter `/CIDToGIDMap /Identity` fehlt im vorhandenen `/CIDSet` jeweils ein Bit für eine eingebettete CID. |
| 3 | [6.1.13-10](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6113-10) | Die [CMaps](../tests/pdfa-cid-limit-cases.mjs) deklarieren den Zielwert 4.294.967.297 bei `cidchar` oder 65.536 bei `notdefchar` und `notdefrange`. Die Obergrenze ist 65.535. |
| 3 | `6.2.11.2-2`, `-4`, `-6` | Zweimal fehlt ein gültiger `/Subtype`. Im dritten Fall ist `/FirstChar 65.5` keine Ganzzahl. Mit `/LastChar 65` ergibt sich auch keine zulässige Länge für `/Widths` ([Tabelle 111 und TrueType-Vorgaben](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=263)). |
| 2 | `PDF-CMAP-WMODE`, `6.2.11.6-1` | Ein unzulässiger Schreibmodus und eine nichtsymbolische TrueType-Schrift mit zwei ausschließlich symbolischen `cmap`-Einträgen. |

## Abgrenzung der zusätzlichen Prüfungen

Die ersten 54 Dokumente betreffen ISO 32000-1. Diese Basisanforderungen
gelten auch für unbenutzte Ressourcen gemäß der Klarstellung der
[ISO-Arbeitsgruppe, A010](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=15).
In allen 54 Fällen beseitigt die Änderung des Deskriptors den untersuchten
Fehler bei unveränderten Schriftprogrammen, Textcodes und Unicode-Tabellen.
Zwei Dokumente fallen in mehrere Gruppen. Bei `missing-symbol-pair.pdf`
ist zusätzlich zum reservierten Bit das Symbolpaar falsch. Bei
`ttf-zero-flags-notdefUnused.pdf` bleibt nach der Flag-Korrektur
der [unzulässige Name](zugferd-vollpruefung.md#notdef-bei-truetype) bestehen.

Bei `font-cmap-out-of-range.pdf` sind die beiden `/WMode`-Werte gleich.
Der bisherige Fehler bei der [Gleichheitsprüfung 6.2.11.3.3-2](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-621133-2)
war ein Fehlalarm. Die 2 ist nach [Tabelle 120](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=285)
unzulässig. Der eigenständige Befund `PDF-CMAP-WMODE` begründet daher
weiterhin die Ablehnung. Bei den Werten 1 und 0 scheitert allein die
Gleichheit, bei 2 und 0 scheitern beide Prüfungen. Bei
`font-cmap-symbol-duplicate.pdf` ergibt auch die zweite Tabelle mit Kennung
`(3,0)` keine [nichtsymbolische Zuordnung](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-62116-1).

Für die drei CIDSet-Proben liest der Test unabhängig vom Worker drei
Glyphen aus `maxp`. [Tabelle 117](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=278)
ordnet bei `/Identity` jeder CID den gleich nummerierten Glyphenindex zu.
Somit müssen gemäß [Tabelle 124](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=293)
die drei höchsten Bits des ersten Bytes gesetzt sein, einschließlich CID 0.
Das gilt [auch für unbenutzte CIDs](https://pdfa.org/wp-content/uploads/2017/07/TechNote0010.pdf#page=22).
Das Ergänzen des jeweils fehlenden Bits genügt in allen drei Proben.
