# Kaufmännische Plausibilität

Eine Rechnung kann eine technische Prüfung bestehen und dennoch einen
auffälligen Betrag enthalten. Der Viewer berechnet jede Gleichung mit den
**angegebenen Zwischenbeträgen**. Ist nur die Steuer einer Gruppe zu hoch
und wurde mit diesem Wert schlüssig weitergerechnet, erscheint ein einziger
Hinweis. Die Ergebnisse von EN 16931, FeRD, KoSIT, PDF/A und der gesonderten
Umsatzsteuerprüfung bleiben erhalten.

## Berechnung

| Vergleich | Berechnung aus den XML-Angaben |
| --- | --- |
| Nettopreis BT-146 | Preis vor Nachlass BT-148 abzüglich Preisnachlass BT-147 bei vergleichbarer Preisbasis |
| Positionsbetrag BT-131 | Menge × Nettopreis ÷ Preisbasismenge, anschließend Positionszuschläge addieren und Positionsabschläge abziehen |
| Prozentualer Zu- oder Abschlag | Angegebene Basis × Prozentsatz ÷ 100 |
| Positionssumme BT-106 | Summe der abrechenbaren Positionen ohne doppelte Gruppen- und Unterpositionssummen |
| Abschläge BT-107 und Zuschläge BT-108 | Einzelbeträge auf Rechnungsebene einschließlich separat ausgewiesener Fracht bei EXTENDED |
| Netto BT-109 | BT-106 − BT-107 + BT-108 |
| Steuerbasis BT-116 | Positionsbeträge sowie Belegzu- und -abschläge derselben Kategorie und desselben numerischen Steuersatzes |
| Steuerbetrag BT-117 | BT-116 × Steuersatz ÷ 100, bei ausgewiesener Steuerfreiheit mit Satz null |
| Umsatzsteuer BT-110 | Summe der BT-117 in Rechnungswährung, ohne zweite Steuerwährung |
| Brutto BT-112 | BT-109 + BT-110 |
| Zahlbetrag BT-115 | BT-112 − Vorauszahlungen BT-113 + Rundung BT-114 einschließlich Vorzeichen |

