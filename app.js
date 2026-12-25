const PDFAttachmentExtractor = window.PDFAttachmentExtractor;
const InvoiceXMLParser = window.InvoiceXMLParser;
const isPdfFile = file => file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

function formatDisplayAmount(value, currency) {
    if (value == null) return "Nicht angegeben";
    // Format decimal digits as written, without converting them to a binary
    // float, silently rounding excess precision or accepting a numeric prefix.
    const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(value);
    if (!match || !(match[2] || match[3])) return "Ungültiger Betrag";
    const [, sign, whole, fraction = ""] = match;
    const digits = whole.replace(/^0+(?=\d)/, "") || "0";
    const first = digits.length % 3 || 3;
    const grouped = digits.slice(0, first) + digits.slice(first).replace(/\d{3}/g, ".$&");
    return `${sign}${grouped},${fraction.padEnd(2, "0")} ${currency ?? "(Währung fehlt)"}`;
}

function formatAdjustment(label, adjustment, currency) {
    const { percent, basis, amount, date, period, unit } = adjustment;
    const details = [percent ? `${percent.replace(".", ",")} % ${label}` : label];
    if (amount != null) details.push(formatDisplayAmount(amount, currency));
    if (basis != null) details.push(`Basisbetrag ${formatDisplayAmount(basis, currency)}`);
    if (date != null) details.push(date ? `Bezugsdatum ${date}` : "Ungültiges Bezugsdatum");
    if (period) {
        const suffix = unit === "DAY" ? (period === "1" ? "Tag" : "Tage") : unit;
        details.push(`Frist ${period.replace(".", ",")} ${suffix ?? ""}`.trim());
    }
    return details.join(" · ");
}

function renderPaymentTerms(terms, currency) {
    const container = document.getElementById("val-payment-terms");
    container.replaceChildren();
    for (const term of terms) {
        const row = document.createElement("div");
        const line = (tag, text) => {
            const element = document.createElement(tag);
            element.textContent = text;
            row.append(element);
        };
        // A discount may expire before the due date in the same payment term.
        const heading = [];
        if (term.dueDate != null) heading.push(term.dueDate ? `Fällig am ${term.dueDate}` : "Ungültiges Fälligkeitsdatum");
        if (term.amount != null) heading.push(`Teilbetrag ${formatDisplayAmount(term.amount, currency)}`);
        if (heading.length) line("strong", heading.join(" · "));
        if (term.description) line("p", term.description);
        if (term.discount) line("p", formatAdjustment("Skonto", term.discount, currency));
        if (term.penalty) line("p", formatAdjustment("Verzugszuschlag", term.penalty, currency));
        if (row.childElementCount) container.append(row);
    }
    if (!container.childElementCount) container.textContent = "Nicht angegeben";
}

