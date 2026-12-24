window.PDFAttachmentExtractor = class PDFAttachmentExtractor {
    async extractXML(fileOrBytes, { germanApplication = false, compatibilityMode = false } = {}) {
        const bytes = fileOrBytes instanceof Uint8Array ? fileOrBytes : new Uint8Array(await fileOrBytes.arrayBuffer());
        const { extractInvoice } = await import('./pdf-validation.mjs');
        const V = window.InvoiceValidation;
        return extractInvoice(bytes, { parseXml: V.parse, decodeXml: V.decode, profileOf: V.profile, germanApplication, compatibilityMode });
    }
};

// German display labels for BT-3 (FeRD 2.5.2, code lists v17b, UNTDID 1001).
// Profile-specific acceptance belongs to Schematron. Never infer the sign from BT-3.
const invoiceTypeLabels = new Map([
    ["71", "Zahlungsaufforderung"],
    ["80", "Belastung für Waren oder Dienstleistungen"],
    ["81", "Gutschrift für Waren oder Dienstleistungen"],
    ["82", "Verbrauchsabrechnung"],
    ["83", "Gutschrift für finanzielle Anpassungen"],
    ["84", "Belastung für finanzielle Anpassungen"],
    ["102", "Steuermitteilung"],
    ["130", "Rechnungsdatenblatt"],
    ["202", "Abrechnung zur Direktzahlung"],
    ["203", "Vorläufige Bewertung des Leistungsstands"],
    ["204", "Bewertung des Leistungsstands"],
    ["211", "Antrag auf Abschlagszahlung"],
    ["218", "Schlusszahlungsanforderung nach Fertigstellung"],
    ["219", "Zahlungsanforderung für fertiggestellte Einheiten"],
    ["261", "Kaufmännische Gutschrift im Gutschriftverfahren"],
    ["262", "Sammelgutschrift für Waren oder Dienstleistungen"],
    ["295", "Rechnung über eine Preisänderung"],
    ["296", "Gutschrift wegen Preisänderung"],
    ["308", "Delkredere-Gutschrift"],
    ["325", "Pro-forma-Rechnung"],
    ["326", "Teilrechnung"],
    ["331", "Handelsrechnung mit Packliste"],
    ["380", "Rechnung"],
    ["381", "Kaufmännische Gutschrift"],
    ["382", "Provisionsabrechnung"],
    ["383", "Belastungsanzeige"],
    ["384", "Korrekturrechnung"],
    ["385", "Sammelrechnung"],
    ["386", "Vorauszahlungsrechnung"],
    ["387", "Miet- oder Überlassungsrechnung"],
    ["388", "Steuerrechnung"],
    ["389", "Gutschrift durch den Leistungsempfänger"],
    ["390", "Delkredere-Rechnung"],
    ["393", "Abgetretene Rechnung (Factoring)"],
    ["394", "Leasingrechnung"],
    ["395", "Konsignationsrechnung"],
    ["396", "Gutschrift zu einer abgetretenen Rechnung (Factoring)"],
    ["420", "Zahlungsgutschrift per OCR-Beleg"],
    ["456", "Belastungsavis"],
    ["457", "Storno einer Belastung"],
    ["458", "Storno einer Gutschrift"],
    ["471", "Korrekturrechnung im Gutschriftverfahren"],
    ["472", "Korrekturrechnung bei Factoring"],
    ["473", "Korrekturrechnung im Gutschriftverfahren bei Factoring"],
    ["500", "Vorauszahlungsrechnung im Gutschriftverfahren"],
    ["501", "Rechnung im Gutschriftverfahren bei Factoring"],
    ["502", "Kaufmännische Gutschrift im Gutschriftverfahren bei Factoring"],
    ["503", "Gutschrift zur Vorauszahlung"],
    ["527", "Belastungsanzeige im Gutschriftverfahren"],
    ["532", "Spediteurgutschrift"],
    ["553", "Meldung des Spediteurs über Rechnungsabweichungen"],
    ["575", "Versicherungsrechnung"],
    ["623", "Spediteurrechnung"],
    ["633", "Hafengebührenbeleg"],
    ["751", "Buchungshilfe"],
    ["780", "Frachtrechnung"],
    ["817", "Anspruchsmeldung"],
    ["870", "Konsularrechnung"],
    ["875", "Abschlagsrechnung (Bau)"],
    ["876", "Teilschlussrechnung (Bau)"],
    ["877", "Schlussrechnung (Bau)"],
    ["935", "Zollrechnung"],
]);

