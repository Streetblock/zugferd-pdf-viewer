import { invoiceTextMarkers } from './hybrid-validation.mjs';
import { openPdfDocument } from './pdfa-validation.mjs';

// Factur-X 1.10 §2.2 and Annex 4.g. These are local evidence thresholds,
// not format requirements. Lack of a marker never establishes a violation.
const MAX_PAGES = 100;
const MAX_OPERATORS = 250_000;
const MAX_CHARS = 1_000_000;
const SMALL_IMAGE_SHARE = 0.05;
const LARGE_IMAGE_SHARE = 0.5;
const identity = [1, 0, 0, 1, 0, 0];
const area = box => box ? (box[2] - box[0]) * (box[3] - box[1]) : 0;
const normalize = value => value.normalize('NFKC').replace(/\s+/gu, ' ').trim().replaceAll('−', '-');
const axisAligned = ([a, b, c, d]) => (b === 0 && c === 0 || a === 0 && d === 0) && a * d !== b * c;

// PDF.js emits moveTo, three lineTo operations and an optional closePath.
// A bounding box alone says nothing about holes or empty clipping paths.
function rectangle(path) {
    if (!path || !(path.length === 12 || path.length === 13 && path[12] === 4)) return false;
    const [move, x, y, line1, x1, y1, line2, x2, y2, line3, x3, y3] = path;
    return move === 0 && line1 === 1 && line2 === 1 && line3 === 1 && x !== x2 && y !== y2 &&
        (x === x1 && y1 === y2 && x2 === x3 && y3 === y || y === y1 && x1 === x2 && y2 === y3 && x3 === x);
}

function amountForms(value) {
    // Decimal-string operations only. Never round a different XML amount into a match.
    const match = /^([+-]?)(\d{1,32})(?:\.(\d{1,32}))?$/.exec(value?.trim() || '');
    if (!match) return [];
    const [, sign, whole, fraction = ''] = match;
    const integer = whole.replace(/^0+(?=\d)/, '');
    const decimals = fraction.replace(/0+$/, '').padEnd(2, '0');
    const forms = new Set();
    for (const [separator, group] of [[',', '.'], ['.', ',']]) {
        for (const digits of [integer, integer.replace(/\B(?=(\d{3})+(?!\d))/g, group)]) {
            forms.add((sign === '-' ? '-' : '') + digits + separator + decimals);
        }
    }
    return [...forms];
}

function hasAmount(text, value) {
    for (const form of amountForms(value)) {
        for (let at = text.indexOf(form); at >= 0; at = text.indexOf(form, at + 1)) {
            const before = text[at - 1] || '', after = text[at + form.length] || '';
            if (/[\d-]/.test(before) || /[.,]/.test(before) && /\d/.test(text[at - 2])) continue;
            if (before === ' ' && text[at - 2] === '-') continue;
            if (!/\d/.test(after)) return true;
        }
    }
    return false;
}

function matches(runs, markers) {
    const text = normalize(runs.join(' '));
    const number = normalize(markers['BT-1'] || '');
    const found = [];
    if (number && number.length <= 256) {
        const part = /[\p{L}\p{N}_\/-]/u;
        for (let at = text.indexOf(number); at >= 0; at = text.indexOf(number, at + 1)) {
            if (part.test(text[at - 1] || '') || part.test(text[at + number.length] || '')) continue;
            found.push('BT-1');
            break;
        }
    }
    for (const key of ['BT-112', 'BT-115']) {
        if (hasAmount(text, markers[key])) found.push(key);
    }
    return found;
}