document.addEventListener("DOMContentLoaded", () => {

    class UIManager {
        constructor() {
            this.dropZone = document.getElementById("drop-zone");
            this.fileInput = document.getElementById("file-input");
            this.loader = document.getElementById("loader");
            this.invoiceView = document.getElementById("invoice-view");
            this.pdfLink = document.getElementById("open-pdf");
            this.errorBox = document.getElementById("error-box");
            this.errorText = document.getElementById("error-text");
            this.statusBadge = document.getElementById("status-badge");
            this.historicalReleases = [];
            this.selectionId = 0;
            this.resetSelection();
            this.bindEvents();
            this.detectValidator();
            this.setupHistoricalRules();
        }

        bindEvents() {
            document.getElementById('new-file').addEventListener('click', () => this.fileInput.click());
            for (const id of ['b2g-context', 'german-application', 'hybrid-compatibility', 'historical-xml']) document.getElementById(id).addEventListener('change', () => {
                if (id === 'historical-xml') this.historyOptOut = !document.getElementById(id).checked;
                if (!this.currentFile || (id === 'hybrid-compatibility' && !isPdfFile(this.currentFile))) return;
                this.handleFiles([this.currentFile]);
            });
            document.getElementById('download-report').addEventListener('click', () => {
                if (!this.validationResult) return;
                const report = { ...this.validationResult, summary: window.InvoiceValidation.summary(this.validationResult) };
                this.download(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), 'pruefbericht.json');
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
            this.attachmentView?.clear();
            document.getElementById('attachments').hidden = true;
            document.getElementById('attachment-issues').textContent = '';
            this.currentFile = null;
            this.fileInput.value = '';
            this.validationResult = null;
            this.xmlData = null;
            this.invoiceView.hidden = true;
            if (this.pdfLink.hasAttribute("href")) URL.revokeObjectURL(this.pdfLink.href);
            this.pdfLink.removeAttribute("href");
            this.pdfLink.hidden = true;
            this.loader.hidden = true;
            this.errorBox.hidden = true;
            this.dropZone.hidden = false;
            this.dropZone.classList.remove('drag-active');
            this.errorText.textContent = '';
            this.statusBadge.hidden = true;
            this.statusBadge.textContent = '';
            delete this.statusBadge.dataset.status;
            document.getElementById('validation-details').open = false;
            for (const id of ['plausibility', 'german-vat']) {
                document.getElementById(id).open = false;
                const heading = document.getElementById(id + '-summary');
                heading.textContent = '';
                delete heading.dataset.status;
                document.getElementById(id + '-scope').textContent = '';
                document.getElementById(id + '-checks').replaceChildren();
            }
            const summary = document.getElementById('validation-summary');
            summary.textContent = '';
            delete summary.dataset.status;
            const review = document.getElementById('visual-review');
            review.hidden = true;
            delete review.dataset.status;
            for (const field of this.invoiceView.querySelectorAll('[id^="val-"], .validation-verdicts, #validation-layers, #validation-counts, #validation-checks, #validation-issues, #validation-hash')) {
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
            setText("val-payable", formatDisplayAmount(data.duePayableAmount, data.currency));
            setText("val-gross", formatDisplayAmount(data.grandTotalAmount, data.currency));
            setText("val-prepaid", formatDisplayAmount(data.totalPrepaidAmount, data.currency));
            setText("val-rounding", formatDisplayAmount(data.roundingAmount, data.currency));
            renderPaymentTerms(data.paymentTerms, data.currency);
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

        async setupHistoricalRules() {
            const checkbox = document.getElementById('historical-xml');
            const select = document.getElementById('historical-release');
            const input = document.getElementById('historical-files');
            const clear = document.getElementById('historical-clear');
            const origin = document.getElementById('historical-origin');
            const error = document.getElementById('historical-error');
            let hosted = [], catalogError = '';
            const setSource = (releases, files) => {
                const wasEnabled = checkbox.checked;
                const previous = select.value || (select.options.length ? '' : 'auto');
                if (files !== this.historicalFiles) {
                    // Retire only the historical cache, after any active WASM job.
                    // Current rules stay usable even if connectivity has since changed.
                    this.xmlJob = (this.xmlJob || Promise.resolve()).then(() => {
                        this.xmlValidator?.setHistoricalFiles(files);
                    });
                    this.historicalFiles = files;
                }
                this.historicalReleases = releases;
                select.replaceChildren(...releases.map(release => new Option('ZUGFeRD ' + release, release)));
                if (releases.length > 1) select.prepend(new Option('Alle verfügbaren Ausgaben (' + releases.length + ')', ''));
                select.prepend(new Option('Automatisch bei zwei XML-Ablehnungen', 'auto'));
                select.value = Array.from(select.options).some(option => option.value === previous) ? previous : 'auto';
                checkbox.disabled = checkbox.parentElement.hidden = select.parentElement.hidden = !releases.length;
                checkbox.checked = !checkbox.disabled && !this.historyOptOut;
                clear.hidden = !files;
                origin.textContent = files ? 'Lokal ausgewählt · ZUGFeRD' : releases.length
                    ? 'Mit dem Viewer bereitgestellt · ZUGFeRD' : 'Keine historischen Regeln bereitgestellt.';
                document.getElementById('historical-releases').textContent = new Intl.ListFormat('de').format(releases);
                error.textContent = files ? '' : catalogError;
                if ((wasEnabled || checkbox.checked) && this.currentFile) this.handleFiles([this.currentFile]);
            };

            let rules;
            try {
                rules = await import('./src/xml-validator/historical-browser.mjs');
            } catch {
                origin.textContent = 'Historische XML-Prüfung konnte nicht geladen werden.';
                return;
            }
            select.addEventListener('change', () => {
                if (checkbox.checked && this.currentFile) this.handleFiles([this.currentFile]);
            });
            input.addEventListener('change', () => {
                if (!input.files.length) return;
                try {
                    const { releases, files } = rules.selectHistoricalFiles(input.files);
                    setSource(releases, files);
                } catch (reason) {
                    error.textContent = reason.message + ' Die bisherige Auswahl bleibt unverändert.';
                } finally {
                    input.value = '';
                }
            });
            clear.addEventListener('click', () => setSource(hosted));
            input.disabled = false;
            try {
                hosted = await rules.discoverHistoricalReleases(new URL('./rules/', document.baseURI));
            } catch (reason) {
                catalogError = reason.message;
            }
            // The local picker works even while a slow manifest is pending.
            if (!this.historicalFiles) setSource(hosted);
        }

        async detectValidator() {
            if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return false;
            const selection = this.selectionId;
            try {
                const response = await fetch('/api/health', { signal: AbortSignal.timeout(3000) });
                if (!response.ok) throw new Error('Lokaler Prüfstatus nicht verfügbar.');
                const health = await response.json();
                if (selection !== this.selectionId) return false;
                document.getElementById('validator-status').textContent = health.available
                    ? `XML-Prüfung im Browser. Zusätzlich ${health.engine} als Entwicklungsreferenz aktiv: Originaldateien werden zur Vergleichsprüfung an diesen lokalen Server gesendet.`
                    : 'Der Browser prüft das XML je nach Profil nach EN 16931, ZUGFeRD 2.5.2 und 2.6.0 oder XRechnung. Die lokale PDF/A-Prüfung deckt ausgewählte Regeln ab.';
                return Boolean(health.available);
            } catch {
                if (selection !== this.selectionId) return false;
                document.getElementById('validator-status').textContent = 'XML-Prüfung im Browser. Keine zusätzliche Mustang-Entwicklungsreferenz erreichbar.';
                return false;
            }
        }

        renderPlausibility(report) {
            const summary = document.getElementById('plausibility-summary');
            const container = document.getElementById('plausibility-checks');
            const { status, checked, open, findings, truncated } = report;
            const labels = {
                consistent: 'Keine Abweichung festgestellt', review: 'Bitte prüfen',
                partial: 'Prüfung unvollständig', 'not-assessed': 'Bewertung offen',
            };
            const parts = [labels[status]];
            if (findings.length) {
                parts.push((truncated ? 'mindestens ' : '') + findings.length + (findings.length === 1 ? ' Hinweis' : ' Hinweise'));
            }
            if (checked) parts.push(checked + ' geprüft');
            if (open) parts.push(open + ' offen');
            summary.dataset.status = status;
            summary.textContent = parts.join(' · ');
            document.getElementById('plausibility-scope').textContent = report.scopeDetail;

            const limit = 20;
            container.replaceChildren();
            for (const finding of findings.slice(0, limit)) {
                const row = document.createElement('div');
                row.className = 'advisory-check';
                row.dataset.checkId = finding.id;
                const title = document.createElement('strong');
                title.textContent = finding.title;
                const location = document.createElement('small');
                location.textContent = finding.location;
                const detail = document.createElement('p');
                detail.textContent = finding.detail;
                row.append(title, location, detail);
                const values = document.createElement('dl');
                const fields = { actual: 'Im XML', expected: 'Erwartet', difference: 'Differenz' };
                for (const [field, label] of Object.entries(fields)) {
                    const value = finding[field];
                    if (value == null) continue;
                    const pair = document.createElement('div');
                    const term = document.createElement('dt');
                    term.textContent = label;
                    const amount = document.createElement('dd');
                    const plus = field === 'difference' && !/^[+-]/.test(value) && /[1-9]/.test(value);
                    amount.textContent = formatDisplayAmount(plus ? '+' + value : value, finding.unit || report.currency);
                    pair.append(term, amount);
                    values.append(pair);
                }
                if (values.childElementCount) row.append(values);
                container.append(row);
            }
            if (truncated || findings.length > limit) {
                const note = document.createElement('p');
                note.className = 'validation-caption';
                note.textContent = 'Die Anzeige ist gekürzt. Der JSON-Prüfbericht enthält alle erfassten Hinweise.'
                    + (truncated ? ' Auch die Zahl der erfassten Hinweise ist begrenzt.' : '');
                container.append(note);
            }
        }

        renderGermanVat(report) {
            const summary = document.getElementById('german-vat-summary');
            const container = document.getElementById('german-vat-checks');
            const labels = { missing: 'im XML nicht eindeutig belegt', review: 'manuell prüfen', present: 'im XML vorhanden' };
            const counts = [];
            container.replaceChildren();
            // Prioritise findings without reordering the exported report.
            for (const [status, label] of Object.entries(labels)) {
                const group = report.checks.filter(check => check.status === status);
                if (!group.length) continue;
                counts.push(group.length + ' ' + label);
                for (const check of group) {
                    const row = document.createElement('div');
                    row.className = 'advisory-check';
                    row.dataset.checkId = check.id;
                    row.dataset.status = status;
                    const title = document.createElement('strong');
                    title.textContent = check.title + ' · ' + label;
                    const detail = document.createElement('p');
                    detail.textContent = check.detail;
                    const basis = document.createElement('small');
                    basis.textContent = [check.fields, check.legalBasis].filter(Boolean).join(' · ');
                    row.append(title, detail, basis);
                    container.append(row);
                }
            }
            summary.dataset.status = report.status;
            summary.textContent = report.status === 'not-assessed' || !counts.length ? 'Bewertung offen' : counts.join(' · ');
            document.getElementById('german-vat-scope').textContent = report.scopeDetail;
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
            const labels = { pass: 'Bestanden', fail: 'Fehler', unknown: 'Offen', info: 'Hinweis', warning: 'Warnung' };
            const layers = document.getElementById('validation-layers');
            layers.replaceChildren();
            const verdicts = { ...labels, manual: 'Manuell prüfen', 'not-applicable': 'Nicht anwendbar' };
            for (const layer of result.assessment?.layers || []) {
                const row = document.createElement('div');
                row.dataset.layerId = layer.id;
                row.dataset.status = layer.status;
                const label = document.createElement('dt');
                label.textContent = layer.label;
                const verdict = document.createElement('dd');
                const advisory = layer.id === 'plausibility' || layer.id === 'german-vat';
                verdict.textContent = advisory && layer.status === 'info' ? 'Keine Abweichung'
                    : advisory && layer.status === 'warning' ? 'Hinweis' : verdicts[layer.status] || verdicts.unknown;
                row.append(label, verdict);
                if (layer.detail) {
                    const detail = document.createElement('dd');
                    detail.textContent = layer.detail;
                    row.append(detail);
                }
                layers.append(row);
            }
            const assessment = result.pdfValidation?.hybrid;
            const compatible = assessment?.compatibilityMode === true;
            const renderEditions = (id, label, editions) => {
                const container = document.getElementById(id);
                container.replaceChildren();
                for (const { release, status, strictStatus, rules } of Object.values(editions || {})) {
                    const badge = document.createElement('span');
                    badge.dataset.release = release;
                    badge.dataset.status = status;
                    const count = rules?.filter(r => r.status === 'warning').length;
                    badge.textContent = `${label} ${release} · ${compatible ? 'Kompatibilitätsmodus ' : ''}${labels[status]}`
                        + (count ? ` · ${count} ${count === 1 ? 'Warnung' : 'Warnungen'}` : '')
                        + (compatible ? ` · Streng ${labels[strictStatus]}` : '');
                    container.append(badge);
                }
            };
            renderEditions('validation-technical', 'Technisches Gesamturteil', result.assessment?.technical);
            renderEditions('validation-hybrid', 'Hybridprüfung', assessment?.versions);
            const review = document.getElementById('visual-review');
            const visualReview = result.assessment?.visualReview;
            review.hidden = !visualReview;
            if (visualReview) review.dataset.status = visualReview.status;
            const releases = document.getElementById('validation-releases');
            releases.replaceChildren();
            for (const { release, status, warnings } of result.xmlReleases || []) {
                const badge = document.createElement('span');
                badge.dataset.status = status;
                badge.textContent = `XML ZUGFeRD ${release} · ${labels[status]}`
                    + (warnings ? ` · ${warnings} ${warnings === 1 ? 'Warnung' : 'Warnungen'}` : '');
                releases.append(badge);
            }
            if (result.xmlAssessment?.reason === 'historical-match') {
                const badge = document.createElement('span');
                badge.dataset.status = 'unknown';
                badge.textContent = 'XML bestanden nach ZUGFeRD ' + new Intl.ListFormat('de').format(result.xmlAssessment.historicalPasses);
                releases.append(badge);
            }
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
                const version = issue.cenVersion ? `EN 16931 · CEN ${issue.cenVersion} · `
                    : issue.release ? `ZUGFeRD ${issue.release} · ` : '';
                const exception = issue.exception ? ` · Fatal → Warnung gemäß ${issue.exception} (DE/DE)` : '';
                const compatibility = issue.compatibility
                    ? ` · Kompatibilitätsausnahme · ${issue.compatibility === 'Data' ? '/Data' : issue.compatibility}` : '';
                line.textContent = `${version}${issue.severity.toUpperCase()} ${issue.rule}${exception}${compatibility} ${issue.location || ''}\n${issue.message}`;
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
            const isPdf = isPdfFile(file);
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
                const germanApplication = document.getElementById('german-application').checked;
                const xmlData = isPdf ? await new PDFAttachmentExtractor().extractXML(originalBytes, {
                    germanApplication,
                    compatibilityMode: document.getElementById('hybrid-compatibility').checked,
                })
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
                const historical = document.getElementById('historical-xml');
                const edition = document.getElementById('historical-release').value;
                const history = historical.disabled ? 'auto' : !historical.checked ? 'off'
                    : edition === 'auto' ? 'auto' : edition ? [edition] : 'all';
                let sourceText, result;
                const controller = new AbortController();
                this.validationAbort = controller;
                try {
                    // Serialise jobs on one WASM instance. A new selection can
                    // stop the older comparison between historical editions.
                    const previous = this.xmlJob || Promise.resolve();
                    const job = previous.then(async () => {
                        if (selection !== this.selectionId) return;
                        const { createValidator } = await import('./dist/xml-validator.mjs');
                        if (selection !== this.selectionId) return;
                        this.xmlValidator ||= await createValidator({ historicalFiles: this.historicalFiles });
                        if (selection !== this.selectionId) return;
                        return this.xmlValidator.validateInvoice(xmlData.bytes, {
                            ...context, sourceSha256, pdfReport: xmlData.pdfReport, germanApplication,
                            history, availableReleases: this.historicalReleases, signal: controller.signal,
                            onSourceText: text => { sourceText = text; },
                        });
                    });
                    this.xmlJob = job.then(() => undefined, () => undefined);
                    result = await job;
                    if (result?.pdfValidation?.pdfA?.status === 'valid') await V.verifyPdfOrigin(result.pdfValidation);
                } catch (error) {
                    if (selection !== this.selectionId) return;
                    // Keep the readable invoice available on a runtime failure.
                    // Even then, do not accept a mismatched PDF or XML hash.
                    result = Object.assign(preliminary, { sourceSha256, xmlSha256, plausibility: {
                        sourceSha256: xmlSha256, status: 'not-assessed', currency: null,
                        checked: 0, open: 0, findings: [], truncated: false,
                        scopeDetail: 'Die Beträge konnten nicht nachgerechnet werden. Bitte prüfen Sie das Original-XML.',
                    }, germanVat: {
                        sourceSha256: xmlSha256, status: 'not-assessed', scope: 'undetermined', checks: [],
                        scopeDetail: 'Die Umsatzsteuerangaben konnten nicht ausgewertet werden. Bitte prüfen Sie das Original-XML.',
                    } });
                    if (isPdf) V.applyPdfReport(result, xmlData.pdfReport);
                    result.issues.push({ severity: 'warning', rule: 'JS-ENGINE', message: error.message });
                    result.assessment = { status: V.summary(result).status, reason: 'engine-error', layers: [], ...V.pdfAssessment(result) };
                }
                if (selection !== this.selectionId) return;
                if (result.xmlSha256 !== xmlSha256 || result.sourceSha256 !== sourceSha256) {
                    throw new Error('Die Prüfsummen passen nicht zur ausgewählten Rechnung.');
                }
                Object.assign(result, { sourceFilename: file.name, xmlFilename: xmlData.filename });
                const invoice = new InvoiceXMLParser(sourceText ?? xmlData.content);
                const invoiceData = invoice.parse();
                // Attachments use the same validated XML as the display. They are never
                // part of the JSON report and a preview failure cannot reject an invoice.
                try {
                    const { AttachmentView, collectInvoiceAttachments } = await import('./src/attachment-view.mjs');
                    if (selection !== this.selectionId) return;
                    const attachments = await collectInvoiceAttachments(invoice.xmlDoc, xmlData.pdfAttachments);
                    if (selection !== this.selectionId) return;
                    this.attachmentView ||= new AttachmentView((blob, name) => this.download(blob, name));
                    this.attachmentView.render(attachments);
                } catch {
                    if (selection !== this.selectionId) return;
                    this.attachmentView?.clear();
                    const warning = document.getElementById('attachment-issues');
                    warning.textContent = 'Die Anlagen konnten nicht vollständig geladen werden. Bitte prüfen Sie die Originaldatei.';
                    warning.hidden = false;
                    document.getElementById('attachments').hidden = false;
                }
                this.xmlData = { bytes: xmlData.bytes, filename: xmlData.filename };
                this.validationResult = result;
                this.renderInvoice(invoiceData, xmlData.filename);
                if (isPdf) {
                    this.pdfLink.href = URL.createObjectURL(new Blob([originalBytes], { type: "application/pdf" }));
                    this.pdfLink.hidden = false;
                }
                this.renderValidation(result);
                this.renderPlausibility(result.plausibility);
                this.renderGermanVat(result.germanVat);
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
                        V.finishReference(result);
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