function invoiceType(code) {
    const label = invoiceTypeLabels.get(code);
    return {
        invoiceTypeCode: code || "Unbekannt",
        invoiceTypeLabel: label ?? "Unbekannt",
        invoiceTypeDisplay: label ? `${label} (${code})` : code ? `Code ${code}` : "Unbekannt",
    };
}

const ramNamespace = "urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100";
const udtNamespace = "urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100";

function directChildren(node, name, namespace = ramNamespace) {
    return Array.from(node?.children ?? []).filter(child => child.localName === name && child.namespaceURI === namespace);
}

function onlyChild(node, name, namespace) {
    const matches = directChildren(node, name, namespace);
    return matches.length === 1 ? matches[0] : null;
}

function childText(node, name, namespace) {
    const child = onlyChild(node, name, namespace);
    return child && !child.childElementCount ? child.textContent.trim() || null : null;
}

// null means absent. An empty string is present but unusable, and must be
// shown as such even when the XML validator cannot complete its checks.
function ciiAmount(parent, name, currency) {
    const nodes = directChildren(parent, name);
    if (!nodes.length) return null;
    // Only TaxTotalAmount may also carry a separate accounting currency (BT-111).
    const candidates = name === "TaxTotalAmount" && nodes.length > 1
        ? nodes.filter(node => node.getAttribute("currencyID")?.trim() === currency)
        : nodes;
    const [node] = candidates;
    if (candidates.length !== 1 || node.childElementCount) return "";
    if (node.hasAttribute("currencyID") && node.getAttribute("currencyID").trim() !== currency) return "";
    return node.textContent.trim();
}

function paymentDate(parent, name) {
    if (!directChildren(parent, name).length) return null;
    const date = onlyChild(onlyChild(parent, name), "DateTimeString", udtNamespace);
    const value = date?.textContent.trim();
    if (date?.getAttribute("format") !== "102" || date.childElementCount || !/^\d{8}$/.test(value)) return "";
    return displayDate(value.slice(0, 4) + "-" + value.slice(4, 6) + "-" + value.slice(6));
}

function displayDate(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
    const [year, month, day] = iso.split("-");
    const parsed = new Date(iso + "T00:00:00Z");
    // A pattern check alone misses impossible dates such as 30 February.
    if (year === "0000" || isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(iso)) return "";
    return `${day}.${month}.${year}`;
}

function paymentAdjustment(term, kind, currency) {
    const node = onlyChild(term, `ApplicableTradePayment${kind}Terms`);
    if (!node) return null;
    return {
        percent: childText(node, "CalculationPercent"),
        amount: ciiAmount(node, `Actual${kind}Amount`, currency),
        basis: ciiAmount(node, "BasisAmount", currency),
        date: paymentDate(node, "BasisDateTime"),
        period: childText(node, "BasisPeriodMeasure"),
        unit: onlyChild(node, "BasisPeriodMeasure")?.getAttribute("unitCode"),
    };
}

const ublNamespace = "urn:oasis:names:specification:ubl:schema:xsd:";
const cacNamespace = ublNamespace + "CommonAggregateComponents-2";
const cbcNamespace = ublNamespace + "CommonBasicComponents-2";
const aggregate = (node, name) => onlyChild(node, name, cacNamespace);
const basicText = (node, name) => childText(node, name, cbcNamespace);