Die [Positionsformel](https://docs.peppol.eu/poacc/billing/3.0/rules/ubl-peppol/PEPPOL-EN16931-R120/)
und die [Rechenbeispiele in Peppol BIS Billing, Abschnitte 9 und 10](https://docs.peppol.eu/poacc/billing/3.0/bis/)
dienen als Orientierung für die unabhängige Nachrechnung. Daraus folgt keine
Prüfung des Peppol-Profils. Der Viewer verwendet für den Vergleich keine
Toleranz. Andere Rundungsverfahren und vertragliche Besonderheiten können
einen Hinweis erklären.

[Dezimalwerte](../src/xml-validator/decimal.mjs) werden mit ganzzahligen
Koeffizienten verarbeitet. Bis zu 64 Stellen vor und 64 Stellen nach dem
Dezimalpunkt bleiben exakt. Die Division der Preisbasis erfolgt erst mit
dem vollständigen Produkt. Positionsgrundbetrag, einzelne Positionszu- und
-abschläge sowie aus Prozentsätzen berechnete Beträge werden jeweils auf
zwei Dezimalstellen gerundet. Bei einem halben Cent wird vom Nullpunkt weg
gerundet, also etwa 19,095 auf 19,10 und −19,095 auf −19,10. Diese Konvention
gilt im Rechenmodell für alle Währungen. Einzelpreise und Summen gemeldeter
Werte werden ohne Zwischenrundung verglichen. Gutschriften behalten ihre
XML-Vorzeichen. Ein negativer Restbetrag kann eine Überzahlung abbilden.

Fehlt die optionale Preisbasismenge, gilt eins. Ohne ausgewiesene
Vorauszahlung oder Rundung wird bei regulären Profilen jeweils null
angesetzt. MINIMUM kann Vorauszahlungen und Rundung je nach Ausgabe nicht
ausweisen. Dort bleibt der Vergleich ohne BT-113 offen. Leere, mehrdeutige,
überlange oder in fremder Währung ausgewiesene Eingabewerte liefern keine
Ersatzbeträge. Bei fehlender Steuerzuordnung oder doppelten Gruppen bleibt
die betroffene Zuordnung offen. Belege ohne Positionen lassen sich nur
teilweise nachrechnen.

## Zahlungsbedingungen

Bei einem positiven Zahlbetrag prüft der Viewer eine eindeutige Fälligkeit
vor dem Ausstellungsdatum. Bei CII werden Skonto-, Straf- oder Teilzahlungsfristen
davon getrennt. Für einen CII-Skontobetrag müssen Basis, Satz und Betrag
ausdrücklich angegeben sein. Der Vergleich von Raten mit BT-115 setzt
mindestens zwei eindeutig bezeichnete Teilbeträge ohne zusätzliche
Vorauszahlungen oder alternative Konditionen voraus. Freitext, Verträge,
tatsächlich geleistete Zahlungen und der Inhalt des PDF-Bildes fließen
nicht in die Berechnung ein.

## Zugriff und Grenzen

```js
import { readFile } from 'node:fs/promises';
import { assessPlausibility } from '../src/xml-validator/node.mjs';

const report = await assessPlausibility(await readFile('rechnung.xml'));
console.log(report.status, report.checked, report.open);
console.table(report.findings);
```

Der Browser exportiert dieselbe Funktion aus `dist/xml-validator.mjs`.
`validateInvoice` liefert den Bericht für denselben XML-Datenstand unter
`plausibility`. Bei PDF-Rechnungen bezieht sich `plausibility.sourceSha256`
auf das eingebettete XML. Die technische Entscheidung steht unter
`assessment.status`. Unbekannte Profile oder fehlende Regelpakete können
auch bei stimmiger Arithmetik eine technische Bewertung offenlassen.

| Status | Bedeutung |
| --- | --- |
| `consistent` | Alle anwendbaren Vergleiche waren möglich und unauffällig. |
| `review` | Mindestens ein Hinweis liegt vor. Weitere Vergleiche können offen sein. |
| `partial` | Mindestens ein Vergleich blieb offen, die geprüften Angaben waren unauffällig. |
| `not-assessed` | Keine belastbare Nachrechnung möglich. |

`checked` und `open` zählen geprüfte und offene Vergleiche. `findings`
enthält Fundstellen und Erläuterungen. Geldangaben sind Dezimalstrings mit
Punkt. `difference` ist `actual` minus `expected`. Die Anzeige zeigt bis zu
20 Hinweise. Der Bericht fasst bis zu 100 Hinweise und setzt bei weiteren
Treffern `truncated`. Die Prüfung ist auf 5 MiB XML, 5.000 Positionen,
5.000 Zu- und Abschläge sowie 256 Steuergruppen begrenzt. Bei mehr als
256 Zahlungsbedingungen bleibt deren Prüfung offen.

## Originalmuster als Regressionstests

- In ZUGFeRD 2.5.2 weisen E12 und E23 unterschiedliche Preisangaben auf.
  Bei E23 erklärt die Beschreibung 163,40 EUR Versicherungssteuer. Die
  strukturierten Angaben nennen 1.000,00 EUR Nettopreis und 1.163,40 EUR
  für eine Einheit als Positionsbetrag. In den deutschen 2.6-Mustern treten
  diese Preisabweichungen nicht mehr auf.
- Die Bau-Schlussrechnung X05_03 enthält in beiden deutschen Ausgaben eine
  Fälligkeit am 27. Juni und ein Rechnungsdatum am 30. Juni. Der Hinweis
  fordert zur Prüfung der Zahlungsvereinbarung auf.
- Bei vier der 39 KoSIT-Paare ergeben sich fünf Centabweichungen je Syntax.
  Die [Paarprüfung](../tests/kosit-reference.test.mjs) erwartet identische
  Befunde für die entsprechenden CII- und UBL-Dokumente.
- Die [24 Betragsfälle und ergänzenden Tests](../tests/plausibility.test.mjs)
  laufen mit `npm test`. Die [zwölf JVM-Gegenproben](../tests/kosit-plausibility-reference.test.mjs)
  gehören zu `npm run test:kosit`. Die deutschen Originalmuster laufen mit
  `npm run test:ferd:252` und `npm run test:ferd:260`.
