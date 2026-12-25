/* All decisions remain separate from the tolerant display parser. */
const InvoiceValidation = (() => {
    const CII = 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100';
    const RAM = 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100';
    const child = (node, name, ns) => [...(node?.children || [])].find(n => n.localName === name && (!ns || n.namespaceURI === ns));
    const at = (node, ...names) => names.reduce((n, name) => child(n, name), node);
    const text = node => node?.textContent?.trim() || '';
    const check = (id, status, title, detail) => ({ id, status, title, detail });

    function declaredEncoding(xml) {
        // Only the XML declaration at the very start can specify an encoding.
        // In particular, <?xml-stylesheet ...?> and comments are ordinary content.
        if (!/^<\?xml[ \t\r\n]/.test(xml)) return '';
        const end = xml.indexOf('?>');
        if (end < 0) throw new Error('Unvollständige XML-Deklaration.');
        return xml.slice(0, end).match(/[ \t\r\n]encoding[ \t\r\n]*=[ \t\r\n]*(["'])([A-Za-z][A-Za-z0-9._-]*)\1/)?.[2].toLowerCase() || '';
    }

    function decode(bytes) {
        if (typeof bytes === 'string') return bytes;
        if (!ArrayBuffer.isView(bytes)) bytes = new Uint8Array(bytes);
        const [a, b, c, d] = bytes.subarray(0, 4);
        if ((a === 0 && b === 0 && (c === 0xfe && d === 0xff || c === 0 && d === 0x3c)) ||
            ((a === 0xff && b === 0xfe || a === 0x3c && b === 0) && c === 0 && d === 0)) {
            throw new Error('UTF-32 wird für die XML-Anzeige nicht unterstützt.');
        }
        let signature;
        if (a === 0xff && b === 0xfe || a === 0x3c && b === 0) signature = 'utf-16le';
        else if (a === 0xfe && b === 0xff || a === 0 && b === 0x3c) signature = 'utf-16be';
        else if (a === 0xef && b === 0xbb && c === 0xbf) signature = 'utf-8';
        if (signature) {
            const xml = new TextDecoder(signature, { fatal: true }).decode(bytes);
            const declared = declaredEncoding(xml);
            if (declared && declared !== signature && !(declared === 'utf-16' && signature.startsWith('utf-16'))
                && !(declared === 'utf8' && signature === 'utf-8')) {
                throw new Error('XML-Kodierung widerspricht der Byte-Signatur.');
            }
            return xml;
        }

        // The declaration itself is ASCII in all remaining supported encodings.
        const end = a === 0x3c && b === 0x3f ? bytes.indexOf(0x3e) : -1;
        const header = end < 0 ? '' : new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, end + 1));
        const encoding = declaredEncoding(header) || 'utf-8';
        if (!/^(?:utf-?8|(?:us-)?ascii|latin1|iso-?8859-(?:[1-9]|1[013-6])|windows-125[0-8])$/.test(encoding)) {
            throw new Error('Nicht unterstützte XML-Kodierung: ' + encoding);
        }
        // WHATWG TextDecoder maps ASCII and some ISO names to Windows code
        // pages. Never display characters that libxml2 would interpret differently.
        if (encoding.endsWith('ascii') && bytes.some(byte => byte >= 0x80) ||
            /^(?:latin1|iso-?8859-(?:1|9|11))$/.test(encoding) && bytes.some(byte => byte >= 0x80 && byte <= 0x9f)) {
            throw new Error('XML-Kodierung kann nicht eindeutig angezeigt werden.');
        }
        return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    }

    const literalEnds = { '<!--': '-->', '<![CDATA[': ']]>', '<?': '?>' };
    function parse(xml) {
        // Reject declarations before DOMParser can process them. Skip literal
        // text using the actual terminator of each comment, CDATA section or PI.
        const markup = /<!--|<!\[CDATA\[|<\?|<!DOCTYPE|<!ENTITY/g;
        let token;
        while ((token = markup.exec(xml))) {
            const terminator = literalEnds[token[0]];
            if (!terminator) throw new Error('XML mit DTD oder Entitäten wird nicht verarbeitet.');
            const end = xml.indexOf(terminator, markup.lastIndex);
            if (end < 0) throw new Error('XML ist nicht wohlgeformt.');
            markup.lastIndex = end + terminator.length;
        }
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.doctype) throw new Error('XML mit DTD oder Entitäten wird nicht verarbeitet.');
        if (doc.querySelector('parsererror')) throw new Error('XML ist nicht wohlgeformt.');
        return doc;
    }

    const enId = 'urn:cen.eu:en16931:2017';
    const enVersion = '1.3.17';
    const enSyntax = { cii: 'CII', 'ubl-invoice': 'UBL Invoice', 'ubl-creditnote': 'UBL CreditNote' };
    const xrechnungId = enId + '#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0';
    const xrechnungCvdId = xrechnungId + '#compliant#urn:xeinkauf.de:kosit:xrechnung:cvd_0.9';
    // BT-24 names the CIUS family, not the patch or KoSIT release date.
    // Version 1.1 also used two legacy identifiers without #compliant#urn.
    function historicalXrVersion(id) {
        if (/^urn:cen?\.eu:en16931:2017:xoev-de:kosit:standard:xrechnung_1\.1$/.test(id)) return '1.1';
        return /^urn:cen\.eu:en16931:2017#compliant#urn:xoev-de:kosit:standard:xrechnung_(1\.[12]|2\.[0-3])$/.exec(id)?.[1];
    }
    function xrProfile(id, syntax = 'cii') {
        // BT-24 is shared across syntaxes, but not every root has a KoSIT
        // scenario. A mismatched suffix must never fall back to the CIUS.
        if (typeof id !== 'string') return null;
        const split = id.indexOf('#conformant#');
        const cvd = id === xrechnungCvdId;
        const base = cvd ? xrechnungId : split < 0 ? id : id.slice(0, split);
        const version = base === xrechnungId ? '3.0' : historicalXrVersion(base);
        if (!version) return null;
        let variant, scenario;
        let suffix = '';
        if (cvd) {
            variant = 'cvd';
            suffix = ' CVD 0.9';
            const root = syntax === 'cii' ? 'CII' : syntax === 'ubl-invoice' ? 'UBL Invoice' : 'UBL CreditNote';
            scenario = 'EN16931 XRechnung CVD (' + root + ')';
        } else if (split >= 0) {
            const domain = version === '3.0' ? 'xeinkauf.de' : 'xoev-de';
            if (id.slice(split) !== `#conformant#urn:${domain}:kosit:extension:xrechnung_${version}`
                || version.startsWith('1.') || syntax === 'ubl-creditnote'
                || (syntax === 'cii' && ['2.0', '2.1'].includes(version))) return null;
            variant = 'extension';
            suffix = ' Extension';
            scenario = 'EN16931 XRechnung Extension (' + (syntax === 'cii' ? 'CII' : 'UBL Invoice') + ')';
        }
        const label = `XRechnung ${version}${suffix} (${syntax === 'cii' ? 'CII' : 'UBL'})`;
        return { version, label, variant, scenario, suffix, historical: version !== '3.0' };
    }
    function profile(id) {
        if (id === enId) return 'EN 16931';
        if (/^urn:(factur-x\.eu:1p0|zugferd\.de:2p0):(minimum|basicwl|basic)$/.test(id)) {
            return id.endsWith(':basicwl') ? 'BASIC-WL' : id.split(':').pop().toUpperCase();
        }
        if (/^urn:cen\.eu:en16931:2017#conformant#urn:(factur-x\.eu:1p0|zugferd\.de:2p0):extended$/.test(id)) return 'EXTENDED';
        if (/^urn:cen\.eu:en16931:2017#compliant#urn:(factur-x\.eu:1p0|zugferd\.de:2p0):basic$/.test(id)) return 'BASIC';
        const xr = xrProfile(id);
        if (xr) return xr.label;
        if (/^urn:cen\.eu:en16931:2017#compliant#urn:xeinkauf\.de:kosit:xrechnung_[0-9]+\.[0-9]+$/.test(id)) return 'XRECHNUNG';
        if (id.startsWith('urn:ferd:CrossIndustryDocument:invoice:1p0:')) return 'ZUGFeRD 1 (veraltet)';
        return 'Unbekannt';
    }

    const UBL = 'urn:oasis:names:specification:ubl:schema:xsd:';
    const CAC = UBL + 'CommonAggregateComponents-2', CBC = UBL + 'CommonBasicComponents-2';
    function one(parent, name, ns) {
        const nodes = [...(parent?.children || [])].filter(n => n.localName === name && n.namespaceURI === ns);
        return nodes.length === 1 ? nodes[0] : null;
    }
    function scalar(parent, name, ns = CBC) {
        const node = one(parent, name, ns);
        return node && !node.childElementCount ? node.textContent : '';
    }
    // KoSIT uses the element value for XRechnung UBL invoices and
    // the 1.x families. Never select by an isolated matching text node.
    function acceptSplitIdentifier(id, syntax, hasGenericPart) {
        const xr = xrProfile(id, syntax);
        return !!xr && (xr.version.startsWith('1.') || (syntax === 'ubl-invoice' && !hasGenericPart));
    }
    function identifier(parent, name, ns, syntax) {
        const node = one(parent, name, ns);
        if (!node || node.childElementCount) return '';
        const parts = [''];
        for (const child of node.childNodes) {
            if (child.nodeType === 3 || child.nodeType === 4) parts[parts.length - 1] += child.data;
            else parts.push('');
        }
        const id = node.textContent;
        return parts.filter(Boolean).length <= 1 || acceptSplitIdentifier(id, syntax, parts.includes(enId)) ? id : '';
    }
    function ublFields(root) {
        const syntax = 'ubl-' + root.localName.toLowerCase();
        const id = identifier(root, 'CustomizationID', CBC, syntax);
        const country = ['AccountingCustomerParty', 'Party', 'PostalAddress', 'Country']
            .reduce((parent, name) => one(parent, name, CAC), root);
        return {
            id,
            syntax, reference: scalar(root, 'BuyerReference').trim(),
            buyerCountry: scalar(country, 'IdentificationCode').trim()
        };
    }

    function ciiFields(root) {
        const context = one(root, 'ExchangedDocumentContext', CII);
        const guideline = one(context, 'GuidelineSpecifiedDocumentContextParameter', RAM);
        const rawId = identifier(guideline, 'ID', RAM, 'cii');
        const id = rawId.includes('xrechnung_') || rawId.trim() === enId ? rawId : rawId.trim();
        const transaction = child(root, 'SupplyChainTradeTransaction', CII);
        const agreement = child(transaction, 'ApplicableHeaderTradeAgreement', RAM);
        return { id, reference: text(child(agreement, 'BuyerReference', RAM)),
            buyerCountry: text(at(agreement, 'BuyerTradeParty', 'PostalTradeAddress', 'CountryID')) };
    }

    function preflight(xml, { isPdf = false, b2g = false, compareHistory = false } = {}) {
        const root = parse(xml).documentElement;
        const ubl = !isPdf && ['Invoice', 'CreditNote'].includes(root.localName) && root.namespaceURI === UBL + root.localName + '-2';
        if (!ubl && (root.localName !== 'CrossIndustryInvoice' || root.namespaceURI !== CII)) {
            throw new Error('Unterstützt werden CII-Rechnungen sowie eigenständige UBL-Rechnungen und Gutschriften. Für ZUGFeRD wird die eingebettete CII-Rechnung benötigt.');
        }
        return invoiceChecks(ubl ? ublFields(root) : ciiFields(root), { isPdf, b2g, compareHistory });
    }

    // Shared by DOM preflight and the document already parsed by libxml2.
    function invoiceChecks({ id, reference, buyerCountry, syntax }, { isPdf, b2g, compareHistory }) {
        const xr = xrProfile(id, syntax);
        const ubl = !!syntax;
        const name = ubl ? id === enId ? `EN 16931 (${enSyntax[syntax]})` : xr?.label || 'Unbekannt' : profile(id);
        // For hybrid invoices, evaluate the national scope per release using
        // the unambiguous fields from the actual embedded document.
        const excluded = name === 'ZUGFeRD 1 (veraltet)' || (!isPdf && ['MINIMUM', 'BASIC-WL'].includes(name));
        const checks = [
            check('syntax', 'pass', 'XML lesbar', (ubl ? enSyntax[syntax] : 'CII') + '-Namensraum erkannt. Wohlgeformtheit ersetzt keine XSD-Prüfung.'),
            check('profile', excluded ? 'fail' : name === 'Unbekannt' ? 'unknown' : 'info', `Profilkennung: ${name}`,
                `BT-24 · ${id || 'Profilkennung fehlt.'}\n` + (excluded
                    ? 'Dieses Profil genügt nicht als vollständige deutsche B2B-E-Rechnung.'
                    : id === enId && ubl ? 'Für diese XML-Datei gelten das UBL-Schema und die europäischen Geschäftsregeln.'
                    : xr?.historical ? 'Historisches Profil. BT-24 nennt keine genaue Korrekturfassung. Die Prüfung belegt keine Eignung für eine heutige Einreichung.'
                    : (id === enId && !isPdf ? 'Für das XML gilt EN 16931. ZUGFeRD wird zusätzlich verglichen. '
                        : 'Die Profilkennung allein ist kein Konformitätsnachweis. ') + (['BASIC', 'EN 16931', 'EXTENDED'].includes(name)
                        ? 'Geprüft werden die Regelstände 2.5.2 und 2.6.0. BT-24 belegt keine genaue Unterversion. '
                            + (compareHistory ? 'Der Vergleich berücksichtigt auch die gewählten älteren Regelstände. Die steuerliche Zulässigkeit bleibt offen.'
                                : 'Ältere Regelstände und die steuerliche Zulässigkeit bleiben offen.')
                        : 'Das XML-Ergebnis steht separat unter XSD und Schematron.'))),
            check('reference', b2g && !reference ? 'fail' : 'info', 'Käuferreferenz / Leitweg-ID',
                xr ? `${reference ? 'Vorhanden: ' + reference + '.' : 'BuyerReference fehlt.'} Die XRechnung-Regeln prüfen BT-10 unabhängig vom B2G-Schalter. Empfängerzuordnung und Leitweg-ID-Prüfziffer werden nicht geprüft.`
                : b2g ? (reference ? `Vorhanden: ${reference}. Der Schalter prüft nur das Vorhandensein; Zuordnung und Leitweg-ID-Prüfziffer werden nicht geprüft.` : 'Für den gewählten B2G-Kontext fehlt BuyerReference (BT-10).')
                    : (reference ? `Vorhanden: ${reference}.` : 'Im allgemeinen B2B-Kontext nicht pauschal verpflichtend.')),
            check('xml', 'unknown', 'XSD und Schematron', 'JavaScript-Prüfung noch nicht abgeschlossen.'),
            ...(isPdf ? [check('embedding', 'unknown', 'XML-Einbettung (Basisprüfungen)', 'Noch nicht abgeschlossen.'),
                check('metadata', 'unknown', 'Metadaten (Basisprüfungen)', 'Noch nicht abgeschlossen.')] : []),
            check('pdf', isPdf ? 'unknown' : 'info', 'PDF/A-3-Konformität', isPdf ? 'Datei- und Strukturregeln noch nicht ausgewertet.' : 'Bei einer reinen XML-Datei nicht anwendbar.'),
            check('authority', 'info', 'XML ist die Datenquelle', 'Alle angezeigten Rechnungswerte stammen aus dem XML.'),
            check('archive', 'info', 'Original aufbewahren', 'Originaldatei bzw. ursprüngliches XML unversehrt aufbewahren. Download und SHA-256-Prüfsumme sind kein revisionssicheres Archiv; GoBD-Prozesse werden hier nicht geprüft.')
        ];
        return { profile: name, profileId: id, ...(ubl ? { syntax } : {}), buyerCountry, isPdf, b2g, checks, issues: [] };
    }

    // Both the classic viewer and the bundled XML validator consult the
    // same local ES module. Do not load PDF.js for standalone XML invoices.
    let verifiedPdf = () => false;
    async function verifyPdfOrigin(report, fields, germanApplication) {
        if (report?.pdfA?.status !== 'valid') return false;
        const { isLocalPdfReport, completePdfA, declaredPdfAProfile, nationalContext } = await import('../src/pdf-validation.mjs');
        verifiedPdf = r => isLocalPdfReport(r) && completePdfA(r.pdfA, declaredPdfAProfile(r.metadata ?? {}), r.sourceSha256);
        if (!verifiedPdf(report)) return false;
        if (!fields) return true;
        // Re-read BT-24, BT-40 and BT-55 through the independent XML reader.
        // A different national context may change which rules are mandatory.
        const country = value => /^[A-Z]{2}$/.test(value) ? value : null;
        const expected = nationalContext(country(fields.sellerCountry), country(fields.buyerCountry), germanApplication);
        return report.hybrid?.profileId === fields.id && report.hybrid.profile === profile(fields.id)
            && Object.entries(expected).every(([key, value]) => report.hybrid[key] === value);
    }

    function pdfRow(report, id) {
        const rows = Array.isArray(report?.checks) ? report.checks.filter(row => row?.id === id) : [];
        return rows.find(row => row.status === 'fail') ?? (rows.length === 1 ? rows[0] : undefined);
    }

    function pdfIssues(report) {
        return Array.isArray(report?.issues) ? report.issues.filter(i => i && typeof i === 'object') : [];
    }

    function applyPdfReport(result, report) {
        if (!report || !digest(report.sourceSha256) || !digest(report.xmlSha256)
            || report.sourceSha256 !== result.sourceSha256 || report.xmlSha256 !== result.xmlSha256
            || (report.pdfA?.sourceSha256 !== undefined && report.pdfA.sourceSha256 !== report.sourceSha256)) {
            throw new Error('PDF- oder XML-Prüfsumme stimmt nicht mit dem Einbettungsbericht überein.');
        }
        result.pdfValidation = report;
        // A matching file digest does not give the PDF examiner authority
        // over XML syntax, profile identification or the B2G context.
        result.checks = result.checks.map(c => {
            if (!['embedding', 'metadata', 'pdf'].includes(c.id)) return c;
            const row = pdfRow(report, c.id);
            if (c.id === 'pdf' && (report.pdfA?.status === 'invalid'
                || (Array.isArray(report.pdfA?.rules) && report.pdfA.rules.some(r => r?.status === 'fail')))) {
                return row?.status === 'fail' ? row : check(c.id, 'fail', c.title, 'PDF/A-Regelverstoß im Einzelbericht.');
            }
            if (row && ['fail', 'unknown', 'pass'].includes(row.status)
                && (c.id !== 'pdf' || row.status !== 'pass' || verifiedPdf(report))) return row;
            return check(c.id, 'unknown', c.title, 'Der Prüfbericht ist unvollständig oder seine Herkunft ist nicht bestätigt.');
        });
        if (report.hybrid) {
            const { application, applicationSource, domesticDE, sellerCountry, buyerCountry, versions, attachments, presentation } = report.hybrid;
            const countries = `Verkäufer (BT-40) ${sellerCountry || 'offen'} · Käufer (BT-55) ${buyerCountry || 'offen'}`;
            const origin = applicationSource === 'user' ? 'Deutsche Regeln manuell gewählt.'
                : application ? `Anwendung ${application} aus beiden Ländern abgeleitet.` : 'Nationale Anwendung offen.';
            const exception = domesticDE
                ? 'In 2.6.0 stuft BR-FX-DE-03 Verstöße gegen -03 bis -09, -14, -17 und -21 vorübergehend als Warnungen ein. -02, -11 bis -13, -16 und -18 bis -20 bleiben verbindlich.'
                : 'Für die deutsche Ausnahme müssen beide Ländercodes eindeutig DE sein.';
            const labels = { pass: 'bestanden', fail: 'Fehler', warning: 'Warnung', unknown: 'offen',
                info: 'Hinweis', manual: 'manuell prüfen', 'not-applicable': 'nicht anwendbar' };
            const editions = releases.map(release => versions?.[release]).filter((v, i) =>
                v?.release === releases[i] && Array.isArray(v.rules) && v.rules.every(r => r && typeof r.id === 'string'));
            const lines = editions.map(({ release, status, strictStatus, rules }) =>
                `${release} · ${labels[status]}${report.hybrid.compatibilityMode ? ` · streng ${labels[strictStatus]}` : ''}\n` + rules.filter(r => r.stage !== 'national' || r.status === 'not-applicable')
                    .map(r => `${r.id} ${labels[r.status]}${r.compatibility ? ` (streng ${labels[r.strictStatus]})` : ''}`).join(', '));
            const guidance = new Set(editions.flatMap(v => v.rules
                .filter(r => ['info', 'manual'].includes(r.status)).map(r => {
                    const severity = r.exception ? ` · Fatal → Warnung (${r.exception})` : r.severity === 'fatal' ? ' · Fatal' : '';
                    return `${r.id} · ${labels[r.status]}${severity} · ${r.message}`;
                })));
            const open = new Set(editions.flatMap(v => v.rules
                .filter(r => r.status === 'unknown' && !['presentation', 'national'].includes(r.stage)).map(r => r.message)));
            result.checks = result.checks.filter(c => !['hybrid', 'national', 'attachments', 'presentation'].includes(c.id));
            const national = editions.map(v => v.rules.filter(r => r.stage === 'national' && r.status !== 'not-applicable'));
            if (national.some(rules => rules.length)) {
                const failed = national.length === releases.length && national.every(rules => rules.some(r => r.status === 'fail'));
                const status = failed ? 'fail' : national.flat().some(r => r.status !== 'pass') ? 'unknown' : 'pass';
                const details = national.flatMap((rules, i) => rules.map(r =>
                    `${editions[i].release} · ${r.id} · ${labels[r.status]}` + (r.status === 'pass' ? '' : ' · ' + r.message)));
                result.checks.push(check('national', status, 'Nationale Profilregeln', [countries, origin, ...details].join('\n')));
            }
            const modern = editions.find(v => v.release === '2.6.0');
            const rule = modern?.rules.find(r => r.id === 'BR-HYBRID-21');
            if (rule && Array.isArray(presentation?.pages) && presentation.pages.every(p => Array.isArray(p?.matches))) {
                const detail = [`${rule.id} · ${labels[rule.status]}${rule.exception ? ' · ' + rule.exception : ''}`, rule.message];
                if (presentation.pageCount) detail.push(`Untersuchte Seiten · ${presentation.pages.length} von ${presentation.pageCount}`);
                for (const [label, fields] of [['Rechnungsnummer', ['BT-1']], ['Rechnungsbetrag oder Zahlbetrag', ['BT-112', 'BT-115']]]) {
                    const pages = presentation.pages.filter(p => p.matches.some(id => fields.includes(id))).map(p => p.number);
                    if (pages.length) detail.push(`${label} im PDF-Text auf S. ${pages.join(', ')}`);
                }
                const images = presentation.pages.filter(p => p.images).map(p => p.number);
                if (images.length) {
                    detail.push(`Rasterbilder auf S. ${images.join(', ')}. Logos sind zulässig. Prüfen Sie, ob Rechnungsangaben nur im Bild stehen.`);
                }
                detail.push('Bitte vergleichen Sie die sichtbare Rechnung mit den XML-Daten. Die Textprüfung belegt keine inhaltliche Übereinstimmung.');
                // A finding for 2.6.0 alone must not reject both releases.
                result.checks.push(check('presentation', 'info', 'Textbasierte Rechnungsdarstellung · ZUGFeRD 2.6.0', detail.join('\n')));
            }
            const primary = Array.isArray(attachments?.files) && attachments.files.find(f => f && f.id === attachments.primaryId);
            if (Array.isArray(primary?.nameTreeKeys) && Array.isArray(attachments.mimeTypes)
                && attachments.files.every(f => f && (!f.formats || Array.isArray(f.formats) && f.formats.every(s => typeof s?.format === 'string')))) {
                const roles = { primary: 'Primäre Rechnungs-XML', supporting: 'Begleitanhang',
                    'supporting-xml': 'Begleit-XML', ubl: 'UBL-Darstellung', edifact: 'Mögliche EDIFACT-Darstellung' };
                const additional = attachments.files.filter(f => f !== primary);
                const pngWaiver = modern?.rules.some(r => r.compatibility === 'PNG');
                const list = [primary, ...additional].map(f => {
                    const formats = new Set((f.formats || []).map(s => {
                        const name = s.format === 'unknown' ? 'Format offen' : s.format === 'unsupported' ? 'Nicht zugelassen' : s.format.toUpperCase();
                        const verdict = pngWaiver && s.format === 'png' ? 'Warnung im Kompatibilitätsmodus · streng Fehler' : labels[s.status];
                        return name + ' · ' + (s.mime || 'MIME-Typ fehlt') + ' · 2.6.0 ' + verdict;
                    }));
                    return [roles[f.kind], f.filename || 'Name fehlt', f.description, ...formats].filter(Boolean).join(' · ');
                });
                list.push(`Rechnungs-XML · MIME-Typ ${attachments.mimeTypes.filter(Boolean).join(', ') || 'fehlt'} · Verweise im Katalog ${primary.catalogReferences} · Einträge im Namensbaum ${primary.nameTreeKeys.length}`);
                if (additional.length) list.push('Anlagen nach 2.6.0 · Format und MIME-Typ (-19), Rechnungsdarstellungen (-20) und Hinweise auf den Zweck (-22).');
                list.push('BR-HYBRID-16 prüft die strukturelle Zuordnung. Bitte Inhalt und Zweck der Anlagen sowie die Übereinstimmung mit dem PDF-Bild selbst kontrollieren.');
                result.checks.push(check('attachments', 'info', `Rechnungsdatei und weitere Anhänge (${additional.length})`, list.join('\n')));
            }
            result.checks.push(check('hybrid', 'info', 'Hybridregeln nach ZUGFeRD-Version',
                [countries, origin, exception, ...guidance, ...open, ...lines].join('\n')));
        }
        result.issues = [...pdfIssues(report), ...xmlIssues(result)];
        return result;
    }

    // Pin identity independently of values supplied by the report. Selection
    // starts from the actual BT-24, syntax and requested edition.
    const pins = typeof module !== 'undefined' ? require('./xml-rule-pins.js') : window.XmlRulePins;
    const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
    function sameFields(left, right) {
        return !!left && typeof left === 'object' && !Array.isArray(left)
            && Object.keys(left).length === Object.keys(right).length
            && Object.keys(right).every(key => Object.hasOwn(left, key) && left[key] === right[key]);
    }
    const identityKeys = new Set(pins?.flatMap(pin => Object.keys(pin.fields)));
    function rulePin(result, release, european = false) {
        if (!release && !european && !xrProfile(result.profileId, result.syntax)) return;
        return pins?.find(({ ids, fields }) => ids.includes(result.profileId)
            && fields.ruleSyntax === (result.syntax || 'cii') && fields.release === release
            && fields.cenVersion === (european ? enVersion : undefined));
    }

    // Check the raw findings when reports are merged. A well-formed but
    // unrelated SVRL must not supply a green status or hide a finding.
    const svrlNs = 'http://purl.oclc.org/dsdl/svrl';
    function readSvrl(xml) {
        if (typeof xml !== 'string' || !xml || xml.includes('<!DOCTYPE')) return;
        let fired = 0;
        const assertions = [];
        const visit = (name, attr) => {
            if (name === 'fired-rule') fired++;
            if (name !== 'failed-assert' && name !== 'successful-report') return;
            const item = { id: attr('id'), flag: (attr('flag') || attr('role')).toLowerCase(),
                location: attr('location'), test: attr('test'), text: '' };
            assertions.push(item);
            return item;
        };
        try {
            if (typeof DOMParser !== 'undefined') {
                const root = parse(xml).documentElement;
                if (root.namespaceURI !== svrlNs || root.localName !== 'schematron-output') return;
                for (const node of root.getElementsByTagNameNS(svrlNs, '*')) {
                    const item = visit(node.localName, name => node.getAttribute(name)?.trim() || '');
                    if (item) item.text = text(child(node, 'text', svrlNs));
                }
            } else {
                const { SaxesParser } = require('saxes');
                const parser = new SaxesParser({ xmlns: true });
                let depth = 0, assertion, assertionDepth, textDepth;
                parser.on('opentag', node => {
                    if (++depth === 1 && (node.uri !== svrlNs || node.local !== 'schematron-output')) throw new Error('SVRL');
                    if (node.uri !== svrlNs) return;
                    const item = visit(node.local, name => node.attributes[name]?.value.trim() || '');
                    if (item) { assertion = item; assertionDepth = depth; }
                    if (assertion && depth === assertionDepth + 1 && node.local === 'text') textDepth = depth;
                });
                const append = str => { if (textDepth) assertion.text += str; };
                parser.on('text', append);
                parser.on('cdata', append);
                parser.on('closetag', () => {
                    if (depth === textDepth) textDepth = undefined;
                    if (depth === assertionDepth) { assertion = undefined; assertionDepth = undefined; }
                    depth--;
                });
                parser.write(xml).close();
            }
        } catch { return; }
        return { fired, assertions };
    }
    function assertionRule(id, message) {
        return id || message.match(/^\[([A-Za-z][\w.-]*)\]/)?.[1] || 'SCHEMATRON';
    }
    function assertionSeverity(levels, rule, flag) {
        if (Object.hasOwn(levels, rule)) return levels[rule];
        return flag === 'information' ? 'info' : ['warning', 'info'].includes(flag) ? flag : 'error';
    }
    function completeStage(stage, expected, issues, pin) {
        if (stage?.key !== expected.key || stage.sha256 !== expected.sha256
            || !Number.isSafeInteger(stage.fired) || stage.fired < 1
            || stage.status !== (issues.some(i => i.severity === 'error') ? 'invalid' : 'valid')) return false;
        if (stage.key === 'ferd' && ['2.0.1', ...separateCenReleases].includes(pin.fields.release)) {
            // The original XPath 1.0 plans have counters, no SVRL output.
            return stage.svrl === undefined && [stage.evaluated, stage.lookups, stage.failedAssertions,
                stage.successfulReports, stage.warnings].every(n => Number.isSafeInteger(n) && n >= 0)
                && stage.evaluated >= stage.fired && stage.lookups <= stage.evaluated
                && stage.failedAssertions + stage.successfulReports === issues.length
                && issues.length <= stage.evaluated && stage.warnings === issues.filter(i => i.severity === 'warning').length
                && stage.failedAssertions === issues.filter(i => i.kind === 'assert').length
                && stage.successfulReports === issues.filter(i => i.kind === 'report').length;
        }
        const raw = readSvrl(stage.svrl);
        return raw?.fired === stage.fired && raw.assertions.length === issues.length && issues.every((issue, index) => {
            const { id, flag, location, test, text } = raw.assertions[index];
            const rule = assertionRule(id, text.trim());
            return rule === issue.rule && issue.message === text.trim()
                && assertionSeverity(pin.customLevels, rule, flag) === issue.severity
                && (issue.originalFlag === undefined || flag === issue.originalFlag)
                && location === (issue.location ?? '') && test === (issue.test ?? '');
        });
    }
    function checkedStatus(report, pin) {
        if (!pin || !['valid', 'invalid'].includes(report.status) || !digest(report.sourceSha256)
            || report.failure !== undefined || !Array.isArray(report.issues)) return 'unknown';
        for (const key of identityKeys) if (report[key] !== pin.fields[key]) return 'unknown';
        const { issues, schematron: sch, xsd } = report;
        if (xsd?.status === 'invalid') {
            return report.status === 'invalid' && sch?.status === 'not-checked' && sch.fired === 0
                && sch.stages === undefined && report.svrl === undefined && report.customLevels === undefined
                && issues.length && issues.every(i => i?.stage === 'xsd' && i.rule === 'XSD' && i.severity === 'error')
                ? 'fail' : 'unknown';
        }
        if (xsd?.status !== 'valid' || sch?.status !== report.status || !sameFields(report.customLevels, pin.customLevels)
            || !Array.isArray(sch.stages) || sch.stages.length !== pin.stages.length
            || !Number.isSafeInteger(sch.fired) || sch.fired < 1
            || issues.some(i => i?.stage !== 'schematron' || !['error', 'warning', 'info'].includes(i.severity)
                || !i.rule || !pin.stages.some(s => s.key === i.layer))
            || issues.some(i => i.severity === 'error') !== (report.status === 'invalid')) return 'unknown';
        if (!pin.stages.every((s, index) => completeStage(sch.stages[index], s, issues.filter(i => i.layer === s.key), pin))
            || sch.stages.reduce((n, stage) => n + stage.fired, 0) !== sch.fired
            || report.svrl !== (sch.stages.length === 1 ? sch.stages[0].svrl : undefined)) return 'unknown';
        return report.status === 'valid' ? 'pass' : 'fail';
    }

    function xmlStatus(result, report) {
        if (report.sourceSha256 !== result.xmlSha256) throw new Error('XML-Prüfsumme stimmt nicht mit dem JS-Bericht überein.');
        if (report.profileId !== result.profileId || result.syntax !== report.syntax) return 'unknown';
        // Parser and BT-24 failures precede scenario selection and have no
        // rule package. They are the only errors that may omit all stages.
        if (report.status === 'invalid' && !report.profileId && !report.profile && !report.scenario
            && report.xsd?.status === 'not-checked' && report.schematron?.status === 'not-checked'
            && report.schematron.fired === 0 && !report.schematron.stages && report.issues?.length === 1) {
            const issue = report.issues[0];
            if (issue?.severity === 'error' && (issue.stage === 'parse' && issue.rule === 'XML-PARSE'
                || issue.stage === 'profile' && ['PROFILE-AMBIGUOUS', 'PROFILE-MISSING'].includes(issue.rule))) return 'fail';
        }
        const pin = rulePin(result, report.release);
        if (!pin || (pin.fields.xrechnungVersion && pin.fields.profile !== result.profile)) return 'unknown';
        return checkedStatus(report, pin);
    }

    const releases = ['2.5.2', '2.6.0'];
    function currentOutcomes(result, report) {
        if (!report.versions || !result.xmlSha256 || report.sourceSha256 !== result.xmlSha256
            || report.profileId !== result.profileId || !result.profileId.startsWith('urn:cen.eu:en16931:2017')
            || !['BASIC', 'EN 16931', 'EXTENDED'].includes(result.profile)
            || Object.keys(report.versions).length !== releases.length) {
            throw new Error('Der Versionsvergleich passt nicht zum XML-Profil.');
        }
        return releases.map(release => {
            const part = report.versions[release];
            if (part?.release !== release || part.profileId !== report.profileId) {
                throw new Error('Unvollständiger oder widersprüchlicher Versionsvergleich.');
            }
            const status = xmlStatus(result, part);
            const warnings = Array.isArray(part.issues) ? part.issues.filter(issue => issue?.severity === 'warning').length : 0;
            return { release, status, warnings };
        });
    }

    function consistentComparison(report, outcomes, partial = false) {
        const first = report.versions['2.5.2'];
        if (!Array.isArray(report.issues) || report.profile !== first.profile || report.scope !== first.scope
            || report.release !== undefined || report.syntax !== undefined || report.schematron || report.xsd
            || outcomes.some(o => o.status === 'unknown' && !(partial && report.versions[o.release].status === 'not-checked'
                && Array.isArray(report.versions[o.release].issues)))) return false;
        const expected = outcomes.flatMap(({ release }) => report.versions[release].issues.map(i => ({ ...i, release })));
        return report.issues.length === expected.length && expected.every((i, index) => sameFields(report.issues[index], i));
    }

    // Only the two current editions can establish a pass. An earlier success
    // demonstrates compatibility with those rules, never the invoice's origin.
    function assessOutcomes(report, outcomes, history) {
        const historicalPasses = Object.keys(history).filter(key => history[key].status === 'valid');
        const complete = consistentComparison(report, outcomes);
        const passed = complete && outcomes.every(o => o.status === 'pass') && report.status === 'valid';
        const failed = complete && outcomes.every(o => o.status === 'fail') && report.status === 'invalid';
        const currentStatus = passed ? 'pass' : failed ? 'fail' : 'unknown';
        const different = complete && report.status === 'different' && outcomes.some(o => o.status === 'pass') && outcomes.some(o => o.status === 'fail');
        const reason = passed ? 'current-pass' : failed ? (historicalPasses.length ? 'historical-match' : 'current-fail')
            : different ? 'current-different' : 'incomplete';
        return { status: reason === 'historical-match' ? 'unknown' : currentStatus, currentStatus, historicalPasses, reason };
    }

    // The same CII BT-24 can mean a standalone European invoice or the
    // structured part of a hybrid document. Never substitute one result for
    // the other or accept an XRechnung CEN stage with national overrides.
    function europeanStatus(result, report) {
        const syntax = result.syntax || 'cii';
        if (!report || report.sourceSha256 !== result.xmlSha256 || report.profileId !== enId
            || report.syntax !== syntax) return 'unknown';
        return checkedStatus(report, rulePin(result, undefined, true));
    }

    function xmlIssues(result) {
        const report = result.xmlValidation;
        const local = Array.isArray(report?.issues) ? report.issues.filter(i => typeof i?.severity === 'string') : [];
        if (!result.en16931Assessment) return local;
        const eu = report.versions || report.release ? report.en16931 : report;
        const issues = Array.isArray(eu?.issues) && eu.sourceSha256 === result.xmlSha256
            ? eu.issues.filter(i => typeof i?.severity === 'string').map(i => ({ ...i, cenVersion: eu.cenVersion })) : [];
        if (report.versions) return [...issues, ...local];
        if (report.release) return [...issues, ...local.map(i => ({ ...i, release: report.release }))];
        return issues;
    }

    function showEuropeanCheck(result, comparison) {
        const { status, primary } = result.en16931Assessment;
        const title = `EN 16931 (${enSyntax[result.syntax || 'cii']}) · CEN ${enVersion}`;
        const detail = status === 'pass' ? 'XML-Schema und europäische Geschäftsregeln bestanden.'
            : status === 'fail' ? 'Die aktuelle europäische Prüfung meldet Fehler. Die Einzelbefunde stehen unter „Fehler und Warnungen“.'
            : 'Die europäische Prüfung ist unvollständig oder der Bericht passt nicht zur Rechnung.';
        const checks = [];
        if (primary) {
            const historicalMatch = status === 'fail' && result.xmlAssessment?.reason === 'historical-match';
            checks.push(check('xml', historicalMatch ? 'unknown' : status, title, detail));
            if (comparison) checks.push(check('ferd-comparison', 'info', 'Zusätzlicher ZUGFeRD-Vergleich', comparison.detail));
        } else {
            checks.push(comparison || check('xml', 'unknown', 'ZUGFeRD-Profilprüfung', 'Der ZUGFeRD-Bericht fehlt.'));
            checks.push(check('en16931', 'info', title, detail + ' Für das Hybridformat gilt die ZUGFeRD-Prüfung.'));
        }
        result.checks = result.checks.filter(c => !['ferd-comparison', 'en16931'].includes(c.id))
            .flatMap(c => c.id === 'xml' ? checks : [c]);
    }

    function updateXmlCheck(result) {
        const { xmlValidation: report, xmlReleases: outcomes } = result;
        const assessment = assessOutcomes(report, outcomes, result.historicalXml || {});
        result.xmlAssessment = assessment;
        const lines = [];
        if (assessment.reason === 'historical-match') {
            lines.push('XML bestanden nach ZUGFeRD ' + assessment.historicalPasses.join(', ') + '. '
                + '2.5.2 und 2.6.0 melden Fehler. Die ursprüngliche Version ist nicht belegt.');
        } else if (assessment.reason === 'current-different') {
            lines.push('Das XML besteht nur einen der beiden aktuellen Regelstände.');
        } else if (assessment.reason === 'incomplete') {
            lines.push('Mindestens eine aktuelle Prüfung ist unvollständig.');
        }
        lines.push('Die Profilkennung legt die ZUGFeRD-Unterversion nicht fest.');
        for (const { release, status } of outcomes) {
            const part = report.versions[release];
            const checks = status === 'unknown' ? 'Prüfung offen'
                : part.xsd?.status === 'invalid' ? 'XSD-Fehler, Schematron entfällt'
                : `XSD bestanden, ${part.schematron.fired} Schematron-Regeln ausgeführt`;
            const verdict = status === 'fail' ? 'Fehler · ' : status === 'pass' ? 'Bestanden · ' : '';
            lines.push(`ZUGFeRD ${release} · ${verdict}${checks}`);
        }
        const comparison = check('xml', assessment.status, 'ZUGFeRD · XSD und Schematron', lines.join('\n'));
        if (result.en16931Assessment) showEuropeanCheck(result, comparison);
        else result.checks = result.checks.map(c => c.id === 'xml' ? comparison : c);
    }

    function applyXmlReport(result, report, { includeEn16931 = false } = {}) {
        if (historicalReleases.includes(report.release)) {
            throw new Error('Historische XML-Berichte gehören ausschließlich in den separaten Vergleich.');
        }
        if (report.sourceSha256 !== result.xmlSha256) throw new Error('XML-Prüfsumme stimmt nicht mit dem JS-Bericht überein.');
        const outcomes = report.versions ? currentOutcomes(result, report) : null;
        delete result.historicalXml;
        result.checks = result.checks.filter(c => !['historical-xml', 'ferd-comparison', 'en16931'].includes(c.id));
        result.xmlValidation = report;
        delete result.en16931Assessment;
        if (result.profileId === enId && (includeEn16931 || result.syntax || report.cenVersion || 'en16931' in report)
            && !(Array.isArray(report.issues) && report.issues.some(i => i?.stage === 'profile' && i.severity === 'error'))) {
            const eu = outcomes || report.release ? report.en16931 : report;
            result.en16931Assessment = { status: europeanStatus(result, eu), primary: !result.isPdf };
        }
        delete result.xmlReleases;
        delete result.xmlAssessment;
        if (outcomes) {
            result.xmlReleases = outcomes;
            updateXmlCheck(result);
        } else if (result.en16931Assessment) {
            let comparison;
            if (['2.5.2', '2.6.0'].includes(report.release)) {
                const status = xmlStatus(result, report);
                const verdict = status === 'pass' ? 'Bestanden' : status === 'fail' ? 'Fehler' : 'Prüfung offen';
                comparison = check('xml', status, 'ZUGFeRD · XSD und Schematron', `ZUGFeRD ${report.release} · ${verdict}`);
            }
            showEuropeanCheck(result, comparison);
        } else {
            const xr = xrProfile(result.profileId, result.syntax);
            const status = xmlStatus(result, report);
            const edition = xr && status !== 'unknown' ? rulePin(result)?.fields : null;
            const detail = status === 'pass' ? `${result.profile}-Profilregeln bestanden · XSD und ${report.schematron.fired} ausgeführte Schematron-Regeln.`
                + (!edition && report.ruleset ? ' ' + report.ruleset + '.' : '')
                : report.status === 'unsupported' ? 'Dieses Profil wird angezeigt, aber von der JS-Prüfung noch nicht unterstützt.'
                : status === 'fail' ? 'Die XML-Prüfung meldet Fehler. Regelkennungen und Fundstellen stehen unter „Fehler und Warnungen“.'
                : 'Die XML-Prüfung wurde nicht vollständig abgeschlossen. Siehe Detailmeldungen.';
            const title = xr?.historical ? 'Historische XML-Prüfung mit XSD und Schematron' : 'XSD und Schematron (JavaScript)';
            const heading = edition ? `XRechnung ${edition.xrechnungRelease}${xr.suffix} · KoSIT ${edition.configurationDate}\n` : '';
            result.checks = result.checks.map(c => c.id === 'xml' ? check('xml', status, title, heading + detail) : c);
        }
        result.issues = [...pdfIssues(result.pdfValidation), ...xmlIssues(result)];
        result.engine = report.engine;
        result.checkedAt = report.checkedAt;
        return result;
    }

    const historicalReleases = Object.freeze([
        '2.0.1', '2.1', '2.1.1', '2.2', '2.3', '2.3.2', '2.3.3', '2.4', '2.5', '2.5.1',
    ]);
    const separateCenReleases = ['2.1', '2.1.1', '2.2'];

    function installedHistoricalReleases(health) {
        if (health?.historicalXml !== true) return [];
        // The original local server advertised the 2.1 pair as a single flag.
        const installed = health.historicalReleases === undefined ? ['2.1', '2.1.1'] : health.historicalReleases;
        return Array.isArray(installed) ? historicalReleases.filter(release => installed.includes(release)) : [];
    }

    const restrictedIds = ['urn:factur-x.eu:1p0:minimum', 'urn:factur-x.eu:1p0:basicwl',
        'urn:zugferd.de:2p0:minimum', 'urn:zugferd.de:2p0:basicwl'];

    function supportsHistoricalXml(report) {
        if (report?.syntax || typeof report?.profileId !== 'string') return false;
        return restrictedIds.includes(report.profileId)
            || (!!report.versions && ['BASIC', 'EN 16931', 'EXTENDED'].includes(profile(report.profileId)));
    }

    function historicalReport(result, release, report) {
        const open = message => ({
            release, status: 'not-checked', profileId: result.profileId, sourceSha256: result.xmlSha256,
            xsd: { status: 'not-checked' }, schematron: { status: 'not-checked', fired: 0 },
            issues: [{ rule: 'HISTORICAL-INCOMPLETE', severity: 'warning', message }]
        });
        if (!report) return open('Historisches Regelpaket oder Prüfergebnis nicht verfügbar.');
        if (report.release !== release || report.profileId !== result.profileId || !result.xmlSha256
            || report.sourceSha256 !== result.xmlSha256) return open('Ausgabe, Profil oder XML-Prüfsumme stimmt nicht überein.');
        if (!Array.isArray(report.issues) || report.issues.some(i => !['error', 'warning', 'info'].includes(i?.severity))) return open('Befunde unvollständig.');
        if (['not-checked', 'unsupported'].includes(report.status)) return report;
        if (report.syntax !== undefined || checkedStatus(report, rulePin(result, release)) === 'unknown') {
            return open('Regelstand, Befunde oder erforderliche Prüfstufen fehlen oder widersprechen dem Ergebnis.');
        }
        return report;
    }

    function checkedHistory(result, reports, releases) {
        return Object.fromEntries(historicalReleases.filter(key => releases.includes(key))
            .map(key => [key, historicalReport(result, key, reports?.[key])]));
    }

    // DOM-independent entry point for callers with the two current reports
    // and a map of explicitly requested historical reports from validateXml.
    function assessXmlReleases(report, reports = {}) {
        const result = { profileId: report.profileId, profile: profile(report.profileId || ''), xmlSha256: report.sourceSha256 };
        const outcomes = currentOutcomes(result, report);
        return assessOutcomes(report, outcomes, checkedHistory(result, reports, Object.keys(reports)));
    }

    function applyHistoricalXmlReports(result, reports, releases = historicalReleases) {
        result.checks = result.checks.filter(c => c.id !== 'historical-xml');
        delete result.historicalXml;
        if (!supportsHistoricalXml(result.xmlValidation)) return result;
        const history = checkedHistory(result, reports, releases);
        if (Object.keys(history).length) result.historicalXml = history;
        if (result.xmlReleases) {
            const outcomes = currentOutcomes(result, result.xmlValidation);
            if (outcomes.some((o, index) => !sameFields(o, result.xmlReleases[index]))) result.xmlReleases = outcomes;
            updateXmlCheck(result);
        }
        if (!result.historicalXml) return result;
        const labels = { valid: 'bestanden', invalid: 'Fehler', 'not-checked': 'offen', unsupported: 'nicht unterstützt' };
        const lines = ['Ein bestandener Vergleich belegt weder die ursprüngliche Version noch die damalige PDF-Einbettung.'];
        if (restrictedIds.includes(result.profileId)) {
            lines.push('Nur technische Profilprüfung. MINIMUM und BASIC-WL sind als deutsche B2B-E-Rechnung ausgeschlossen.');
        }
        for (const [release, part] of Object.entries(history)) {
            const verdict = part.status === 'valid' && part.issues.some(i => i.severity === 'warning')
                ? 'bestanden mit Warnung' : labels[part.status];
            const details = [`ZUGFeRD ${release} · ${verdict}`];
            if (part.status !== 'unsupported') details.push('XSD ' + (labels[part.xsd?.status] || 'offen'));
            if (part.status === 'unsupported') details.push('Keine Prüfung für diese Profilkennung');
            else if (part.xsd?.status === 'invalid') details.push('Schematron entfällt');
            else if (['valid', 'invalid'].includes(part.status)) {
                for (const stage of part.schematron.stages) {
                    details.push(`${stage.key === 'ferd' ? 'FeRD' : 'CEN'} ${labels[stage.status]} (${stage.fired} Regeln)`);
                }
            } else details.push('Schematron offen');
            if (result.profile === 'EN 16931' && !separateCenReleases.includes(release)) {
                if (release === '2.0.1') details.push('Originalpaket ohne zusätzliche CEN-Prüfung');
                else if (['2.5', '2.5.1'].includes(release)) details.push('FeRD-Schematron ohne separate CEN-Stufe');
                else details.push('FeRD-XSLT ohne separate CEN-Stufe');
            }
            lines.push(details.join(' · '));
            if (release === '2.5.1') {
                lines.push('ZUGFeRD 2.5.1 (Factur-X 1.09.1) ist die Korrektur vom 11.06.2026 zu ZUGFeRD 2.5.');
            }
            const issues = [...part.issues].sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error'));
            for (const issue of issues.slice(0, 5)) {
                const severity = issue.severity === 'error' ? 'Fehler' : issue.severity === 'warning' ? 'Warnung' : 'Hinweis';
                lines.push(`${severity} · ${issue.rule || 'Regel'} · ${issue.message || ''}`);
                if (issue.note) lines.push(issue.note);
            }
            if (part.issues.length > 5) lines.push(`${part.issues.length - 5} weitere Befunde im JSON-Bericht.`);
        }
        result.checks.push(check('historical-xml', 'info', 'Historischer XML-Vergleich', lines.join('\n')));
        return result;
    }

    // Keep the independent JS result authoritative in the normal viewer. Reference-only
    // extras are retained in the download, including PDF/A; they cannot turn a JS failure green.
    function applyReferenceComparison(result, response) {
        // A reference report must never inherit the local verdict.
        const { summary: localSummary, assessment, referenceValidation, ...input } = result;
        const reference = applyReport({ ...input, checks: result.checks.filter(c => c.id !== 'reference-engine'), issues: [] }, response, result.xmlSha256);
        const jsStatus = result.en16931Assessment?.primary ? result.en16931Assessment.status
            : result.xmlAssessment?.currentStatus ?? result.checks.find(c => c.id === 'xml')?.status;
        const referenceStatus = reference.checks.find(c => c.id === 'xml')?.status;
        result.referenceValidation = reference;
        result.checks.push(check('reference-engine', jsStatus === referenceStatus ? 'info' : 'unknown', 'Mustang-Entwicklungsreferenz',
            jsStatus === referenceStatus ? 'XML-Ergebnis stimmt überein. Zusätzliche Mustang-Prüfungen stehen separat im JSON-Bericht.'
                : 'XML-Ergebnisse weichen ab oder sind nicht vergleichbar. Separate Berichte im JSON-Download prüfen.'));
        return finishReference(result);
    }

    function finishReference(result) {
        if (result.assessment) {
            result.summary = summary(result);
            if (result.summary.status !== result.assessment.status) {
                result.assessment = { ...result.assessment, status: result.summary.status, reason: 'reference-incomplete' };
            }
        }
        return result;
    }

    function applyReport(result, response, xmlHash) {
        const doc = parse(response.report);
        const root = doc.documentElement;
        if (root.localName !== 'validation') throw new Error('Ungültiger Validatorbericht.');
        const xml = child(root, 'xml'), pdf = child(root, 'pdf');
        const statusOf = node => child(node, 'summary')?.getAttribute('status');
        const validXml = statusOf(xml) === 'valid';
        const engineProfile = text(at(xml, 'info', 'profile'));
        const fired = Number(text(at(xml, 'info', 'rules', 'fired')));
        const confirmed = validXml && fired > 0 && engineProfile === result.profileId;
        const replace = item => { result.checks = result.checks.map(c => c.id === item.id ? item : c); };
        replace(check('xml', confirmed ? 'pass' : statusOf(xml) === 'invalid' ? 'fail' : 'unknown',
            'XSD und Schematron', confirmed ? `${response.engine}: Profilregeln bestanden (${fired} ausgeführte Schematron-Regeln).`
                : statusOf(xml) === 'invalid' ? 'Die XML-Prüfung meldet Fehler. Details stehen im Prüfbericht.'
                : 'Kein eindeutiger vollständiger Nachweis für das angezeigte XML-Profil.'));
        if (result.isPdf) {
            // veraPDF failures may appear as warnings in Mustang. Never infer PDF/A success from the global summary.
            const pdfText = pdf?.textContent || '';
            const passed = statusOf(pdf) === 'valid' && /isCompliant=true/.test(pdfText) && /flavour=3[abu]/.test(pdfText);
            replace(check('pdf', passed ? 'pass' : pdf ? 'fail' : 'unknown', 'PDF/A-3 (veraPDF) und XMP',
                passed ? 'PDF/A-3-Prüfung und Mustang-XMP-Prüfung bestanden.' : 'PDF/A-3-Konformität nicht bestätigt. Siehe Originalbericht.'));
            replace(check('metadata', passed ? 'pass' : pdf ? 'fail' : 'unknown', 'Metadaten (Mustang-Referenz)', passed ? 'Mustang-XMP-Ergebnis bestätigt.' : 'Kein bestätigtes Mustang-XMP-Ergebnis.'));
            const attachment = response.attachments?.find(a => a.sha256 === xmlHash);
            let state = 'unknown', detail = 'Der geprüfte PDF-Anhang konnte nicht eindeutig an das angezeigte XML gebunden werden.';
            if (attachment) {
                const mimeOk = ['text/xml', 'application/xml'].includes(attachment.mime);
                const relationOk = attachment.relationship === 'Alternative';
                const sourceCase = attachment.relationship === 'Source' && result.buyerCountry && result.buyerCountry !== 'DE';
                state = !mimeOk || !attachment.associated || (!relationOk && !sourceCase) ? 'fail' : sourceCase ? 'unknown' : 'pass';
                detail = `MIME: ${attachment.mime || 'fehlt'}; AFRelationship: ${attachment.relationship || 'fehlt'}; im Dokument-AF: ${attachment.associated ? 'ja' : 'nein'}.`
                    + (sourceCase ? ' Source kann bei ausländischem Empfänger und aus XML erzeugtem PDF zulässig sein; Erzeugungsweg manuell prüfen.' : ' Für deutsche Empfänger wird Alternative erwartet.');
            }
            replace(check('embedding', state, 'XML-Einbettung (Mustang-Referenz)', detail));
        }
        result.issues = [...root.querySelectorAll('error, fatal, exception, warning, notice')].map(n => ({
            severity: n.localName, rule: n.getAttribute('id') || text(n).match(/\[ID ([^\]]+)\]/)?.[1] || n.getAttribute('type') || '',
            location: n.getAttribute('location') || n.getAttribute('part') || n.parentElement?.localName || '',
            message: text(n)
        }));
        // A fatal validator failure must never result in an overall success.
        if (statusOf(root) === 'invalid' && !result.checks.some(c => c.status === 'fail')) {
            result.checks.push(check('engine', 'fail', 'Validator-Gesamtergebnis', 'Mustang meldet die Datei als ungültig.'));
        }
        result.engine = response.engine;
        result.checkedAt = response.checkedAt;
        result.sourceSha256 = response.sourceSha256;
        result.rawReport = response.report;
        result.jarSha256 = response.jarSha256;
        return result;
    }

    // A verified pass belongs to a particular edition. No XML success from
    // another release, including a historical match, can complete this one.
    function editionXml(result, release) {
        const part = result.xmlReleases?.find(o => o.release === release);
        if (part) {
            // A genuine load failure in the other edition is local to it.
            // A contradictory summary or evidence record cannot support a pass.
            if (result.xmlAssessment?.reason === 'incomplete' && !(result.xmlValidation.status === 'not-checked'
                && result.xmlReleases.some(o => o.status === 'unknown')
                && consistentComparison(result.xmlValidation, result.xmlReleases, true))) return 'unknown';
            return part.status === 'pass' && part.warnings ? 'warning' : part.status;
        }
        const report = result.xmlValidation;
        const status = result.checks.find(c => c.id === 'xml')?.status ?? 'unknown';
        if (report?.release && report.release !== release) return 'unknown';
        if (status === 'fail') return 'fail';
        // A current KoSIT CII verdict applies to the XRECHNUNG reference
        // profile in either envelope. A single FeRD result only covers itself.
        if (report?.release !== release && xrProfile(result.profileId, result.syntax)?.version !== '3.0') return 'unknown';
        return status === 'pass' && report?.issues?.some(i => i.severity === 'warning') ? 'warning' : status;
    }

    function hybridStatus(edition, key, report) {
        if (!edition || !Array.isArray(edition.rules)) return 'unknown';
        const { rules, release } = edition;
        if (edition[key] === 'fail' || rules.some(r => r?.[key] === 'fail')) return 'fail';
        if (!verifiedPdf(report) || !['pass', 'warning'].includes(edition[key]) || !Array.isArray(report.issues)
            || !rules.every(r => r && typeof r.id === 'string')) return 'unknown';
        const waived = rules.some(r => r.compatibility);
        if (edition.strictStatus !== (waived ? 'fail' : edition.status)) return 'unknown';
        const issues = report.issues.filter(i => i?.release === release);
        const findings = rules.filter(r => ['fail', 'warning'].includes(r.status));
        if (issues.length !== findings.length || findings.some(r => !issues.some(i =>
            i.rule === r.id && i.stage === r.stage && i.severity === (r.status === 'fail' ? 'error' : 'warning')))) return 'unknown';
        // Never accept a green aggregate with absent, duplicate or unresolved
        // rules. Only -17 and -18 are content comparisons reserved for humans.
        const count = release === '2.6.0' ? 22 : 15;
        const required = new Set(Array.from({ length: count }, (_, i) => 'BR-HYBRID-' + String(i + 1).padStart(2, '0')));
        for (const id of ['BR-HYBRID-DE-01', 'BR-HYBRID-DE-02', 'BR-HYBRID-FR-01']) required.add(id);
        if (release === '2.5.2' && report.hybrid.attachments?.files?.length > 1) required.add('§ 6.4');
        for (const rule of rules) {
            if (!required.delete(rule.id)) return 'unknown';
            const state = rule[key];
            if (key === 'status' && state !== rule.strictStatus && !(report.hybrid.compatibilityMode === true
                && release === '2.6.0' && state === 'warning' && rule.strictStatus === 'fail'
                && ((rule.id === 'BR-HYBRID-11' && rule.compatibility === 'Data')
                    || (rule.id === 'BR-HYBRID-19' && rule.compatibility === 'PNG')))) return 'unknown';
            if (rule.id === 'BR-HYBRID-01') {
                if (state !== 'info') return 'unknown';
                continue;
            }
            if (['BR-HYBRID-17', 'BR-HYBRID-18'].includes(rule.id)) {
                if (state !== 'manual') return 'unknown';
                continue;
            }
            if (state === 'not-applicable' && (rule.id === 'BR-HYBRID-10' || /^BR-HYBRID-(DE|FR)-/.test(rule.id))) continue;
            if (rule.id === 'BR-HYBRID-02' && state !== 'pass') return 'unknown';
            if (state !== 'pass' && !(state === 'warning' && rule.effectiveSeverity === 'warning')) return 'unknown';
        }
        const status = rules.some(r => r[key] === 'warning') ? 'warning' : 'pass';
        return required.size || status !== edition[key] ? 'unknown' : status;
    }

    function combinedStatus(...parts) {
        if (parts.includes('fail')) return 'fail';
        if (parts.some(s => s !== 'pass' && s !== 'warning')) return 'unknown';
        return parts.includes('warning') ? 'warning' : 'pass';
    }

    function sharedPdfChecks(report) {
        if (!Array.isArray(report.checks) || report.checks.length !== 3) return false;
        return ['embedding', 'metadata', 'pdf'].every(id => {
            const checks = report.checks.filter(c => c?.id === id);
            if (checks.length !== 1) return false;
            if (checks[0].status === 'pass') return true;
            if (checks[0].status !== 'unknown' || id === 'pdf') return false;
            return releases.some(release => {
                const rules = report.hybrid.versions?.[release]?.rules;
                return Array.isArray(rules) && rules.some(r => r?.stage === id && ['fail', 'warning', 'unknown'].includes(r.status));
            });
        });
    }

    function pdfAStatus(result) {
        if (!result.isPdf) return 'not-applicable';
        const report = result.pdfValidation;
        const pdf = report?.pdfA;
        const status = pdfRow(result, 'pdf')?.status;
        if (pdf?.status === 'invalid' || status === 'fail' || pdfRow(report, 'pdf')?.status === 'fail'
            || (Array.isArray(pdf?.rules) && pdf.rules.some(r => r?.status === 'fail'))) return 'fail';
        return verifiedPdf(report) && status === 'pass' && pdfRow(report, 'pdf')?.status === 'pass'
            && report.sourceSha256 === result.sourceSha256 && report.xmlSha256 === result.xmlSha256
            ? 'pass' : 'unknown';
    }

    function pdfAssessment(result) {
        if (!result.isPdf || result.rawReport) return {};
        const report = result.pdfValidation;
        const pdfA = pdfAStatus(result);
        // Aggregated metadata/embedding rows can be open because only the
        // other edition has findings. Shared limitations still block both.
        const commonFailure = report?.status === 'invalid' || result.checks.some(c => c.id !== 'xml' && c.status === 'fail');
        const identified = pdfA === 'pass' && report?.status === 'valid' && report.hybrid?.profileId === result.profileId
            && digest(result.sourceSha256) && report.sourceSha256 === result.sourceSha256 && report.xmlSha256 === result.xmlSha256
            && sharedPdfChecks(report)
            && Array.isArray(report.issues) && report.issues.every(i => releases.includes(i?.release))
            && !result.checks.some(c => ['syntax', 'profile', 'reference'].includes(c.id) && c.status === 'unknown');
        const shared = commonFailure ? 'fail' : identified ? 'pass' : 'unknown';
        const visualReview = { status: 'manual', rules: [] };
        const technical = {};
        for (const release of releases) {
            const candidate = report?.hybrid?.versions?.[release];
            const edition = candidate?.release === release ? candidate : null;
            for (const rule of Array.isArray(edition?.rules) ? edition.rules : []) {
                if (rule?.id === 'BR-HYBRID-01' || rule?.status === 'manual') visualReview.rules.push({ ...rule, release });
            }
            const xml = editionXml(result, release);
            const hybrid = hybridStatus(edition, 'status', report);
            const strictHybrid = hybridStatus(edition, 'strictStatus', report);
            technical[release] = { release, xml, pdfA, hybrid, strictHybrid,
                status: combinedStatus(shared, xml, pdfA, hybrid),
                strictStatus: combinedStatus(shared, xml, pdfA, strictHybrid) };
        }
        return { technical, visualReview };
    }

    function summary(result) {
        const verdict = baseSummary(result, pdfAssessment(result).technical);
        if (result.pdfValidation?.hybrid?.compatibilityMode) verdict.label = 'Kompatibilitätsmodus · ' + verdict.label;
        return verdict;
    }

    function baseSummary(result, technical) {
        const xml = result.checks.find(c => c.id === 'xml')?.status;
        const historicalXr = xrProfile(result.profileId, result.syntax)?.historical;
        const european = result.en16931Assessment?.primary;
        const enLabel = european && `EN 16931 (${enSyntax[result.syntax || 'cii']})`;
        if (xml === 'fail') {
            if (european) return { label: 'XML-Prüfung fehlgeschlagen · ' + enLabel, status: 'fail' };
            if (historicalXr) return { label: 'Historische XML-Prüfung fehlgeschlagen · ' + result.profile, status: 'fail' };
            const editions = result.xmlReleases ? ' 2.5.2 und 2.6.0' : '';
            return { label: `XML-Prüfung${editions}: Regelfehler · Profil ${result.profile}`, status: 'fail' };
        }
        const pdfA = result.pdfValidation?.pdfA;
        if (pdfA?.status === 'invalid') return { label: 'PDF/A-3-Regelverstoß', status: 'fail' };
        const versions = result.pdfValidation?.hybrid?.versions || {};
        const hybrid = releases.map(release => versions[release]?.release === release ? versions[release] : undefined);
        if (hybrid.every(v => Array.isArray(v?.rules) && v.rules.some(r => r?.id === 'BR-HYBRID-02' && r.status === 'fail'))) {
            return { label: 'PDF/A-Kennung für ZUGFeRD unzulässig', status: 'fail' };
        }
        const national = result.checks.find(c => c.id === 'national');
        if (national?.status === 'fail') return { label: 'Nationale Profilregel verletzt', status: 'fail' };
        if (result.checks.some(c => c.status === 'fail')) return { label: 'Prüfung: Anforderungen nicht erfüllt', status: 'fail' };
        const historicalMatch = result.xmlAssessment?.reason === 'historical-match';
        // Never combine a historical XML pass with a current PDF verdict.
        // Independent failure of both hybrid checks remains conclusive.
        if (technical && releases.every(release => technical[release].hybrid === 'fail'
            || (!historicalMatch && technical[release].xml === 'fail'))) {
            return { label: 'Kein Regelstand besteht XML- und Hybridprüfung gemeinsam', status: 'fail' };
        }
        if (result.pdfValidation?.status === 'invalid') return { label: 'PDF-Prüfung fehlgeschlagen', status: 'fail' };
        if (historicalXr) {
            const verdict = xml === 'pass' ? 'bestanden' : 'offen';
            return { label: `Historische XML-Prüfung ${verdict} · ${result.profile}`, status: 'unknown' };
        }
        if (historicalMatch && (!european || result.en16931Assessment.status === 'fail')) {
            return { label: 'XML nur nach älteren Regeln bestanden · ursprüngliche Version offen', status: 'unknown' };
        }
        if (european) {
            if (xml !== 'pass') return { label: 'XML-Prüfung offen · ' + enLabel, status: 'unknown' };
            if (result.checks.some(c => c.status === 'unknown')) return { label: 'Konformität noch nicht bestätigt', status: 'unknown' };
            return { label: 'XML-Prüfung bestanden · ' + enLabel, status: 'pass' };
        }
        if (technical) {
            const passed = Object.values(technical).filter(v => ['pass', 'warning'].includes(v.status));
            if (passed.length && !result.checks.some(c => c.id === 'reference-engine' && c.status === 'unknown')) {
                const editions = passed.map(v => v.release).join(' und ');
                const warnings = passed.some(v => v.status === 'warning') ? ' mit Warnungen' : '';
                return { label: `Technische Prüfung bestanden${warnings} · ZUGFeRD ${editions} · Sichtprüfung ausstehend`, status: 'pass' };
            }
        }
        if (hybrid.some(v => v?.status === 'fail')) return { label: 'Hybridprüfung hängt vom Regelstand ab', status: 'unknown' };
        if (national?.status === 'unknown') return { label: 'Nationale Profilprüfung offen', status: 'unknown' };
        if (result.xmlValidation?.status === 'unsupported') return { label: `XML-Profil ${result.profile}: noch nicht unterstützt`, status: 'unknown' };
        if (result.xmlAssessment?.reason === 'current-different') return { label: 'XML-Ergebnis hängt vom Regelstand ab', status: 'unknown' };
        if (result.xmlAssessment?.reason === 'incomplete') return { label: 'XML-Versionsvergleich unvollständig', status: 'unknown' };
        if (pdfA?.status === 'unsupported') {
            return { label: `${xml === 'pass' ? 'XML bestanden · ' : ''}PDF/A-${pdfA.profile} wird noch nicht unterstützt`, status: 'unknown' };
        }
        const modern = versions['2.6.0']?.rules;
        const presentation = Array.isArray(modern) && modern.find(r => r?.id === 'BR-HYBRID-21');
        if (presentation && presentation.status !== 'pass' && xml === 'pass') {
            return { label: presentation.status === 'unknown' ? 'XML bestanden · Textdarstellung und PDF/A offen'
                : 'XML bestanden · Warnung zur Textdarstellung · PDF/A offen', status: 'unknown' };
        }
        // A standalone reference report has its own checks. In the viewer,
        // a missing or incomplete local PDF result can never inherit XML success.
        if (result.isPdf && !result.rawReport) {
            if (xml !== 'pass') return { label: 'Konformität noch nicht bestätigt', status: 'unknown' };
            if (pdfAStatus(result) !== 'pass') return { label: 'XML bestanden · PDF/A-Prüfung offen', status: 'unknown' };
            return { label: 'XML bestanden · Hybridprüfung offen', status: 'unknown' };
        }
        if (result.checks.some(c => c.status === 'unknown')) return { label: 'Konformität noch nicht bestätigt', status: 'unknown' };
        return { label: `XML-Prüfung bestanden · Profil ${result.profile}`, status: 'pass' };
    }
    async function hash(bytes) {
        const value = await crypto.subtle.digest('SHA-256', bytes);
        return [...new Uint8Array(value)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    return { decode, parse, profile, preflight, acceptSplitIdentifier, assertionRule, assertionSeverity, invoiceChecks, applyPdfReport, applyXmlReport, applyReferenceComparison, finishReference, applyReport, pdfAStatus, pdfAssessment, summary, hash,
        verifyPdfOrigin, historicalReleases, installedHistoricalReleases, supportsHistoricalXml, applyHistoricalXmlReports, assessXmlReleases };
})();

if (typeof module !== 'undefined') {
    module.exports = InvoiceValidation;
    module.exports.assessXmlReleases = InvoiceValidation.assessXmlReleases;
} else if (typeof window !== 'undefined') window.InvoiceValidation = InvoiceValidation;