function ublParty(root, role) {
    const party = aggregate(aggregate(root, role), "Party");
    const address = aggregate(party, "PostalAddress");
    const locality = [basicText(address, "PostalZone"), basicText(address, "CityName")].filter(Boolean).join(" ");
    const addressLines = [
        basicText(address, "StreetName"), basicText(address, "AdditionalStreetName"),
        basicText(aggregate(address, "AddressLine"), "Line"), locality, basicText(address, "CountrySubentity"),
        basicText(aggregate(address, "Country"), "IdentificationCode"),
    ];
    // UBL-SR-12/13 split BT-31 and BT-32 by the VAT scheme, not by order.
    const registrations = directChildren(party, "PartyTaxScheme", cacNamespace);
    const registration = vat => {
        const matches = registrations.filter(entry => {
            const scheme = basicText(aggregate(entry, "TaxScheme"), "ID");
            return scheme && (scheme.toUpperCase() === "VAT") === vat;
        });
        return matches.length === 1 && basicText(matches[0], "CompanyID") || "Unbekannt";
    };
    return {
        name: basicText(aggregate(party, "PartyLegalEntity"), "RegistrationName") || "Unbekannt",
        address: addressLines.filter(Boolean).join("\n") || "Unbekannt",
        contact: aggregate(party, "Contact"),
        endpoint: basicText(party, "EndpointID") || "Unbekannt",
        vatId: registration(true), taxReference: registration(false),
    };
}

function ublAmount(nodes, currency) {
    if (!nodes.length) return null;
    const [node] = nodes;
    if (nodes.length !== 1 || node.childElementCount || !currency || node.getAttribute("currencyID")?.trim() !== currency) return "";
    return node.textContent.trim();
}

function ublPayments(root, credit) {
    const means = directChildren(root, "PaymentMeans", cacNamespace);
    const codes = new Set(means.map(m => basicText(m, "PaymentMeansCode")));
    const accounts = means.map(m => aggregate(m, "PayeeFinancialAccount")).filter(Boolean);
    // Keep parallel account and bank identifiers aligned even if an optional BIC is missing.
    const identifiers = values => values.some(Boolean) ? values.map(v => v || "–").join(" · ") : "Unbekannt";
    const dates = credit ? means.flatMap(m => directChildren(m, "PaymentDueDate", cbcNamespace))
        : directChildren(root, "DueDate", cbcNamespace);
    const terms = directChildren(root, "PaymentTerms", cacNamespace).map(term => ({
        dueDate: null, description: basicText(term, "Note"), amount: null, discount: null, penalty: null,
    }));
    if (dates.length) {
        const dueDate = dates.length === 1 && !dates[0].childElementCount ? displayDate(dates[0].textContent.trim()) : "";
        if (terms.length === 1) terms[0].dueDate = dueDate;
        else terms.unshift({ dueDate, description: null, amount: null, discount: null, penalty: null });
    }
    return {
        paymentMeans: codes.size === 1 ? basicText(means[0], "PaymentMeansCode") || "" : "",
        iban: identifiers(accounts.map(a => basicText(a, "ID"))),
        bic: identifiers(accounts.map(a => basicText(aggregate(a, "FinancialInstitutionBranch"), "ID"))),
        paymentTerms: terms,
    };
}

