# XRechnung 3.0 CIUS in UBL 2.1

The two scenarios come from the [KoSIT configuration of 2026-08-31](https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/tag/v2026-08-31)
for XRechnung 3.0.2. Run `npm run build:ubl` with the local
[KoSIT bundle](../../README.md#kosit-als-zusätzliche-xrechnung-entwicklungsreferenz)
or pass its path after `--`. The build verifies the bundle and the inner
configuration ZIP before extracting any entries. Original archives, reports
and KoSIT sample invoices stay outside Git.

- `schemas.json` contains the unmodified [UBL 2.1](https://docs.oasis-open.org/ubl/os-UBL-2.1/UBL-2.1.html)
  Invoice and CreditNote entry schemas and 14 common schema files, including
  the copyright and redistribution notices. Relative imports are preserved.
- `cen.sef.json` and `xrechnung.sef.json` are compiled by xslt3 2.7.0 from
  EN 16931 UBL 1.3.16 and XRechnung UBL 2.6.0. The virtual base and the
  [IBAN numeric precision adjustment](../xrechnung/PROVENANCE.md) apply only
  to compiler inputs. Neither the XML nor the rule conditions are rewritten
  at runtime. Both syntax bindings use the same compiled files.
- `manifest.json` records hashes for the original sources, compiler inputs
  and runtime files. The build compares both scenarios to the original
  identifier, namespaces, XSD paths, ordered stages and severity overrides.
  Both downgrade BR-CL-21 and BR-CL-23 to warnings. Only Invoice promotes
  UBL-CR-646 to an error. Rebuilding retains the published SEF bytes if
  the executable code is identical, ignoring the new compiler timestamp and
  its dependent checksum for this comparison only.

Licenses and notices for the rule sets are [CEN EUPL-1.2](../xrechnung/CEN-LICENSE.txt)
and [KoSIT Apache-2.0 and XRechnung notice](../xrechnung/KOSIT-LICENSE.txt).
The two project fixtures are synthetic test data. These comparisons do not
constitute certification by KoSIT.
