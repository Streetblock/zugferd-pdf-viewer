# Strengere Ablehnungen bei Signaturen und Berechtigungen

Bei elf synthetischen Signaturen im Profil 3u und einer Berechtigungsprobe
im Profil 3b meldet veraPDF 1.30.2 keinen Verstoß. Für alle zwölf Ablehnungen
des Viewers gibt es einen strukturellen Grund. Die [Gegenproben](../tests/pdfa-strict-signature.test.mjs)
prüfen die Originalbytes getrennt von den vorgegebenen Erwartungen der
[Signaturfälle](../tests/pdfa-signature-rules-cases.mjs). Aussagen zur
Echtheit der Unterschrift oder zum Vertrauen in ein Zertifikat bleiben außen vor.

| Fälle | Befund | Entscheidende Beobachtung |
| --- | --- | --- |
| `odd-length`, `real-integer`, `fraction` | `6.4.3-1` | Ein fünfter Wert bildet kein Paar. Die Längenangaben mit `.0` und `.1` sind reelle PDF-Objekte. Die Korrektur des Arrays ergibt jeweils bytegenau die Kontroll-PDF. |
| `literal` | `PDF-SIGNATURE-HEX` | Der Literalstring liefert dieselben Bytes wie der Hexadezimalstring. Bei vorhandenem `/ByteRange` ist die Hexadezimalschreibweise vorgeschrieben. Alle drei PDF/A-Signaturregeln bestehen. |
| `nonzero-tail`, `extra-object` | `6.4.3-2` und `-3` | Nach dem vollständigen DER-Objekt stehen ein Fremdbyte oder ein zweites Objekt. Ersetzt man genau diesen Nachlauf durch Nullbytes, bestehen beide Prüfungen. |
| `indefinite`, `malformed-signer` | `6.4.3-2` und `-3` | Die äußere Sequenz hat eine unbestimmte Länge bzw. der einzige SignerInfo-Kandidat ist eine leere Sequenz. |
| `wrong-issuer`, `wrong-serial`, `wrong-key-id` | `6.4.3-2` | Das eingebettete Zertifikat ist unverändert. Ein einziges abweichendes Byte in der Kennung verhindert die Zuordnung. Die Anzahl der Unterzeichner besteht. |
| `perms-bad-after-unreadable` | `6.1.12-2` | Die zweite Signaturreferenz enthält trotz `/DocMDP` einen `/DigestValue`. Entfernt man allein den verbotenen Schlüssel, bleibt die erste Referenz unaufgelöst und das Ergebnis offen. |

Die [Abdeckung der signierten Revision](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-643-1)
setzt ein auswertbares Array aus ganzzahligen Paaren voraus.
[ISO 32000-1, Tabelle 252](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=476)
regelt den Datentyp und die Schreibweise von `/Contents`.
[Abschnitt 7.3.3](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=22)
unterscheidet Ganzzahlen und reelle Zahlen anhand ihrer Schreibweise.

Die [Zertifikatsregel](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-643-2)
und die [Regel zur Anzahl der Unterzeichner](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-643-3)
setzen beide ein korrektes DER-kodiertes PKCS#7-Objekt voraus.
Ein gemeinsamer Strukturfehler führt daher zu zwei Regelbefunden mit derselben
Ursache. Daraus lässt sich weder eine konkrete Zahl von Unterzeichnern noch
das Fehlen eines Zertifikats ableiten. Maßgeblich sind
[ISO 32000-1, 12.8.3.3 zur Nullauffüllung](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf#page=484),
[ITU-T X.690, 10.1 zur Längenangabe](https://www.itu.int/rec/T-REC-X.690-202102-I/en)
und [RFC 2315, 9.2 zu SignerInfo](https://www.rfc-editor.org/rfc/rfc2315#section-9.2).
Für die CMS-Variante mit Schlüsselkennung gilt die Zuordnung aus
[RFC 5652, 5.3](https://www.rfc-editor.org/rfc/rfc5652#section-5.3).

Das [Verbot von Digest-Einträgen bei DocMDP](https://github.com/veraPDF/veraPDF-validation-profiles/wiki/PDFA-Parts-2-and-3-rules#rule-6112-2)
betrifft auch weitere Referenzen im Array. Ein einzelner lesbarer Verstoß
genügt für die Ablehnung der [Berechtigungsprobe](../tests/pdfa-permissions-graphics-cases.mjs).