function parseUbl(root) {
    const seller = ublParty(root, "AccountingSupplierParty");
    const buyer = ublParty(root, "AccountingCustomerParty");
    const currency = basicText(root, "DocumentCurrencyCode");
    const totals = directChildren(root, "LegalMonetaryTotal", cacNamespace);
    const amount = name => totals.length > 1 ? "" : ublAmount(directChildren(totals[0], name, cbcNamespace), currency);
    const taxes = directChildren(root, "TaxTotal", cacNamespace).flatMap(t => directChildren(t, "TaxAmount", cbcNamespace));
    // BT-111 in the accounting currency is never a substitute for BT-110.
    const inCurrency = taxes.filter(t => t.getAttribute("currencyID")?.trim() === currency);
    const credit = root.localName === "CreditNote";
    return {
        invoiceNumber: basicText(root, "ID") || "Unbekannt",
        ...invoiceType(basicText(root, root.localName + "TypeCode")),
        issueDate: displayDate(basicText(root, "IssueDate")) || "Unbekannt",
        currency,
        netAmount: amount("TaxExclusiveAmount"),
        taxAmount: taxes.length && !inCurrency.length ? "" : ublAmount(inCurrency, currency),
        grandTotalAmount: amount("TaxInclusiveAmount"),
        totalPrepaidAmount: amount("PrepaidAmount"),
        roundingAmount: amount("PayableRoundingAmount"),
        duePayableAmount: amount("PayableAmount"),
        ...ublPayments(root, credit),
        sellerName: seller.name, buyerName: buyer.name,
        sellerAddress: seller.address, buyerAddress: buyer.address,
        sellerContactPerson: basicText(seller.contact, "Name") || "Unbekannt",
        sellerPhone: basicText(seller.contact, "Telephone") || "Unbekannt",
        sellerEmail: basicText(seller.contact, "ElectronicMail") || "Unbekannt",
        sellerCommunicationId: seller.endpoint,
        sellerVatId: seller.vatId, sellerTaxReference: seller.taxReference, buyerVatId: buyer.vatId,
        buyerReference: basicText(root, "BuyerReference") || "Unbekannt",
        lineItemCount: String(directChildren(root, root.localName + "Line", cacNamespace).length),
    };
}

