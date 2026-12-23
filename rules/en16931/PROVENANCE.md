# EN16931 für ZUGFeRD 2.5.2 und Factur-X 1.09.2

Die Regeln stammen aus dem [deutschen FeRD-Paket](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)
von FeRD und FNFE-MPE. Die Metadaten der Prüfdateien nennen den 4. August 2026
als Veröffentlichung und den 1. September 2026 als Gültigkeitsbeginn.

- Originalarchiv `Factur-X-1.09.2-Zugferd-2.5.2-2026-08-04-FINAL-DE.zip`
- SHA-256 `c813c17500f305c8c3bf156eed03d66d19fdf207fc580f7ca086b7ed102dfb43`
- Profilverzeichnis `4. FACTUR-X_1.09.2_XSD_SCHEMATRON/3. Factur-X_1.09.2_EN16931/`

[Die sechs Originaldateien](source/) sind bytegetreu übernommen. Die vier
XSDs stammen direkt aus dem Profilverzeichnis. Das Prüfstylesheet
`FACTUR-X_EN16931.xslt` und die Codeliste `FACTUR-X_EN16931_codedb.xml`
stammen aus dessen Unterverzeichnis `_XSLT_EN16931/`.
[Die Quellprüfsummen](source-lock.json) beziehen sich auf die unveränderten
Dateien. Die [Laufzeitprüfsummen](manifest.json) erfassen zusätzlich die
abgeleiteten Dateien und die zum Übersetzen verwendeten Eingaben.

## Ableitungen für die Browserprüfung

Am 23. Dezember 2026 wurde aus den XSDs `schemas.json` erstellt.
`en16931.sef.json` ist die mit xslt3 2.7.0 kompilierte Version des Prüfstylesheets.
Die [Compilerkopie](../../tools/compiler-input.mjs) erhält ein virtuelles
`xml:base` für die lokale Auflösung der Codeliste.

## Nutzung

Die [FeRD-Nutzungsbedingungen](https://www.ferd-net.de/ueber-uns/ressourcen-1/veroeffentlichungen/haftungsausschluss-und-nutzungsrechte)
verweisen für die technischen Artefakte auf die [Apache-Lizenz 2.0](../en16931-260/Apache-2.0.txt).
Die Anwendung nutzt EN 16931-1 und CEN/TS 16931-2 mit Erlaubnis der
Rechteinhaber CEN und DIN. CEN und DIN übernehmen für die Nutzung und die
Umsetzung in dieser Anwendung keine Haftung oder Gewähr. Im Zweifel gelten
die offiziellen Veröffentlichungen des DIN.

Die früher aus Mustangproject übernommenen Regeldateien sind durch die
Originale von FeRD und FNFE-MPE ersetzt. Die bisherigen Hinweise zu
[Mustangproject](UPSTREAM-NOTICE.txt), den [Lizenztexten des Projekts](UPSTREAM-LICENSE.txt)
und der [CEN EUPL 1.2](CEN-EUPL-1.2.txt) bleiben zur Einordnung der älteren
Herkunft und der optionalen Entwicklungsreferenz erhalten.