function inspectPage({ OPS: op, Util }, page, list, markers, budget) {
    const { fnArray, argsArray } = list;
    budget.ops -= fnArray.length;
    if (budget.ops < 0 || !fnArray.length || fnArray.length !== argsArray.length || !(area(page.view) > 0)) {
        throw new Error('Incomplete page');
    }
    const result = { number: page.pageNumber, textRuns: 0, hiddenRuns: 0, images: 0, matches: [],
        largeImage: false, mixed: false, uncertain: false };
    const runs = [], stack = [];
    let state = { ctm: identity, clip: page.view, size: 0, scale: 1, mode: 0, rise: 0, leading: 0,
        fill: '#000000', stroke: '#000000', ca: 1, CA: 1, charSpace: 0, wordSpace: 0 };
    let line = identity, advance = 0, pendingClip = false, imageShare = 0;
    function clipped(box) {
        const bounds = [Infinity, Infinity, -Infinity, -Infinity];
        Util.axialAlignedBoundingBox(box, state.ctm, bounds);
        if (!bounds.every(Number.isFinite)) throw new Error('Invalid bounds');
        return state.clip && Util.intersect(state.clip, bounds);
    }
    function move(x, y) {
        line = Util.transform(line, [1, 0, 0, 1, x, y]);
        advance = 0;
    }
    function show(glyphs) {
        if (state.uncertainClip) result.uncertain = true;
        const { mode, ca, CA, fill, stroke, scale, size, rise, clip } = state;
        const ink = mode & 3;
        const paintsFill = (ink === 0 || ink === 2) && ca > 0 && fill;
        const paintsStroke = (ink === 1 || ink === 2) && CA > 0 && stroke;
        const matrix = Util.transform(state.ctm, line);
        const paints = size && scale && (paintsFill || paintsStroke) && area(clip)
            && matrix[0] * matrix[3] !== matrix[1] * matrix[2];
        let run = '', hidden = false;
        for (const glyph of glyphs) {
            if (--budget.chars < 0) throw new Error('Glyph limit');
            if (typeof glyph === 'number') {
                advance -= glyph * size * scale / 1000;
                continue;
            }
            const value = glyph.unicode || '';
            budget.chars -= value.length;
            if (budget.chars < 0) throw new Error('Text limit');
            const origin = [advance, rise];
            Util.applyTransform(origin, matrix);
            const [x, y] = origin;
            if (!paints || x < clip[0] || x > clip[2] || y < clip[1] || y > clip[3]) {
                hidden ||= !!value.trim();
            } else if ((!paintsFill || fill === '#ffffff') && (!paintsStroke || stroke === '#ffffff')
                || !Number.isFinite(x + y) || !value || glyph.isInFont === false && value.trim()) {
                result.uncertain = true;
            } else {
                run += value;
            }
            advance += (glyph.width * size / 1000 + state.charSpace + (glyph.isSpace ? state.wordSpace : 0)) * scale;
        }
        if (hidden) result.hiddenRuns++;
        if (run.trim()) runs.push(run);
    }

    for (let i = 0; i < fnArray.length; i++) {
        const fn = fnArray[i], args = argsArray[i];
        switch (fn) {
            case op.save:
            case op.paintFormXObjectBegin:
                if (stack.length >= 100) throw new Error('Graphics state limit');
                stack.push(state);
                state = { ...state };
                if (fn === op.paintFormXObjectBegin) {
                    if (args[0]) state.ctm = Util.transform(state.ctm, args[0]);
                    if (args[1]) {
                        state.uncertainClip ||= !axisAligned(state.ctm);
                        state.clip = clipped(args[1]);
                    }
                }
                break;
            case op.restore:
            case op.paintFormXObjectEnd:
                if (!stack.length) throw new Error('Unbalanced graphics state');
                state = stack.pop();
                break;
            case op.transform: state.ctm = Util.transform(state.ctm, args); break;
            case op.clip:
            case op.eoClip: pendingClip = true; break;
            case op.constructPath:
                if (pendingClip) {
                    state.uncertainClip ||= !axisAligned(state.ctm) || !rectangle(args[1]?.[0]);
                    state.clip = clipped(args[2]);
                    pendingClip = false;
                }
                if (runs.length && args[2] && [op.fill, op.eoFill, op.fillStroke, op.eoFillStroke].includes(args[0])
                    && area(clipped(args[2])) / area(page.view) >= LARGE_IMAGE_SHARE) result.uncertain = true;
                break;
            case op.setFillRGBColor: state.fill = args[0]; break;
            case op.setStrokeRGBColor: state.stroke = args[0]; break;
            case op.setFillTransparent: state.fill = null; break;
            case op.setStrokeTransparent: state.stroke = null; break;
            case op.setGState:
                for (const [key, value] of args[0]) {
                    if (key === 'ca' || key === 'CA') state[key] = value;
                    if (key === 'Font') state.size = value[1];
                    if (key === 'SMask' && value || key === 'BM' && value !== 'source-over') result.uncertain = true;
                }
                break;
            case op.beginText: line = identity; advance = 0; break;
            case op.setFont: state.size = args[1]; break;
            case op.setHScale: state.scale = args[0] / 100; break;
            case op.setCharSpacing: state.charSpace = args[0]; break;
            case op.setWordSpacing: state.wordSpace = args[0]; break;
            case op.setTextRenderingMode:
                state.mode = args[0];
                if (state.mode >= 4) result.uncertain = true; // text clipping path
                break;
            case op.setTextRise: state.rise = args[0]; break;
            case op.setTextMatrix: line = args[0]; advance = 0; break;
            case op.setLeading: state.leading = args[0]; break;
            case op.setLeadingMoveText: state.leading = -args[1]; move(...args); break;
            case op.moveText: move(...args); break;
            case op.nextLine: move(0, -state.leading); break;
            case op.showText: show(args[0]); break;
            case op.paintImageXObject:
            case op.paintInlineImageXObject: {
                if (state.uncertainClip || !axisAligned(state.ctm)) result.uncertain = true;
                const share = area(clipped([0, 0, 1, 1])) / area(page.view);
                if (share > 0 && state.ca > 0) {
                    result.images++;
                    imageShare += share;
                    result.largeImage ||= share >= LARGE_IMAGE_SHARE;
                }
                break;
            }
            case op.beginMarkedContentProps:
                if (args[0] === 'OC') result.uncertain = true;
                break;
            case op.beginGroup:
            case op.setFillColorN:
            case op.setStrokeColorN:
            case op.paintImageMaskXObject:
            case op.paintImageMaskXObjectGroup:
            case op.paintImageMaskXObjectRepeat:
            case op.paintSolidColorImageMask:
            case op.paintInlineImageXObjectGroup:
            case op.paintImageXObjectRepeat:
                result.uncertain = true;
                break;
        }
    }
    if (stack.length || pendingClip) throw new Error('Incomplete graphics state');
    result.textRuns = runs.length;
    result.matches = matches(runs, markers);
    result.mixed = imageShare > SMALL_IMAGE_SHARE;
    return result;
}

