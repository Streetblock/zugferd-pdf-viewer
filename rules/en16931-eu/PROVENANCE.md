# EN 16931 in CII D16B and UBL 2.1

The two compiled stylesheets are derived from the European Commission's
[ConnectingEurope validation artefacts 1.3.17](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/tag/validation-1.3.17).
The upstream rules and their compiled forms are licensed under the
[European Union Public Licence 1.2](../xrechnung/CEN-LICENSE.txt).
Original source archives are available from the publisher.

| Syntax | Source archive | SHA-256 of archive |
| --- | --- | --- |
| CII | [en16931-cii-1.3.17.zip](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/download/validation-1.3.17/en16931-cii-1.3.17.zip) | `e5f3235824b6b38454b1d54cf3f14e01efb5b33971fbefc4e64997d0ef619e89` |
| UBL | [en16931-ubl-1.3.17.zip](https://github.com/ConnectingEurope/eInvoicing-EN16931/releases/download/validation-1.3.17/en16931-ubl-1.3.17.zip) | `bf02a0e3f6cbe692a4a28e70be7bdcaded5612b4169b543e13d6cb4f33c29e92` |

The [offline build](../../tools/build-en16931.mjs) pins both archives and the
original XSLT files. It adds a virtual XML base to the compiler inputs for
local resolution, compiles with xslt3 2.7.0 and gzip-compresses the SEF files.
The business rules and code lists are unchanged. The
[generated metadata](../../src/xml-validator/en16931-data.mjs) records
the original XSLT paths and hashes, compiler inputs, XSD bundles and both
compressed and uncompressed SEF hashes. The rebuild check compares executable
content ignoring the compiler timestamp and its dependent checksum. It also
checks the exact stored bytes against the metadata. No sample invoices or
source archives are included.

The schema bundles are shared with [CII](../xrechnung/PROVENANCE.md) and
[UBL](../xrechnung-ubl/PROVENANCE.md). The UN/CEFACT and OASIS notices
remain in the schema texts. Each document root has its own entry schema.
The optional 1.3.16 comparison uses only the CEN stylesheet from the
[KoSIT configuration of 2026-08-31](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/v2026-08-31).
Its three generic [scenarios](../xrechnung/source/scenarios.xml) have no
XRechnung stage or severity overrides. The corresponding source and
executable hashes are pinned in [the loader](../../src/xml-validator/en16931.mjs).

See the [build and comparison instructions](../../README.md#eigenständige-en-16931-prüfung)
and the [independent reference tests](../../tests/en16931-reference.test.mjs).