window.InvoiceXMLParser = class InvoiceXMLParser {
    constructor(xmlString) {
        this.xmlDoc = window.InvoiceValidation.parse(xmlString);

        const errorNode = this.xmlDoc.querySelector("parsererror");
        if (errorNode) {
            throw new Error("Fehler beim Lesen des XML Inhalts.");
        }
    }

    _findFirstByLocalName(root, localName) {
        if (!root) return null;

        if (root.localName === localName || root.tagName === localName) {
            return root;
        }

        const elements = root.getElementsByTagName("*");
        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            if (el.localName === localName || el.tagName === localName) {
                return el;
            }
        }
        return null;
    }

    _findAllByLocalName(root, localName) {
        if (!root) return [];

        const matches = [];
        if (root.localName === localName || root.tagName === localName) {
            matches.push(root);
        }

        const elements = root.getElementsByTagName("*");
        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            if (el.localName === localName || el.tagName === localName) {
                matches.push(el);
            }
        }
        return matches;
    }

    _findChildByLocalName(root, localName) {
        if (!root) return null;

        for (let i = 0; i < root.children.length; i++) {
            const el = root.children[i];
            if (el.localName === localName || el.tagName === localName) {
                return el;
            }
        }
        return null;
    }

    _getPathText(root, path) {
        let current = root;
        for (const segment of path) {
            current = this._findChildByLocalName(current, segment);
            if (!current) return null;
        }
        return current.textContent?.trim() || null;
    }

    _getPathAttribute(root, path, attributeName) {
        let current = root;
        for (const segment of path) {
            current = this._findChildByLocalName(current, segment);
            if (!current) return null;
        }
        return current.getAttribute(attributeName);
    }

    _getFirstTextByPaths(root, paths) {
        for (const path of paths) {
            const text = this._getPathText(root, path);
            if (text) return text;
        }
        return null;
    }

    _getFirstTextByScopes(roots, paths) {
        for (const root of roots) {
            const text = this._getFirstTextByPaths(root, paths);
            if (text) return text;
        }
        return null;
    }

    _normalizeDate(value) {
        if (!value) return null;
        if (/^\d{8}$/.test(value)) {
            return `${value.substr(6, 2)}.${value.substr(4, 2)}.${value.substr(0, 4)}`;
        }
        return value;
    }

    _formatAddress(addressRoot) {
        if (!addressRoot) return null;

        const street = this._getFirstTextByPaths(addressRoot, [
            ["LineOne"],
            ["StreetName"],
            ["StreetNameLine1"],
            ["Street"]
        ]);
        const street2 = this._getFirstTextByPaths(addressRoot, [
            ["LineTwo"],
            ["AdditionalStreetName"],
            ["StreetNameLine2"]
        ]);
        const postalCode = this._getFirstTextByPaths(addressRoot, [
            ["PostcodeCode"],
            ["PostalZone"],
            ["ZipCode"]
        ]);
        const city = this._getFirstTextByPaths(addressRoot, [
            ["CityName"],
            ["City"]
        ]);
        const country = this._getFirstTextByPaths(addressRoot, [
            ["CountryID"],
            ["IdentificationCode"]
        ]);

        const lines = [street, street2, [postalCode, city].filter(Boolean).join(" ").trim(), country]
            .filter(Boolean)
            .map((line) => line.trim())
            .filter(Boolean);

        return lines.length ? lines.join("\n") : null;
    }

    _readSettlement(settlement) {
        const currency = childText(settlement, "InvoiceCurrencyCode");
        const totals = onlyChild(settlement, "SpecifiedTradeSettlementHeaderMonetarySummation");
        // A dated term can follow an undated discount. Keep the date, amount and
        // text of each term together, including repeated dates for different terms.
        const paymentTerms = directChildren(settlement, "SpecifiedTradePaymentTerms").map(term => ({
            dueDate: paymentDate(term, "DueDateDateTime"),
            description: childText(term, "Description"),
            amount: ciiAmount(term, "PartialPaymentAmount", currency),
            discount: paymentAdjustment(term, "Discount", currency),
            penalty: paymentAdjustment(term, "Penalty", currency),
        }));

        // Keep the XML decimal strings. The gross amount is never a substitute
        // for the balance, even if an incomplete invoice has no BT-115.
        return {
            currency,
            netAmount: ciiAmount(totals, "TaxBasisTotalAmount", currency),
            taxAmount: ciiAmount(totals, "TaxTotalAmount", currency),
            grandTotalAmount: ciiAmount(totals, "GrandTotalAmount", currency), // BT-112
            totalPrepaidAmount: ciiAmount(totals, "TotalPrepaidAmount", currency), // BT-113
            roundingAmount: ciiAmount(totals, "RoundingAmount", currency), // BT-114
            duePayableAmount: ciiAmount(totals, "DuePayableAmount", currency), // BT-115
            paymentTerms,
        };
    }

    parse() {
        const invoiceRoot = this.xmlDoc.documentElement;
        if (invoiceRoot.localName === "Invoice" || invoiceRoot.localName === "CreditNote") {
            if (invoiceRoot.namespaceURI !== ublNamespace + invoiceRoot.localName + "-2") {
                throw new Error("Unbekannter UBL-Namensraum.");
            }
            return parseUbl(invoiceRoot);
        }
        const invoiceNode = onlyChild(invoiceRoot, "ExchangedDocument", invoiceRoot.namespaceURI);
        const transaction = onlyChild(invoiceRoot, "SupplyChainTradeTransaction", invoiceRoot.namespaceURI);
        const settlementNode = onlyChild(transaction, "ApplicableHeaderTradeSettlement");
        const data = {
            invoiceNumber: "Unbekannt",
            ...invoiceType(childText(invoiceNode, "TypeCode")),
            issueDate: "Unbekannt",
            ...this._readSettlement(settlementNode),
            sellerName: "Unbekannt",
            buyerName: "Unbekannt",
            sellerContactPerson: "Unbekannt",
            sellerPhone: "Unbekannt",
            sellerEmail: "Unbekannt",
            sellerCommunicationId: "Unbekannt",
            sellerAddress: "Unbekannt",
            buyerAddress: "Unbekannt",
            sellerVatId: "Unbekannt",
            sellerTaxReference: "Unbekannt",
            buyerVatId: "Unbekannt",
            buyerReference: "Unbekannt",
            paymentMeans: "",
            iban: "Unbekannt",
            bic: "Unbekannt",
            lineItemCount: "0"
        };

        if (invoiceNode) {
            const invoiceNumber =
                this._getPathText(invoiceNode, ["ID"]) ||
                this._getPathText(invoiceNode, ["ExchangedDocumentNumber"]);
            if (invoiceNumber) data.invoiceNumber = invoiceNumber;

            const issueDate =
                this._getPathText(invoiceNode, ["IssueDate"]) ||
                this._getPathText(invoiceNode, ["IssueDateTime", "DateTimeString"]) ||
                this._getPathText(invoiceNode, ["OccurrenceDateTime", "DateTimeString"]) ||
                this._getPathText(invoiceNode, ["DocumentDateTime", "DateTimeString"]);
            if (issueDate) {
                data.issueDate = this._normalizeDate(issueDate);
            }
        }

        const agreementNode = this._findFirstByLocalName(this.xmlDoc, "ApplicableHeaderTradeAgreement") ||
                              this._findFirstByLocalName(this.xmlDoc, "SupplyChainTradeTransaction") ||
                              this.xmlDoc.documentElement;
        if (agreementNode) {
            data.buyerReference = this._getFirstTextByScopes([agreementNode, this.xmlDoc.documentElement], [
                ["BuyerReference"],
                ["BuyerReferenceID"]
            ]) || data.buyerReference;

            const sellerPartyNode = this._findFirstByLocalName(agreementNode, "SellerTradeParty") ||
                                    this._findFirstByLocalName(agreementNode, "AccountingSupplierParty") ||
                                    this._findFirstByLocalName(agreementNode, "SellerParty");
            const sellerContentNode = this._findFirstByLocalName(sellerPartyNode, "Party") || sellerPartyNode;
            const sellerName =
                this._getFirstTextByPaths(sellerContentNode, [
                    ["Name"],
                    ["PartyName", "Name"],
                    ["RegistrationName"]
                ]);
            if (sellerName) {
                data.sellerName = sellerName;
            }

            const sellerContactNode = this._findFirstByLocalName(sellerContentNode, "DefinedTradeContact");
            if (sellerContactNode) {
                data.sellerContactPerson = this._getFirstTextByPaths(sellerContactNode, [
                    ["PersonName"]
                ]) || data.sellerContactPerson;
                data.sellerPhone = this._getFirstTextByPaths(sellerContactNode, [
                    ["TelephoneUniversalCommunication", "CompleteNumber"],
                    ["TelephoneNumber"]
                ]) || data.sellerPhone;
                data.sellerEmail = this._getFirstTextByPaths(sellerContactNode, [
                    ["EmailURIUniversalCommunication", "URIID"],
                    ["EmailURI"]
                ]) || data.sellerEmail;
            }

            data.sellerCommunicationId = this._getFirstTextByPaths(sellerContentNode, [
                ["URIUniversalCommunication", "URIID"],
                ["ElectronicMail", "URIID"]
            ]) || data.sellerCommunicationId;

            data.sellerAddress = this._formatAddress(
                this._findFirstByLocalName(sellerContentNode, "PostalTradeAddress") ||
                this._findFirstByLocalName(sellerContentNode, "PostalAddress")
            ) || data.sellerAddress;

            const sellerTaxRegistrationNodes = this._findAllByLocalName(sellerContentNode, "SpecifiedTaxRegistration");
            for (const taxRegistrationNode of sellerTaxRegistrationNodes) {
                const taxId = this._getPathText(taxRegistrationNode, ["ID"]);
                if (!taxId) continue;

                const schemeId = (this._getPathAttribute(taxRegistrationNode, ["ID"], "schemeID") || "").toUpperCase();
                if (schemeId === "VA") {
                    data.sellerVatId = taxId;
                } else if (schemeId === "FC") {
                    data.sellerTaxReference = taxId;
                }
            }

            if (data.sellerVatId === "Unbekannt") {
                data.sellerVatId = this._getFirstTextByPaths(sellerContentNode, [
                    ["PartyTaxScheme", "CompanyID"],
                    ["VATIdentifier"]
                ]) || data.sellerVatId;
            }

            const buyerPartyNode = this._findFirstByLocalName(agreementNode, "BuyerTradeParty") ||
                                   this._findFirstByLocalName(agreementNode, "AccountingCustomerParty") ||
                                   this._findFirstByLocalName(agreementNode, "BuyerParty");
            const buyerContentNode = this._findFirstByLocalName(buyerPartyNode, "Party") || buyerPartyNode;
            const buyerName =
                this._getFirstTextByPaths(buyerContentNode, [
                    ["Name"],
                    ["PartyName", "Name"],
                    ["RegistrationName"]
                ]);
            if (buyerName) {
                data.buyerName = buyerName;
            }
            data.buyerAddress = this._formatAddress(
                this._findFirstByLocalName(buyerContentNode, "PostalTradeAddress") ||
                this._findFirstByLocalName(buyerContentNode, "PostalAddress")
            ) || data.buyerAddress;

            const buyerTaxRegistrationNodes = this._findAllByLocalName(buyerContentNode, "SpecifiedTaxRegistration");
            for (const taxRegistrationNode of buyerTaxRegistrationNodes) {
                const taxId = this._getPathText(taxRegistrationNode, ["ID"]);
                if (!taxId) continue;

                const schemeId = (this._getPathAttribute(taxRegistrationNode, ["ID"], "schemeID") || "").toUpperCase();
                if (schemeId === "VA") {
                    data.buyerVatId = taxId;
                }
            }

            if (data.buyerVatId === "Unbekannt") {
                data.buyerVatId = this._getFirstTextByPaths(buyerContentNode, [
                    ["PartyTaxScheme", "CompanyID"],
                    ["VATIdentifier"]
                ]) || data.buyerVatId;
            }
        }

        if (settlementNode) {
            data.paymentMeans = this._getFirstTextByScopes([settlementNode, invoiceRoot], [
                ["SpecifiedTradeSettlementPaymentMeans", "TypeCode"],
                ["PaymentMeans", "PaymentMeansCode"]
            ]) || data.paymentMeans;

            data.iban = this._getFirstTextByScopes([settlementNode, invoiceRoot], [
                ["SpecifiedTradeSettlementPaymentMeans", "PayeePartyCreditorFinancialAccount", "IBANID"],
                ["SpecifiedTradeSettlementPaymentMeans", "PayeeFinancialAccount", "ID"],
                ["PaymentMeans", "PayeeFinancialAccount", "ID"]
            ]) || data.iban;

            data.bic = this._getFirstTextByScopes([settlementNode, invoiceRoot], [
                ["SpecifiedTradeSettlementPaymentMeans", "PayeeSpecifiedCreditorFinancialInstitution", "BICID"],
                ["SpecifiedTradeSettlementPaymentMeans", "PayeeFinancialAccount", "FinancialInstitutionBranch", "ID"],
                ["PaymentMeans", "PayeeFinancialAccount", "FinancialInstitutionBranch", "ID"]
            ]) || data.bic;
        }

        const lineItemTags = [
            "SpecifiedTradeLineItem",
            "IncludedSupplyChainTradeLineItem",
            "InvoiceLine"
        ];
        const lineItems = lineItemTags.reduce((count, tagName) => count + this._findAllByLocalName(this.xmlDoc, tagName).length, 0);
        data.lineItemCount = String(lineItems);

        return data;
    }
};
