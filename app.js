const PDFAttachmentExtractor = window.PDFAttachmentExtractor;
const InvoiceXMLParser = window.InvoiceXMLParser;

function normalizeText(value) {
    return String(value ?? "").trim();
}

const displayAmountFormat = new Intl.NumberFormat('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
});

function formatDisplayAmount(value, currency) {
    const text = normalizeText(value);
    const amount = text && Number.isFinite(Number(text))
        ? displayAmountFormat.format(Number(text)) : text;
    return `${amount} ${currency}`;
}

document.addEventListener("DOMContentLoaded", () => {

    class UIManager {
        constructor() {
            this.dropZone = document.getElementById("drop-zone");
            this.fileInput = document.getElementById("file-input");
            this.loader = document.getElementById("loader");
            this.invoiceView = document.getElementById("invoice-view");
            this.errorBox = document.getElementById("error-box");
            this.errorText = document.getElementById("error-text");
            this.statusBadge = document.getElementById("status-badge");
            this.selectionId = 0;
            this.resetSelection();
            this.bindEvents();
            this.detectValidator();
        }

        bindEvents() {
            document.getElementById('new-file').addEventListener('click', () => this.fileInput.click());
            document.getElementById('b2g-context').addEventListener('change', () => {
                if (this.currentFile) this.handleFiles([this.currentFile]);
            });
            document.getElementById('download-report').addEventListener('click', () => {
                if (this.validationResult) this.download(new Blob([JSON.stringify(this.validationResult, null, 2)], { type: 'application/json' }), 'pruefbericht.json');
            });
            document.getElementById('download-xml').addEventListener('click', () => {
                if (this.xmlData) this.download(new Blob([this.xmlData.bytes], { type: 'application/xml' }), this.xmlData.filename);
            });
            this.dropZone.addEventListener("click", () => this.fileInput.click());
            this.fileInput.addEventListener("change", (e) => this.handleFiles(e.target.files));
            this.fileInput.addEventListener("cancel", () => this.resetSelection());

            this.dropZone.addEventListener("dragover", (e) => {
                e.preventDefault();
                this.dropZone.classList.add("drag-active");
            });

            ["dragleave", "dragend", "drop"].forEach((event) => {
                this.dropZone.addEventListener(event, () => this.dropZone.classList.remove("drag-active"));
            });

            this.dropZone.addEventListener("drop", (e) => {
                e.preventDefault();
                if (e.dataTransfer.files.length) {
                    this.handleFiles(e.dataTransfer.files);
                }
            });
        }

        resetSelection() {
            // Invalidate pending reads, hashes and validation results before clearing their UI.
            this.selectionId++;
            this.validationAbort?.abort();
            this.validationAbort = null;
            this.currentFile = null;
            this.fileInput.value = '';
            this.validationResult = null;
            this.xmlData = null;
            this.invoiceView.hidden = true;
            this.loader.hidden = true;
            this.errorBox.hidden = true;
            this.dropZone.hidden = false;
            this.dropZone.classList.remove('drag-active');
            this.errorText.textContent = '';
            this.statusBadge.hidden = true;
            this.statusBadge.textContent = '';
            delete this.statusBadge.dataset.status;
            document.getElementById('validation-details').open = false;
            const summary = document.getElementById('validation-summary');
            summary.textContent = '';
            delete summary.dataset.status;
            for (const field of this.invoiceView.querySelectorAll('[id^="val-"], #validation-counts, #validation-checks, #validation-issues, #validation-hash')) {
                field.replaceChildren();
            }
            document.getElementById('download-report').disabled = true;
            document.getElementById('download-xml').disabled = true;
        }

        showLoading() {
            this.dropZone.hidden = true;
            this.loader.hidden = false;
            this.updateStatus("Analysiere...", "unknown");
        }

        showError(msg) {
            this.resetSelection();
            this.errorBox.hidden = false;
            this.errorText.textContent = msg;
            this.updateStatus("Fehler", "fail");
        }

        updateStatus(text, status) {
            this.statusBadge.hidden = false;
            this.statusBadge.dataset.status = status;
            this.statusBadge.textContent = text;
        }

        renderInvoice(data, filename) {
            this.loader.hidden = true;
            this.invoiceView.hidden = false;

            const paymentMeansLabels = {
                "10": "Bargeld",
                "20": "Scheck",
                "30": "Überweisung",
                "48": "Kartenzahlung",
                "49": "Lastschrift",
                "58": "SEPA-Überweisung",
                "59": "SEPA-Lastschrift"
            };

            const formatPaymentMeans = (code) => {
                const normalized = String(code || "").trim();
                if (!normalized || normalized === "Unbekannt") {
                    return "Unbekannt";
                }
                const label = paymentMeansLabels[normalized];
                return label ? `${label} (${normalized})` : `Code ${normalized}`;
            };

            const setText = (id, value) => {
                document.getElementById(id).textContent = value && value.trim ? value.trim() : (value ?? "-");
            };

            const escapeHtml = (value) => String(value ?? "")
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&#39;");

            const cleanValue = (value) => {
                const normalized = value && value.trim ? value.trim() : String(value ?? "").trim();
                return normalized && normalized !== "Unbekannt" ? normalized : "";
            };

            const renderPartySummary = (id, partyName, fields) => {
                const element = document.getElementById(id);
                const normalizedFields = fields
                    .map((field) => ({
                        label: field.label,
                        value: cleanValue(field.value),
                        multiline: Boolean(field.multiline)
                    }))
                    .filter((field) => field.value);

                const addressField = normalizedFields.find((field) => field.multiline);
                const inlineFields = normalizedFields.filter((field) => !field.multiline);

                element.innerHTML = `
                    <p class="party-name">${escapeHtml(partyName || "-")}</p>
                    <div class="party-fields">
                        ${inlineFields.map(({ label, value }) => `
                            <p><span class="field-label">${escapeHtml(label)}:</span> <span class="field-value">${escapeHtml(value)}</span></p>
                        `).join("")}
                        ${addressField ? `
                            <div>
                                <p class="field-label">${escapeHtml(addressField.label)}</p>
                                <p class="field-value multiline">${escapeHtml(addressField.value)}</p>
                            </div>
                        ` : ""}
                    </div>
                `;
            };

            const renderDetailFields = (id, fields) => {
                const element = document.getElementById(id);
                const normalizedFields = fields
                    .map((field) => ({
                        label: field.label,
                        value: field.showUnknown
                            ? (String(field.value ?? "").trim() || "Unbekannt")
                            : cleanValue(field.value),
                        multiline: Boolean(field.multiline)
                    }))
                    .filter((field) => field.value || field.showUnknown);

                element.innerHTML = normalizedFields.length
                    ? normalizedFields.map(({ label, value, multiline }) => `
                        <div>
                            <p class="field-label">${escapeHtml(label)}</p>
                            <p class="field-value${multiline ? " multiline" : ""}">${escapeHtml(value)}</p>
                        </div>
                    `).join("")
                    : `<p class="muted">Keine weiteren Angaben vorhanden.</p>`;
            };

            setText("val-inv-number", data.invoiceNumber);
            setText("val-date", data.issueDate);
            setText("val-total", formatDisplayAmount(data.totalAmount, data.currency));
            setText("val-invoice-type", data.invoiceTypeDisplay);
            renderPartySummary("val-seller", data.sellerName, [
                { label: "Ansprechpartner", value: data.sellerContactPerson },
                { label: "Telefon", value: data.sellerPhone },
                { label: "E-Mail", value: data.sellerEmail },
                { label: "USt-Id", value: data.sellerVatId },
                { label: "Adresse", value: data.sellerAddress, multiline: true }
            ]);
            renderPartySummary("val-buyer", data.buyerName, [
                { label: "USt-Id", value: data.buyerVatId },
                { label: "Adresse", value: data.buyerAddress, multiline: true }
            ]);
            renderDetailFields("val-seller-details", [
                { label: "USt-IdNr.", value: cleanValue(data.sellerVatId) || "Nicht im XML angegeben" },
                { label: "Steuernummer", value: data.sellerTaxReference },
                { label: "Kommunikations-ID", value: data.sellerCommunicationId }
            ]);
            renderDetailFields("val-buyer-details", [
                { label: "USt-IdNr.", value: cleanValue(data.buyerVatId) || "Nicht im XML angegeben" }
            ]);
            setText("val-buyer-reference", data.buyerReference);
            setText("val-payment-means", formatPaymentMeans(data.paymentMeans));
            setText("val-due-date", data.dueDate);
            setText("val-iban", data.iban);
            setText("val-bic", data.bic);
            setText("val-net-amount", formatDisplayAmount(data.netAmount, data.currency));
            setText("val-tax-amount", formatDisplayAmount(data.taxAmount, data.currency));
            setText("val-line-count", data.lineItemCount);
            setText("val-filename", filename);
        }

        download(blob, name) {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = name.split(/[\\/]/).pop();
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        async detectValidator() {
            if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return false;
            const selection = this.selectionId;
            try {
                const response = await fetch('/api/health', { signal: AbortSignal.timeout(3000) });
                const health = await response.json();
                if (selection !== this.selectionId) return false;
                document.getElementById('validator-status').textContent = health.available
                    ? `XML-Prüfung im Browser. Zusätzlich ${health.engine} als Entwicklungsreferenz aktiv: Originaldateien werden zur Vergleichsprüfung an diesen lokalen Server gesendet.`
                    : 'XSD und Schematron für BASIC, EN16931, EXTENDED und XRechnung 3.0 (CII) direkt im Browser. PDF-Einbettung, Metadaten sowie ausgewählte PDF/A-Datei- und Objektregeln werden lokal geprüft. Die PDF/A-3-Vollprüfung bleibt offen.';
                return Boolean(health.available);
            } catch {
                if (selection !== this.selectionId) return false;
                document.getElementById('validator-status').textContent = 'XML-Prüfung im Browser. Keine zusätzliche Mustang-Entwicklungsreferenz erreichbar.';
                return false;
            }
        }

        renderValidation(result, pending = false) {
            const summary = window.InvoiceValidation.summary(result);
            const element = document.getElementById('validation-summary');
            element.textContent = pending ? 'XML-Prüfung läuft: XSD und Schematron …' : summary.label;
            element.dataset.status = pending ? 'unknown' : summary.status;
            this.updateStatus(pending ? 'Prüfung läuft' : summary.label, element.dataset.status);
            document.getElementById('download-report').disabled = pending;
            document.getElementById('download-xml').disabled = !this.xmlData;
            const warnings = result.issues.filter(i => i.severity === 'warning').length;
            document.getElementById('validation-counts').textContent = !pending && warnings
                ? `${warnings} ${warnings === 1 ? 'Warnung' : 'Warnungen'}` : '';
            const checks = document.getElementById('validation-checks');
            checks.replaceChildren();
            const labels = { pass: 'Bestanden', fail: 'Fehler', unknown: 'Offen', info: 'Hinweis' };
            for (const check of result.checks) {
                const row = document.createElement('div');
                row.className = 'validation-check'; row.dataset.status = check.status;
                const title = document.createElement('strong');
                title.textContent = `${labels[check.status]} · ${check.title}`;
                const detail = document.createElement('p'); detail.textContent = check.detail;
                row.append(title, detail); checks.append(row);
            }
            const issues = document.getElementById('validation-issues');
            issues.replaceChildren();
            for (const issue of result.issues) {
                const line = document.createElement('p'); line.className = 'validation-issue';
                line.textContent = `${issue.severity.toUpperCase()} ${issue.rule} ${issue.location || ''}\n${issue.message}`;
                issues.append(line);
            }
            if (!result.issues.length) issues.textContent = 'Keine Detailmeldungen vorhanden. Offene Prüfungen oben beachten.';
            document.getElementById('validation-hash').textContent = result.sourceSha256
                ? `Original SHA-256: ${result.sourceSha256}${result.checkedAt ? ` · Geprüft: ${result.checkedAt}` : ''}` : '';
        }

        async handleFiles(files) {
            // The input's FileList may become empty when resetSelection clears the input.
            const file = files[0];
            this.resetSelection();
            if (!file) return;
            const selection = this.selectionId;
            const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
            const isXml = file.name.toLowerCase().endsWith('.xml') || ['application/xml', 'text/xml'].includes(file.type);
            if (!isPdf && !isXml) {
                this.showError("Bitte eine PDF- oder XML-Datei auswählen.");
                return;
            }
            if (!file.size || file.size > 20 * 1024 * 1024) {
                this.showError('Die Datei muss zwischen 1 Byte und 20 MB groß sein.'); return;
            }
            this.currentFile = file;
            this.showLoading();

            try {
                const V = window.InvoiceValidation;
                const originalBytes = new Uint8Array(await file.arrayBuffer());
                if (selection !== this.selectionId) return;
                const xmlData = isPdf ? await new PDFAttachmentExtractor().extractXML(originalBytes)
                    : { filename: file.name, bytes: originalBytes, content: V.decode(originalBytes) };
                if (selection !== this.selectionId) return;
                const context = { isPdf, b2g: document.getElementById('b2g-context').checked };
                // Reject malformed/unsafe inputs before the validator. A readable
                // invoice can still be displayed if its profile isn't supported.
                const preliminary = V.preflight(xmlData.content, context);
                const sourceSha256 = await V.hash(originalBytes);
                const xmlSha256 = isPdf ? await V.hash(xmlData.bytes) : sourceSha256;
                if (selection !== this.selectionId) return;
                this.updateStatus("XML-Prüfung läuft …", "unknown");
                let sourceText, xmlReport, engineError;
                try {
                    // Serialize use of the shared WASM instance. An older file must never
                    // paint its result over a newer selection.
                    const previous = this.xmlJob || Promise.resolve();
                    const job = previous.catch(() => {}).then(async () => {
                        if (selection !== this.selectionId) return;
                        this.xmlValidatorPromise ||= import('./dist/xml-validator.mjs').then(m => m.createValidator()).catch(error => {
                            this.xmlValidatorPromise = null; throw error;
                        });
                        const validator = await this.xmlValidatorPromise;
                        if (selection !== this.selectionId) return;
                        return validator.validateXml(xmlData.bytes, { onSourceText: text => { sourceText = text; } });
                    });
                    // Keep the queue barrier, never the previous invoice's report.
                    this.xmlJob = job.then(() => undefined, () => undefined);
                    xmlReport = await job;
                } catch (error) {
                    engineError = error;
                }
                if (selection !== this.selectionId) return;
                const result = sourceText ? V.preflight(sourceText, context) : preliminary;
                Object.assign(result, { sourceFilename: file.name, xmlFilename: xmlData.filename, sourceSha256, xmlSha256 });
                if (isPdf) V.applyPdfReport(result, xmlData.pdfReport);
                if (xmlReport) V.applyXmlReport(result, xmlReport);
                if (engineError) result.issues.push({ severity: 'warning', rule: 'JS-ENGINE', message: engineError.message });
                const invoiceData = new InvoiceXMLParser(sourceText ?? xmlData.content).parse();
                this.xmlData = { bytes: xmlData.bytes, filename: xmlData.filename };
                this.validationResult = result;
                this.renderInvoice(invoiceData, xmlData.filename);
                this.renderValidation(result);
                const localValidator = await this.detectValidator();
                if (selection !== this.selectionId) return;
                if (localValidator) {
                    this.renderValidation(result, true);
                    const controller = new AbortController();
                    this.validationAbort = controller;
                    const timer = setTimeout(() => controller.abort(), 95000);
                    try {
                        const response = await fetch('/api/validate', { method: 'POST',
                            headers: { 'Content-Type': isPdf ? 'application/pdf' : 'application/xml', 'X-Viewer-Request': 'validate' },
                            body: file, signal: controller.signal });
                        const report = await response.json();
                        if (!response.ok) throw new Error(report.error || 'Validator nicht verfügbar.');
                        if (report.sourceSha256 !== result.sourceSha256) throw new Error('Dateiprüfsumme stimmt nicht mit dem Bericht überein.');
                        if (selection !== this.selectionId) return;
                        V.applyReferenceComparison(result, report);
                    } catch (error) {
                        if (selection !== this.selectionId) return;
                        result.checks.push({ id: 'service', status: 'unknown', title: 'Vollprüfung nicht abgeschlossen', detail: error.message });
                    } finally {
                        clearTimeout(timer);
                        if (this.validationAbort === controller) this.validationAbort = null;
                    }
                    if (selection === this.selectionId) this.renderValidation(result);
                }
            } catch (err) {
                if (selection !== this.selectionId) return;
                this.showError(err.message);
            }
        }
    }

    new UIManager();
});