export async function inspectInvoiceText(pdfjs, source, doc, parser, content) {
    const pages = [];
    let pageCount = null;
    const result = (satisfied, message) => ({ satisfied, message, pageCount, pages });
    const incomplete = () => result(null, 'Die Seiteninhalte konnten nicht zuverlässig und vollständig ausgewertet werden.');
    const checks = content?.checks;
    if (parser?.recoveryMode || parser?.xrefSectionsComplete !== true || !checks?.length
        // The separate JPEG 2000 scope checks do not describe text extraction.
        || checks.some(c => c.status === 'unknown' && !/^6\.2\.8\.3-[1-5]$/.test(c.id)
            || c.status === 'fail' && ['6.2.2-1', '6.2.2-2'].includes(c.id))) {
        return incomplete();
    }
    try {
        const markers = invoiceTextMarkers(doc);
        const budget = { ops: MAX_OPERATORS, chars: MAX_CHARS };
        // Isolate strict rendering from the tolerant attachment and PDF/A inspection.
        // Text extraction alone would also return unpainted OCR overlays.
        const task = openPdfDocument(pdfjs, source.slice(), { stopAtErrors: true, maxImageSize: 16_000_000 });
        try {
            const pdf = await task.promise;
            pageCount = pdf.numPages;
            if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > MAX_PAGES) return incomplete();
            for (let i = 1; i <= pageCount; i++) {
                const page = await pdf.getPage(i);
                try {
                    const list = await page.getOperatorList({ intent: 'display', annotationMode: pdfjs.AnnotationMode.DISABLE });
                    pages.push(inspectPage(pdfjs, page, list, markers, budget));
                } finally { page.cleanup(); }
            }
        } finally { await task.destroy(); }
    } catch {
        return incomplete();
    }
    if (pages.some(p => p.uncertain)) return result(null, 'Die Sichtbarkeit der Seiteninhalte ist nicht eindeutig feststellbar.');
    if (pages.every(p => !p.textRuns && p.largeImage)) {
        return result(false, 'Alle Seiten enthalten großflächige Rasterbilder ohne erkennbaren gezeichneten Text. Unsichtbarer OCR-Text genügt nicht.');
    }
    if (pages.some(p => p.mixed || !p.textRuns)) {
        return result(null, 'Mindestens eine Seite enthält größere Bildflächen oder keinen nachweisbaren Text. Bitte prüfen Sie die Darstellung.');
    }
    const fields = new Set(pages.flatMap(p => p.matches));
    if (fields.has('BT-1') && (fields.has('BT-112') || fields.has('BT-115'))) {
        return result(true, 'Rechnungsnummer und mindestens ein Gesamt- oder Zahlbetrag sind als gezeichneter PDF-Text erkennbar.');
    }
    return result(null, 'Die Textdarstellung lässt sich anhand von Rechnungsnummer und Beträgen nicht sicher zuordnen.');
}
