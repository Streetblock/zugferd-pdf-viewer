# EXTENDED für ZUGFeRD 2.5.2 und Factur-X 1.09.2

Die Regeln stammen aus dem [deutschen FeRD-Paket](https://www.ferd-net.de/publikationen-produkte/publikationen/detailseite/zugferd-252-deutsch)
von FeRD und FNFE-MPE. Die Metadaten der Prüfdateien nennen den 4. August 2026
als Veröffentlichung und den 1. September 2026 als Gültigkeitsbeginn.

- Originalarchiv `Factur-X-1.09.2-Zugferd-2.5.2-2026-08-04-FINAL-DE.zip`
- SHA-256 `c813c17500f305c8c3bf156eed03d66d19fdf207fc580f7ca086b7ed102dfb43`
- Profilverzeichnis `4. FACTUR-X_1.09.2_XSD_SCHEMATRON/4. Factur-X_1.09.2_EXTENDED/`

[Die sechs Originaldateien](source/) sind bytegetreu übernommen. Die vier
XSDs stammen direkt aus dem Profilverzeichnis. Das Prüfstylesheet
`FACTUR-X_EXTENDED.xslt` und die Codeliste `FACTUR-X_EXTENDED_codedb.xml`
stammen aus dessen Unterverzeichnis `_XSLT_EXTENDED/`.
[Die Quellprüfsummen](source-lock.json) beziehen sich auf die unveränderten
Dateien. Die [Laufzeitprüfsummen](manifest.json) erfassen zusätzlich die
abgeleiteten Dateien und die zum Übersetzen verwendeten Eingaben.

## Ableitungen für die Browserprüfung

Am 23. Dezember 2026 wurde aus den XSDs `schemas.json` erstellt.
`extended.sef.json` ist die mit xslt3 2.7.0 kompilierte Version des Prüfstylesheets.
Die [Compilerkopie](../../tools/compiler-input.mjs) erhält ein virtuelles
`xml:base` für die lokale Auflösung der Codeliste.

SaxonJS 2.7 kann bei Summen nicht typisierter XML-Knoten in
`BR-FXEXT-CO-10` und `BR-FXEXT-CO-13` den Typfehler `XPTY0004` auslösen.
In den zwei ausführbaren `xsl:when/@test`-Ausdrücken der Compilerkopie
werden deshalb vier Vorkommen von `xs:decimal(100)` durch `100` ersetzt.
Die numerische Typanpassung von XPath erhält den Faktor für Multiplikation
und Division. Rundung, Endkonvertierung, Toleranz und der im SVRL gemeldete
Originalausdruck bleiben erhalten. Der Build prüft die Anzahl der Ersetzungen.
[Grenzfälle](../../tests/profile-cases.mjs) prüfen für beide Regeln Beträge
innerhalb und außerhalb der Cent-Toleranz.

## Nutzung

Die [FeRD-Nutzungsbedingungen](https://www.ferd-net.de/ueber-uns/ressourcen-1/veroeffentlichungen/haftungsausschluss-und-nutzungsrechte)
verweisen für die technischen Artefakte auf die [Apache-Lizenz 2.0](../en16931-260/Apache-2.0.txt).
Die Anwendung nutzt EN 16931-1 und CEN/TS 16931-2 mit Erlaubnis der
Rechteinhaber CEN und DIN. CEN und DIN übernehmen für die Nutzung und die
Umsetzung in dieser Anwendung keine Haftung oder Gewähr. Im Zweifel gelten
die offiziellen Veröffentlichungen des DIN.
