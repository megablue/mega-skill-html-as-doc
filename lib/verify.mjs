/**
 * Proving that a converted page actually carries the document.
 *
 * The stub is the destructive step, so it is gated on this: the page must
 * exist, be a real document, contain every heading and every code block the
 * Markdown had, carry no half-finished placeholder, and leave the source's own
 * angle brackets escaped. A check that cannot be done cheaply is reported as a
 * warning rather than silently passed.
 *
 * @module html-as-doc/verify
 */

import fs from 'node:fs';
import path from 'node:path';
import { splitFrontMatter, renderBody, renderInline, escapeHtml } from './md.mjs';

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);
const PAIRED_TAGS = ['pre', 'code', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'ul', 'ol', 'li', 'blockquote', 'section', 'strong', 'em', 'a', 'p'];

/** Every Markdown heading and code block the page is expected to reproduce. */
export function expectations(markdown) {
  const { body } = splitFrontMatter(markdown);
  const rendered = renderBody(body);
  const plain = (value) => renderInline(value).replace(/<[^>]*>/g, '');
  return {
    headings: rendered.headings.map((heading) => plain(heading.text)),
    fences: rendered.fences,
    fencePreviews: rendered.codes.map((code) => code.preview),
    hasMermaid: rendered.hasMermaid,
    title: rendered.title,
  };
}

/** Count unclosed opens for the paired tags we generate. */
function unbalancedTags(html) {
  const problems = [];
  for (const tag of PAIRED_TAGS) {
    const opens = (html.match(new RegExp(`<${tag}(?=[\\s>/])`, 'gi')) ?? []).length;
    const closes = (html.match(new RegExp(`</${tag}>`, 'gi')) ?? []).length;
    if (opens !== closes) problems.push(`<${tag}> ${opens} open / ${closes} close`);
  }
  const anyVoid = (html.match(/<[a-z][^>]*>/gi) ?? []).filter((tag) => {
    const name = /^<([a-z0-9]+)/i.exec(tag)?.[1]?.toLowerCase();
    return name && VOID_TAGS.has(name);
  });
  if (anyVoid.some((tag) => /\/>/.test(tag))) problems.push('void tag written self-closing');
  return problems;
}

/**
 * Check one rendered page against the Markdown it came from.
 *
 * @returns `{ ok, checks: [{ name, ok, detail }], warnings: [...] }`.
 */
export function verifyDocument(markdown, html, options = {}) {
  const checks = [];
  const warnings = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });
  const source = String(html ?? '');
  const expect = expectations(String(markdown ?? ''));

  add('page exists', source.length > 0, `${Buffer.byteLength(source, 'utf8')} bytes`);
  add('is a document', /^<!doctype html>/i.test(source.trimStart()), 'doctype on the first line');
  add('closes cleanly', /<\/html>\s*$/i.test(source), '</html> at the end');
  add('has a title', /<title>[^<]*<\/title>/i.test(source), options.title ?? expect.title ?? '');
  add('has a body', /<main\b[^>]*>[\s\S]*<\/main>/i.test(source), 'main content present');

  // A page that links a shared stylesheet is only a page if the link lands.
  if (options.pagePath) {
    const link = /<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"/i.exec(source)
      ?? /<link\b[^>]*href="([^"]+)"[^>]*rel="stylesheet"/i.exec(source);
    if (link && !/^[a-z][a-z0-9+.-]*:/i.test(link[1])) {
      add('stylesheet resolves', fs.existsSync(path.join(path.dirname(options.pagePath), link[1])), link[1]);
    } else if (!/<style\b/i.test(source)) {
      add('stylesheet resolves', false, 'no stylesheet link and no inline sheet');
    }
  }

  const text = source.replace(/<[^>]*>/g, '');
  const missing = expect.headings.filter((heading) => {
    const wanted = heading.trim();
    return wanted && !text.includes(wanted);
  });
  add('every heading survives', missing.length === 0, missing.length ? `missing: ${missing.slice(0, 3).join(' | ')}` : `${expect.headings.length} headings`);

  const previewBody = source.replace(/^<!doctype html>[\s\S]*?<main\b[^>]*>/i, '').replace(/<\/main>[\s\S]*$/i, '');
  const lostCode = expect.fencePreviews.filter((preview) => {
    const wanted = escapeHtml(preview).trim();
    return wanted && !previewBody.includes(wanted);
  });
  add('every code block survives', lostCode.length === 0, lostCode.length ? `missing: ${lostCode.slice(0, 2).join(' | ')}` : `${expect.fencePreviews.length} blocks`);

  const preOpens = (source.match(/<pre\b/gi) ?? []).length;
  add('code fences rendered', preOpens >= expect.fences, `${preOpens} <pre> for ${expect.fences} fences`);

  add('no placeholder left', !source.includes('\u0000'), 'inline token NUL is gone');
  add('no unrendered front matter', !/^---$/m.test(source.split('</head>')[1] ?? ''), 'front matter consumed');

  const unbalanced = unbalancedTags(source);
  add('tags balanced', unbalanced.length === 0, unbalanced.slice(0, 3).join('; '));

  if (!/&lt;[a-z]/i.test(source) && /<[a-z]+>/i.test(expect.headings.join(' '))) {
    warnings.push('a heading contained markup; confirm it rendered as intended');
  }

  if (expect.hasMermaid && !/class="mermaid"/.test(source)) {
    add('mermaid preserved', false, 'source had a mermaid fence, page has none');
  }

  return { ok: checks.every((check) => check.ok), checks, warnings };
}

/**
 * Verify a classified entry whose HTML has just been written.
 *
 * @returns the same shape as `verifyDocument`, plus `entry`.
 */
export function verifyEntry(entry, options = {}) {
  const markdown = options.markdown ?? (fs.existsSync(entry.file) ? fs.readFileSync(entry.file, 'utf8') : '');
  const html = fs.existsSync(entry.html) ? fs.readFileSync(entry.html, 'utf8') : '';
  return { entry, markdown: Buffer.byteLength(markdown, 'utf8'), ...verifyDocument(markdown, html, { ...options, pagePath: entry.html }) };
}

/** A one-line summary of a verification report. */
export function describeReport(report) {
  const failed = report.checks.filter((check) => !check.ok);
  if (!failed.length) return `ok (${report.checks.length} checks)`;
  return `failed: ${failed.map((check) => check.name).join(', ')}`;
}
