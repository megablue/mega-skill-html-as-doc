/**
 * The two operations that touch disk: render a page, and reduce its Markdown
 * to a pointer.
 *
 * The rule that shapes this module: the HTML is written first, verified second,
 * and only then may the Markdown be replaced. Nothing else in the tool
 * overwrites a file, and a Markdown file that is already a pointer is never
 * rendered over — that would turn a stub back into a full document and lose the
 * edited HTML.
 *
 * @module html-as-doc/docs
 */

import path from 'node:path';
import { renderDocument } from './md.mjs';
import { isPointer, POINTER_MARKER, readText } from './classify.mjs';
import { verifyDocument, describeReport } from './verify.mjs';
import { writeAtomic } from './atomic.mjs';
import { themeDirFor, themeHref, ensureTheme } from './theme.mjs';

export { writeAtomic };

/** The relative link from a Markdown file to its HTML sibling. */
function siblingLink(entry) {
  return path.relative(path.dirname(entry.file), entry.html).split(path.sep).join('/');
}

/**
 * The Markdown left behind after a page is written.
 *
 * It keeps the original file name so tools that look for `docs/SPEC.md` still
 * find something, and it states plainly that the HTML is the source of truth so
 * a later reader does not edit the wrong file. Host-injected instruction files
 * (`AGENTS.md`, `CLAUDE.md`) never take this path: their Markdown is canonical.
 */
export function pointerStub(entry, options = {}) {
  const link = siblingLink(entry);
  const name = path.basename(entry.file);
  const cli = options.cli ?? 'html-docs.mjs';
  return `${POINTER_MARKER} source="${link}" -->
# ${name}

This document lives in [\`${link}\`](${link}).

The HTML page is the **source of truth**: edit it directly. This Markdown file is
kept only so tools that look for \`${name}\` still find it, and so the move is
discoverable.

- Read: [\`${link}\`](${link})
- Re-check the whole project: \`node ${cli} scan\`
`;
}

/**
 * Render one entry's Markdown into its HTML sibling.
 *
 * @param entry - a classified entry.
 * @param options - `{ force, verify }`.
 * @returns `{ entry, wrote, report, html }`.
 */
export function convertEntry(entry, options = {}) {
  const markdown = readText(entry.file);
  if (!markdown) return { entry, wrote: false, error: 'missing or empty Markdown', report: null };
  if (isPointer(markdown) && !options.force) {
    return { entry, wrote: false, error: 'Markdown is already a pointer; use --force to render it anyway', report: null };
  }
  // A docs/ tree shares one htmldoc.css; `--inline` keeps a page self-contained.
  const themeDir = options.inline ? null : themeDirFor(entry.html);
  if (themeDir) ensureTheme(themeDir);
  const cssHref = themeDir ? themeHref(entry.html, themeDir) : '';
  const rendered = renderDocument(markdown, {
    sourcePath: entry.relative,
    fallbackTitle: path.basename(entry.file).replace(/\.md$/i, ''),
    markdownCanonical: entry.class === 'sibling',
    cssHref,
  });
  const pageContext = { title: rendered.title, pagePath: entry.html };
  const report = verifyDocument(markdown, rendered.html, pageContext);
  if (!report.ok && !options.force) {
    return { entry, wrote: false, error: `verification failed before writing: ${describeReport(report)}`, report, html: rendered.html };
  }
  writeAtomic(entry.html, rendered.html);
  const after = verifyDocument(markdown, readText(entry.html), pageContext);
  return { entry, wrote: true, report: after, html: rendered.html, rendered, cssHref };
}

/**
 * Verify a page that already exists, and optionally replace the Markdown.
 *
 * @param entry - a classified entry (`class: 'stub'`).
 * @param options - `{ rerender }` to regenerate the page before verifying.
 */
export function finishEntry(entry, options = {}) {
  const markdown = readText(entry.file);
  if (!markdown) return { entry, stubbed: false, error: 'missing or empty Markdown', report: null };
  if (options.rerender) {
    const converted = convertEntry({ ...entry, class: 'convert' }, { force: true, inline: options.inline });
    if (!converted.report?.ok) return { entry, stubbed: false, error: converted.error ?? 're-render failed', report: converted.report };
  }
  const html = readText(entry.html);
  const report = verifyDocument(markdown, html, {});
  if (!report.ok) return { entry, stubbed: false, error: `page does not match its Markdown: ${describeReport(report)}`, report };
  if (!options.stub) return { entry, stubbed: false, report, wrote: false };
  writeAtomic(entry.file, pointerStub(entry, options));
  return { entry, stubbed: true, report, wrote: true };
}

/**
 * Run `convert` (and, when asked, `stub`) across a selection of entries.
 *
 * @returns `{ results, converted, stubbed, failed }`.
 */
export function convertAll(entries, options = {}) {
  const results = [];
  let converted = 0;
  let stubbed = 0;
  let failed = 0;
  for (const entry of entries) {
    const convertible = entry.class === 'convert'
      || entry.class === 'sibling'
      || (entry.class === 'blocked' && options.force);
    if (convertible) {
      const result = convertEntry(entry, options);
      if (result.wrote) converted += 1;
      else failed += 1;
      results.push({ action: 'convert', ...result });
      // A sibling's Markdown (README, host-injected instructions) stays canonical.
      if (result.wrote && options.stub && (entry.class === 'convert' || entry.class === 'blocked')) {
        const stub = finishEntry(entry, { stub: true, cli: options.cli });
        if (stub.stubbed) stubbed += 1;
        else {
          failed += 1;
          results.push({ action: 'stub', ...stub });
        }
        continue;
      }
      if (result.wrote && options.stub && entry.class === 'sibling') {
        results.push({ action: 'stub', entry, stubbed: false, skipped: 'Markdown stays canonical' });
      }
      continue;
    }
    if (entry.class === 'stub') {
      // `convert --stub` owns the whole pipeline: re-render from the Markdown
      // first, verify, and only then stub. Without the re-render a stale page
      // survives while the source that would have fixed it is replaced by a
      // pointer. The `stub` command still verifies the existing page and does
      // not re-render.
      const result = finishEntry(entry, {
        stub: options.stub,
        rerender: options.rerender || options.stub,
        cli: options.cli,
      });
      if (result.stubbed) {
        stubbed += 1;
        results.push({ action: 'stub', ...result });
      } else if (result.error) {
        failed += 1;
        results.push({ action: 'stub', ...result });
      } else {
        results.push({ action: 'ready', ...result, skipped: 'page verified; run with --stub to replace the Markdown' });
      }
    }
  }
  return { results, converted, stubbed, failed };
}

/** A compact, human-readable table row for one entry. */
export function describeEntry(entry) {
  const pad = (value, width) => String(value).padEnd(width).slice(0, width);
  return `${pad(entry.class, 8)} ${pad(entry.relative, 46)} ${entry.reason}`;
}
