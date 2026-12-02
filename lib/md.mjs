/**
 * A small, dependency-free Markdown -> HTML renderer for documentation.
 *
 * It is deliberately not a complete CommonMark implementation. It covers the
 * constructs documentation actually uses — headings, paragraphs, lists
 * (nested, ordered, task), tables, blockquotes, fenced and indented code,
 * horizontal rules, links, images and the usual inline emphasis — and it makes
 * one deliberate choice the feature-map renderer does not: a fenced block keeps
 * its language, as `<pre class="code" data-lang="…">`, because a document is
 * read for its exact commands, not for a shape an agent will paraphrase.
 *
 * `mermaid` and `verbatim` are the two special info strings; every other
 * language is a code block.
 *
 * @module html-as-doc/md
 */

/** Escape the five characters that must not reach the output as markup. */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escape a value that will sit inside a double-quoted attribute. */
function attr(value) {
  return String(value ?? '').replace(/"/g, '&quot;');
}

/** A heading id: lowercase, alphanumerics and single dashes. */
export function slugify(value) {
  const slug = String(value ?? '')
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'section';
}

/**
 * The stylesheet every page is built from.
 *
 * A page in a `docs/` tree links it as `htmldoc.css` (see `lib/theme.mjs`);
 * a page outside one carries these bytes inline, because there is no theme
 * directory to share. Light and dark come from `prefers-color-scheme`; no
 * script and no external font are required to read a page. The `pseudo` and
 * `status`/lede rules are here for feature-map pages that move onto the theme.
 */
export const DOC_CSS = `:root{color-scheme:light dark;--fg:#1d2433;--muted:#5b6475;--bg:#fff;--panel:#f7f9fc;--line:#d8dee9;--accent:#0b6e99;--code:#f4f6fa;--warn:#8a5a00}
@media (prefers-color-scheme:dark){:root{--fg:#e6eaf2;--muted:#9aa4b8;--bg:#11151c;--panel:#161c25;--line:#2b3342;--accent:#6cc4e8;--code:#1a202a;--warn:#e0b25c}}
*{box-sizing:border-box}
body{margin:0 auto;max-width:54rem;padding:2.5rem 1.25rem 5rem;background:var(--bg);color:var(--fg);font:16px/1.65 system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-text-size-adjust:100%}
main{display:block}
h1,h2,h3,h4{line-height:1.25;margin:2.2rem 0 .8rem;scroll-margin-top:1rem}
section{scroll-margin-top:1rem}
h1{font-size:1.95rem;border-bottom:2px solid var(--line);padding-bottom:.45rem;margin-top:0}
h2{font-size:1.4rem;border-bottom:1px solid var(--line);padding-bottom:.3rem}
h3{font-size:1.12rem}
h4{font-size:1rem;color:var(--muted)}
p,ul,ol,table,pre,blockquote{margin:.8rem 0}
a{color:var(--accent);text-decoration-thickness:.06em;text-underline-offset:.15em}
a:hover{text-decoration-style:dotted}
code{background:var(--code);padding:.12em .34em;border-radius:.25rem;font:0.9em/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
pre{position:relative;background:var(--code);border:1px solid var(--line);border-radius:.45rem;padding:.85rem 1rem;overflow:auto}
pre code{background:none;padding:0;font-size:.875rem;line-height:1.55}
pre.code[data-lang]::before{content:attr(data-lang);position:absolute;top:0;right:0;padding:.15rem .5rem;border-left:1px solid var(--line);border-bottom:1px solid var(--line);border-radius:0 .45rem 0 .45rem;background:var(--panel);color:var(--muted);font:600 .68rem/1.4 ui-monospace,monospace;text-transform:lowercase;letter-spacing:.03em}
pre.verbatim{border-left:4px solid var(--warn)}
pre.verbatim::before{content:"verbatim — " attr(data-why);display:block;color:var(--warn);font:600 .76rem/1.4 ui-monospace,monospace;margin-bottom:.5rem;white-space:pre-wrap}
pre.mermaid{background:var(--bg);border:1px dashed var(--line)}
pre.pseudo{border-left:4px solid var(--accent)}
table{border-collapse:collapse;width:100%;display:block;overflow:auto}
th,td{border:1px solid var(--line);padding:.45rem .7rem;text-align:left;vertical-align:top}
th{background:var(--code);font-weight:600}
blockquote{margin-left:0;padding:.1rem 0 .1rem 1rem;border-left:3px solid var(--line);color:var(--muted)}
blockquote>:first-child{margin-top:0}
blockquote>:last-child{margin-bottom:0}
hr{border:0;border-top:1px solid var(--line);margin:2.4rem 0}
ul,ol{padding-left:1.6rem}
li{margin:.25rem 0}
li>ul,li>ol{margin:.25rem 0}
li.task{list-style:none;margin-left:-1.35rem}
li.task input{margin-right:.5rem}
img{max-width:100%;height:auto}
.lede,p.status{color:var(--muted)}
p.status{font-size:.92rem}
.doc-header{color:var(--muted);font-size:.82rem;margin-bottom:2rem;display:flex;flex-wrap:wrap;gap:.4rem .75rem;align-items:baseline}
.doc-header .doc-kicker{margin:0}
.doc-header code{font-size:.95em}
.doc-footer{margin-top:3.5rem;padding-top:1rem;border-top:1px solid var(--line);color:var(--muted);font-size:.8rem}
.doc-footer p{margin:.25rem 0}
.skip-link{position:absolute;left:-999px}
.skip-link:focus{left:1rem;top:1rem;background:var(--panel);padding:.5rem;border-radius:.3rem;z-index:9}
@media print{:root{--bg:#fff;--fg:#000}body{max-width:none;padding:0}.doc-header,.doc-footer{color:#444}pre,table,blockquote{break-inside:avoid}}`;

const MERMAID_LOADER = `<script type="module">
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs'
mermaid.initialize({ startOnLoad: true, theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'neutral' })
</script>`;

/* ------------------------------------------------------------------ inline */

/**
 * Render inline markup inside one line or paragraph cell.
 *
 * Code spans are lifted out first so that `**` inside them stays literal, then
 * the text is escaped once, then block-level inline rules run, then the code
 * spans come back escaped. Attribute values are therefore already
 * entity-escaped and only need their quotes guarded.
 */
export function renderInline(value) {
  const codes = [];
  let text = String(value ?? '');
  text = text.replace(/(`+)([\s\S]*?)\1/g, (_match, _tick, body) => {
    const index = codes.push(String(body).replace(/^ (.*) $/, '$1')) - 1;
    return `\u0000${index}\u0000`;
  });
  text = escapeHtml(text);
  text = text.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (_m, alt, src, title) =>
      `<img src="${attr(src)}" alt="${attr(alt)}"${title ? ` title="${attr(title)}"` : ''}>`,
  );
  text = text.replace(
    /\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g,
    (_m, label, href, title) =>
      `<a href="${attr(href)}"${title ? ` title="${attr(title)}"` : ''}>${label}</a>`,
  );
  text = text.replace(
    /(^|[\s(>])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g,
    (_m, lead, url) => `${lead}<a href="${attr(url)}">${url}</a>`,
  );
  text = text.replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([\s\S]+?)__/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*\w])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/(^|[^_\w])_([^_\n]+?)_(?!_)/g, '$1<em>$2</em>');
  text = text.replace(/~~([\s\S]+?)~~/g, '<del>$1</del>');
  text = text.replace(/\u0000(\d+)\u0000/g, (_m, index) => `<code>${escapeHtml(codes[Number(index)])}</code>`);
  return text;
}

/* ------------------------------------------------------------------- blocks */

/** Split a line into table cells, honouring a leading/trailing pipe. */
function splitRow(line) {
  const trimmed = String(line).trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const char = trimmed[i];
    if (char === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
      continue;
    }
    if (char === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

const isTableRule = (line) => /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && /-/.test(line) && line.includes('|');

/** Render a table from its raw row lines. */
function renderTable(rows) {
  const head = splitRow(rows[0]);
  const align = splitRow(rows[1]).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return left ? 'left' : '';
  });
  const style = (index) => (align[index] ? ` style="text-align:${align[index]}"` : '');
  const body = rows.slice(2);
  const out = ['<table>', '<thead>', '<tr>'];
  head.forEach((cell, index) => out.push(`<th${style(index)}>${renderInline(cell)}</th>`));
  out.push('</tr>', '</thead>');
  if (body.length) {
    out.push('<tbody>');
    for (const row of body) {
      out.push('<tr>');
      const cells = splitRow(row);
      for (let index = 0; index < head.length; index += 1) {
        out.push(`<td${style(index)}>${renderInline(cells[index] ?? '')}</td>`);
      }
      out.push('</tr>');
    }
    out.push('</tbody>');
  }
  out.push('</table>');
  return out.join('\n');
}

const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;

/** Parse one list item's marker, depth and text. */
function parseItem(line) {
  const match = LIST_ITEM.exec(line);
  if (!match) return null;
  const indent = match[1].replace(/\t/g, '    ').length;
  const ordered = /\d/.test(match[2]);
  return { indent, ordered, text: match[3] };
}

/** Render a run of list lines into nested `ul`/`ol`, with task checkboxes. */
function renderList(lines) {
  const blocks = [];
  const frames = [];
  const newItem = (text) => ({ text, children: [] });

  for (const line of lines) {
    if (!line.trim()) continue;
    const parsed = parseItem(line);
    if (!parsed) {
      if (frames.length) frames[frames.length - 1].item.text += `\n${line.trim()}`;
      continue;
    }
    while (frames.length && parsed.indent < frames[frames.length - 1].indent) frames.pop();
    const kind = parsed.ordered ? 'ol' : 'ul';
    if (!frames.length) {
      const node = { kind, items: [] };
      blocks.push(node);
      frames.push({ indent: parsed.indent, list: node, item: null });
    }
    let frame = frames[frames.length - 1];
    if (parsed.indent > frame.indent && frame.item) {
      const node = { kind, items: [] };
      frame.item.children.push(node);
      frames.push({ indent: parsed.indent, list: node, item: null });
      frame = frames[frames.length - 1];
    } else if (frame.list.kind !== kind) {
      const node = { kind, items: [] };
      if (frames.length === 1) blocks.push(node);
      else frames[frames.length - 2].item.children.push(node);
      frames[frames.length - 1] = { indent: parsed.indent, list: node, item: null };
      frame = frames[frames.length - 1];
    }
    frame.item = newItem(parsed.text);
    frame.list.items.push(frame.item);
    frame.indent = parsed.indent;
  }

  const renderNode = (node) => {
    const out = [`<${node.kind}>`];
    for (const item of node.items) {
      const task = /^\[([ xX])\][ \t]+([\s\S]*)$/.exec(item.text);
      const checked = task && task[1].toLowerCase() === 'x' ? ' checked' : '';
      const content = task
        ? `<input type="checkbox" disabled${checked}> ${renderInline(task[2].trim())}`
        : renderInline(item.text);
      out.push(`<li${task ? ' class="task"' : ''}>${content}`);
      for (const child of item.children) out.push(renderNode(child));
      out.push('</li>');
    }
    out.push(`</${node.kind}>`);
    return out.join('\n');
  };
  return blocks.map(renderNode).join('\n');
}

/**
 * Split leading YAML front matter from the body.
 *
 * @returns `{ meta, body }` where `meta` holds the simple `key: value` pairs.
 */
export function splitFrontMatter(markdown) {
  const text = String(markdown ?? '').replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/.exec(text);
  if (!match) return { meta: {}, body: text };
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (pair) meta[pair[1]] = pair[2].replace(/^["']|["']$/g, '').trim();
  }
  return { meta, body: text.slice(match[0].length) };
}

/**
 * Render a Markdown body to HTML (no document wrapper).
 *
 * @param markdown - the body text, front matter already removed.
 * @returns `{ html, headings, codes, hasMermaid, title }`.
 */
export function renderBody(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const headings = [];
  const codes = [];
  let hasMermaid = false;
  let fenceCount = 0;
  let title = '';
  let paragraph = [];
  let listLines = [];
  let quoteLines = [];
  let tableLines = [];
  let fence = null;
  let fenceInfo = '';
  let fenceIndent = 0;
  let fenceBody = [];
  let openSection = false;
  const usedSlugs = new Map();

  const uniqueSlug = (text) => {
    const base = slugify(text);
    const seen = usedSlugs.get(base) ?? 0;
    usedSlugs.set(base, seen + 1);
    return seen ? `${base}-${seen}` : base;
  };

  const flushParagraph = () => {
    if (!paragraph.length) return;
    const joined = paragraph.join('\n');
    const html = joined
      .split('\n')
      .map((line) => renderInline(line.replace(/^[ \t]+/, '').replace(/(?: {2,}|\\)$/, '\u0001')))
      .join('\n')
      .replace(/\u0001\n/g, '<br>\n')
      .replace(/\u0001/g, '<br>');
    out.push(`<p>${html}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!listLines.length) return;
    out.push(renderList(listLines));
    listLines = [];
  };
  const flushTable = () => {
    if (!tableLines.length) return;
    out.push(renderTable(tableLines));
    tableLines = [];
  };
  const flushQuote = () => {
    if (!quoteLines.length) return;
    const inner = renderBody(quoteLines.join('\n'));
    out.push(`<blockquote>\n${inner.html}\n</blockquote>`);
    quoteLines = [];
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
    flushTable();
    flushQuote();
  };
  const closeSection = () => {
    if (openSection) {
      out.push('</section>');
      openSection = false;
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fenceStart = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/.exec(line);
    if (fence) {
      if (fenceStart && fenceStart[2][0] === fence[0] && fenceStart[2].length >= fence.length && !fenceStart[3].trim()) {
        const source = fenceBody
          .map((entry) => entry.replace(new RegExp(`^ {0,${fenceIndent}}`), ''))
          .join('\n')
          .replace(/\s+$/, '');
        const words = fenceInfo.trim().split(/\s+/).filter(Boolean);
        const kind = (words[0] ?? '').toLowerCase();
        if (kind === 'mermaid') {
          hasMermaid = true;
          out.push(`<pre class="mermaid">${escapeHtml(source)}</pre>`);
        } else if (kind === 'verbatim') {
          const why = /why\s*=\s*"([^"]*)"/.exec(fenceInfo)?.[1] ?? '';
          const reason = why || 'TODO: why must these bytes be exact?';
          out.push(`<pre class="verbatim" data-why="${attr(reason)}">${escapeHtml(source)}</pre>`);
        } else {
          const info = words.join(' ');
          codes.push({ lang: kind || '', preview: source.split('\n')[0] ?? '' });
          out.push(
            `<pre class="code"${info ? ` data-lang="${attr(info)}"` : ''}><code>${escapeHtml(source)}</code></pre>`,
          );
        }
        fence = null;
        fenceInfo = '';
        fenceBody = [];
        continue;
      }
      fenceBody.push(line);
      continue;
    }
    if (fenceStart) {
      flushAll();
      fence = fenceStart[2];
      fenceIndent = fenceStart[1].length;
      fenceInfo = fenceStart[3] ?? '';
      fenceBody = [];
      fenceCount += 1;
      continue;
    }
    if (!line.trim()) {
      flushAll();
      continue;
    }
    // An indented line inside a list continues the item above it (a wrapped
    // bullet), or opens a nested list; either way the list parser owns it.
    if (listLines.length && /^[ \t]+\S/.test(line) && !/^\s*?>/.test(line)) {
      listLines.push(line);
      continue;
    }
    if (/^<!--[\s\S]*-->\s*$/.test(line.trim())) {
      flushAll();
      out.push(line.trim());
      continue;
    }
    const heading = /^(#{1,6})[ \t]+(.*)$/.exec(line);
    if (heading) {
      flushAll();
      const level = heading[1].length;
      const text = heading[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
      headings.push({ level, text });
      if (!title && level === 1) title = text;
      if (level <= 2) closeSection();
      const id = uniqueSlug(text);
      if (level === 2) {
        out.push(`<section id="${attr(id)}">`);
        openSection = true;
        out.push(`<h2>${renderInline(text)}</h2>`);
      } else {
        out.push(`<h${level} id="${attr(id)}">${renderInline(text)}</h${level}>`);
      }
      continue;
    }
    if (/^\s*>/.test(line)) {
      flushParagraph();
      flushList();
      flushTable();
      quoteLines.push(line.replace(/^\s*>[ \t]?/, ''));
      continue;
    }
    flushQuote();
    if (/^( {4}|\t)/.test(line) && !parseItem(line)) {
      const block = [];
      while (index < lines.length && (/^( {4}|\t)/.test(lines[index]) || !lines[index].trim())) {
        block.push(lines[index].replace(/^( {4}|\t)/, ''));
        index += 1;
      }
      index -= 1;
      flushAll();
      const source = block.join('\n').replace(/\s+$/, '');
      out.push(`<pre class="code"><code>${escapeHtml(source)}</code></pre>`);
      continue;
    }
    if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) {
      flushAll();
      out.push('<hr>');
      continue;
    }
    if (line.includes('|') && tableLines.length === 1 && isTableRule(line)) {
      tableLines.push(line);
      continue;
    }
    if (line.includes('|') && /^\s*\|.*\|\s*$/.test(line)) {
      if (!tableLines.length) {
        flushParagraph();
        flushList();
      }
      tableLines.push(line);
      continue;
    }
    flushTable();
    if (parseItem(line)) {
      flushParagraph();
      listLines.push(line);
      continue;
    }
    if (listLines.length) {
      // A non-indented continuation after a list ends it.
      flushList();
    }
    paragraph.push(line);
  }
  flushAll();
  closeSection();
  if (fence) {
    // An unterminated fence is still content; render what we have.
    const source = fenceBody.join('\n').replace(/\s+$/, '');
    out.push(`<pre class="code"><code>${escapeHtml(source)}</code></pre>`);
  }
  return { html: out.join('\n'), headings, codes, hasMermaid, fences: fenceCount, title };
}

/**
 * Render a whole Markdown document to an HTML page.
 *
 * @param markdown - the Markdown source.
 * @param options - `{ sourcePath, title, markdownCanonical, cssHref }`;
 *   `sourcePath` is shown in the header and in the footer provenance line,
 *   `markdownCanonical` says the Markdown stays the source after rendering,
 *   and `cssHref` links a shared `htmldoc.css` instead of inlining the sheet.
 * @returns `{ html, title, headings, codes, hasMermaid, meta, body }`.
 */
export function renderDocument(markdown, options = {}) {
  const { meta, body } = splitFrontMatter(markdown);
  const rendered = renderBody(body);
  const title = options.title || meta.title || rendered.title || options.fallbackTitle || 'Document';
  const source = options.sourcePath ?? '';
  const stylesheet = options.cssHref
    ? `<link rel="stylesheet" href="${attr(options.cssHref)}">`
    : `<style>\n${DOC_CSS}\n</style>`;
  const header = source
    ? `<header class="doc-header">\n<p class="doc-kicker">Rendered from <code>${escapeHtml(source)}</code></p>\n</header>`
    : '';
  const footer = `<footer class="doc-footer">\n<p>Generated by <code>html-as-doc</code> from <code>${escapeHtml(source || 'Markdown source')}</code>.</p>\n${
    source
      ? options.markdownCanonical
        ? `<p>The Markdown file is canonical; this HTML page is a rendered copy. Edit the Markdown and re-render with <code>html-docs.mjs convert</code>.</p>`
        : `<p>The Markdown file is a pointer; this HTML page is the source of truth. Edit it directly and re-run <code>html-docs.mjs verify</code>.</p>`
      : ''
  }\n</footer>`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="generator" content="html-as-doc">
${source ? `<meta name="doc-source" content="${attr(source)}">\n` : ''}${stylesheet}
</head>
<body>
<a class="skip-link" href="#content">Skip to content</a>
${header}
<main id="content">
${rendered.html}
</main>
${footer}
${rendered.hasMermaid ? MERMAID_LOADER : ''}
</body>
</html>
`;
  return { html, title, headings: rendered.headings, codes: rendered.codes, hasMermaid: rendered.hasMermaid, meta, body };
}
