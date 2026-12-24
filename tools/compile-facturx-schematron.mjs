// Build-time adapter for the pinned Factur-X 1.09 ISO Schematron subset.
// The distributed XSLTs omit the 11 June correction. Compile the .sch itself,
// preserving rule order, XPath 2.0, flags, text and the local document() URI.
import assert from 'node:assert/strict';

const ns = 'http://purl.oclc.org/dsdl/schematron';
const xml = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
    .replaceAll('\r', '&#13;').replaceAll('\n', '&#10;').replaceAll('\t', '&#9;');
// Attributes on literal SVRL elements are XSLT attribute value templates.
const literal = value => xml(value).replaceAll('{', '{{').replaceAll('}', '}}');

function check(node, kind, attributes = []) {
    assert.equal(node.namespaceURI, ns);
    assert.equal(node.localName, kind);
    assert.deepEqual(node.getAttributeNames().sort(), [...attributes].sort());
    for (const name of attributes) assert.ok(node.getAttribute(name));
}

function assertions(rule, prefix) {
    return [...rule.children].map((node, index) => {
        assert.equal(node.children.length, 0);
        const kind = node.localName;
        if (kind === 'let') {
            check(node, kind, ['name', 'value']);
            return '<xsl:variable name="' + xml(node.getAttribute('name')) + '" select="' + xml(node.getAttribute('value')) + '"/>';
        }
        assert.ok(kind === 'assert' || kind === 'report');
        const flag = node.getAttribute('flag');
        check(node, kind, flag ? ['test', 'flag'] : ['test']);
        const test = node.getAttribute('test');
        const text = node.textContent.trim();
        // These files have no @id. Prefer a named business rule, and identify
        // anonymous checks by their original pattern, rule and child position.
        const id = text.match(/^\[([^\]]+)\]/)?.[1] || prefix + '-' + (index + 1);
        const tag = kind === 'assert' ? 'failed-assert' : 'successful-report';
        const issue = '<svrl:' + tag + ' id="' + literal(id) + '" location="{path(.)}" test="' + literal(test) + '"'
            + (flag ? ' flag="' + literal(flag) + '"' : '') + '><svrl:text><xsl:text>' + xml(text || test)
            + '</xsl:text></svrl:text></svrl:' + tag + '>';
        return kind === 'assert'
            ? '<xsl:choose><xsl:when test="' + xml(test) + '"/><xsl:otherwise>' + issue + '</xsl:otherwise></xsl:choose>'
            : '<xsl:if test="' + xml(test) + '">' + issue + '</xsl:if>';
    }).join('\n');
}

export function facturXStylesheet(schema) {
    check(schema, 'schema', ['xmlns', 'queryBinding', 'schemaVersion']);
    assert.equal(schema.getAttribute('queryBinding'), 'xslt2');
    assert.equal(schema.getAttribute('schemaVersion'), 'iso');
    const namespaces = [], passes = [], templates = [];
    for (const part of schema.children) {
        if (part.localName === 'title') { check(part, 'title'); continue; }
        if (part.localName === 'ns') {
            check(part, 'ns', ['prefix', 'uri']);
            const prefix = part.getAttribute('prefix');
            assert.match(prefix, /^(rsm|ram|qdt|udt)$/);
            namespaces.push('xmlns:' + prefix + '="' + xml(part.getAttribute('uri')) + '"');
            continue;
        }
        check(part, 'pattern');
        const mode = 'P' + (passes.length + 1);
        passes.push('<xsl:apply-templates select="/*" mode="' + mode + '"/>');
        // One independent pass per pattern. If multiple rules in the same
        // pattern match a node, only the first one applies (ISO Schematron).
        for (const [index, rule] of [...part.children].entries()) {
            check(rule, 'rule', ['context']);
            const context = rule.getAttribute('context');
            assert.ok(context.startsWith('/'));
            templates.push('<xsl:template mode="' + mode + '" match="' + xml(context) + '" priority="'
                + (part.children.length - index) + '"><svrl:fired-rule context="' + literal(context) + '"/>'
                + assertions(rule, 'FeRD-' + mode + '-R' + (index + 1))
                + '<xsl:apply-templates select="*" mode="#current"/></xsl:template>');
        }
    }
    assert.equal(namespaces.length, 4);
    assert.ok(templates.length);
    return '<xsl:stylesheet version="3.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" '
        + 'xmlns:svrl="http://purl.oclc.org/dsdl/svrl" xmlns:xs="http://www.w3.org/2001/XMLSchema" '
        + namespaces.join(' ') + ' exclude-result-prefixes="#all">'
        + '<xsl:template match="/"><svrl:schematron-output>' + passes.join('')
        + '</svrl:schematron-output></xsl:template>'
        + '<xsl:template mode="#all" match="*" priority="-1"><xsl:apply-templates select="*" mode="#current"/></xsl:template>'
        + templates.join('\n') + '</xsl:stylesheet>';
}
