# JPEG 2000 in sechs PDF/A-3b-Gegenproben

Bei sechs unterschiedlichen PDFs meldet veraPDF 1.30.2 insgesamt zehn
Verstöße gegen [6.2.8.3-1 und -5](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6283-1).
Die Bilddaten stützen keinen dieser Befunde. Die Regeln betreffen die
Zahl der Farbkanäle und die einheitliche Bittiefe. Das Gesamturteil des
Viewers bleibt bei allen sechs PDFs `partial`.

| Fälle | Bilddaten | Von veraPDF beanstandet |
|---|---|---|
| 28 und 31 | Flate vor JPX, RGBA. In Fall 31 reicht der letzte Kachelteil bis zum Ende des Codestreams (`Psot = 0`). | -1 und -5 |
| 30 und 32 | ASCIIHex vor JPX, RGBA bzw. RGB | -1 und -5 |
| 29 und 33 | Dasselbe Graubild mit Deckkraftkanal, einmal als Seitenbild und einmal als separate Maske | -1 |

Die [Filterreihenfolge nach ISO 32000-1, Tabelle 5](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=28)
bestimmt die Eingabe für JPXDecode. Nach dem ersten Filter stimmen alle
vier JP2-Datenströme bytegenau mit ihren direkt eingebetteten Gegenproben
überein. Das Bild enthält drei Farbkanäle. `ihdr` und der SIZ-Marker
weisen jeweils acht Bit pro Komponente aus. Eine `bpcc`-Box fehlt.

Bei beiden Graubildern beschreibt `cdef` den Kanal 0 als Farbe und Kanal 1
als Deckkraft für das ganze Bild. Damit bleibt ein Farbkanal gemäß
[ITU-T T.800, I.5.3.6](https://www.itu.int/rec/dologin_pub.asp?id=T-REC-T.800-201906-S%21%21PDF-E&lang=f&type=items)
und [ISO 32000-1, 7.4.9](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=44).
Im Seitenbild erlaubt `/SMaskInData 1` die Nutzung der Deckkraft.
Bei der separaten `/SMask` hat das Maskenbild selbst keinen solchen Eintrag.
Laut [Tabelle 89](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=216)
gilt dann der Standardwert 0. Die eingebettete Deckkraft wird ignoriert.
Ihre Kanalrolle bleibt gleich.

Die [Node-Tests](../tests/pdfa-critical-jpx.test.mjs) lesen die erzeugten
Bildströme unabhängig vom Viewer. Eine Änderung der Kanaldefinition zu zwei
Farbkanälen löst bei beiden Graubildern gezielt `-1` aus. Ein synthetischer
RGB-Kopf mit 39 Bit löst direkt und hinter beiden Filtern `-5` aus.
Die Tests prüfen diese Headerangaben und die Filterung. Sie treffen keine
Aussage über die vollständige Dekodierbarkeit beliebiger Bilddaten.

```sh
node --test tests/pdfa-critical-jpx.test.mjs
```
