# Historical XRechnung CIUS for CII and UBL

These packages support the six retired BT-24 series preceding 3.0 in the
[KoSIT configuration releases](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases).
Each row uses the final published configuration for its series. BT-24
identifies the series. A patch number or the sender's actual validator
configuration cannot be recovered from it. The selected date is part of
every historical result. See the [official archive](https://xeinkauf.de/xrechnung/versionen-und-bundles/).

| BT-24 | Specification | KoSIT release | Verified business examples (CII / UBL Invoice) |
| --- | --- | --- | ---: |
| 1.1 | 1.1 | [2018-08-31](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/release-2018-08-31) | — |
| 1.2 | 1.2.2 | [2019-12-30](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/release-2019-12-30) | 19 / 19 |
| 2.0 | 2.0.1 | [2020-12-31](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/release-2020-12-31) | 26 / 19 |
| 2.1 | 2.1.1 | [2021-11-15](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/release-2021-11-15) | 33 / 26 |
| 2.2 | 2.2.0 | [2022-11-15](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/release-2022-11-15) | 32 / 32 |
| 2.3 | 2.3.1 | [2023-05-12](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/release-2023-05-12) | 32 / 32 |

## Routing

The [archive registry](../../src/xml-validator/xrechnung-archives.mjs)
lists exact identifiers, official download URLs and SHA-256 values.
The 2018 configuration matches generic EN 16931 prefixes, and the 2019
configuration also uses prefix matching. Automatic selection in this
multi-format viewer requires an unambiguous, complete CIUS identifier.
An unknown extension, a generic EN identifier or a guessed patch suffix
cannot select a retired scenario. The 1.1 exception has three explicit forms.

- The [published 1.1 identifier](https://www.xoev.de/sixcms/media.php/13/XRechnung%2B1.1%2B-%2B30.pdf#page=58)
  uses `ce.eu` and a colon before `xoev-de`.
- The spelling with `cen.eu` and the same colon is documented in
  [KoSIT issue 9](https://projekte.kosit.org/xrechnung/xrechnung/-/issues/9).
- The form with `cen.eu` and `#compliant#urn:` appears in the
  [historical Peppol document type list](https://docs.peppol.eu/edelivery/codelists/old/v7.5/Peppol%20Code%20Lists%20-%20Document%20types%20v7.5.html).
  These spellings select the same 2018 rules without changing the invoice.

## Rebuilding and verifying

Place the six original ZIPs in `../Referenzen/KoSIT/` or set
`KOSIT_HISTORICAL_DIR`. Run `npm run build:xrechnung:historical`, then
`npm run build` to refresh the browser bundle if the manifest pins change.
Compiled files already ship with the application. No ZIP, Java process or
network service is needed to validate an invoice.

- The [build](../../tools/build-xrechnung-historical.mjs) verifies each whole
  archive before extraction. It selects the three CIUS scenarios, checks
  both XSLT locations in execution order and reads their individual severity
  overrides. The four CII D16B and sixteen UBL 2.1 schema files in use are
  byte-identical across the six archives and the corresponding shipped schema
  bundles. The build compares every file before sharing those bundles.
- Each manifest records the original configuration and stylesheet hashes,
  compiler inputs, adaptations, scenario settings and both compressed and
  executable hashes. The [browser and Node pins](../../src/xml-validator/xrechnung-manifests.mjs)
  bind the manifest before any stylesheet is expanded. A host that
  decompresses a file in transit must still deliver the pinned executable.
- Compilation uses xslt3 2.7.0 with a virtual base URI. Existing output is
  retained when only the build timestamp and its dependent checksum differ.
  The original XSLTs and test invoices remain unchanged outside the repository.
- Older XSLTs omit SVRL execution markers. The compiler copy adds a
  `fired-rule` marker on entry to each assertion template in those stylesheets.
  This adds execution evidence without changing the assertions, flags, text
  or locations. Both stages still require actual rule execution.
- KoSIT 1.2 through 2.3 inline their IBAN checks. The compiler copy casts
  the integral digit string before modulo 97 to `xs:decimal` where the
  original uses `xs:integer`, avoiding SaxonJS precision loss. The original
  SVRL test text is preserved. From 2.2, the debit check already uses decimal.

## Independent comparison

[The Java comparison](../../tests/kosit-historical-reference.test.mjs)
runs the unchanged scenarios with KoSIT Validator 1.6.3. It checks hashes,
scenario, XML assessment, schema result, both rule stages, original and
effective severities, rule IDs and XPath locations. Historical 1.x scenarios
lack `acceptMatch`. The process exit count can include warnings even for
accepted documents. The test verifies both the process count and the
per-document XML decision separately.

The [pinned suites](../../tests/kosit-historical-samples.mjs) contain 270
CIUS business examples. Seven generic EN examples from the 2018 configuration
sources are separate routing controls. Explicit 1.1 identifiers and UBL
CreditNote are covered by project controls evaluated by both engines.
The [FeRD cross-check](../../tests/kosit-ferd-samples.mjs) also exercises
older XRechnung XML in publisher PDFs and detached files. The original
archives, Java tool and test reports remain outside version control.

## Upstream notices

See the [KoSIT license and XRechnung notice](../xrechnung/KOSIT-LICENSE.txt),
[European rules license](../xrechnung/CEN-LICENSE.txt), [CII provenance](../xrechnung/PROVENANCE.md)
and [UBL provenance](../xrechnung-ubl/PROVENANCE.md). Original schema
notices are retained in the shared files. The comparison is a regression
test and provides no KoSIT certification or current submission approval.
