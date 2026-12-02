# The renderer

`lib/md.mjs` is the whole Markdown → HTML implementation: no dependency, no DOM,
one file. It is not CommonMark, and it does not try to be. It is the subset
documentation actually uses, plus a deliberate fence policy.

## Supported

- **Headings** `#`–`######`. Every heading gets a slug id; each `##` opens a
  `<section id="…">` that the next `#`/`##` closes. Duplicate slugs get `-1`,
  `-2`.
- **Paragraphs**, with a hard break from two trailing spaces or a trailing `\`.
- **Emphasis**: `**bold**`, `__bold__`, `*italic*`, `_italic_`, `~~strike~~`.
- **Code spans** in backticks — lifted out before escaping, so `**` inside them
  stays literal.
- **Links** `[text](url "title")`, **images** `![alt](src)`, and bare
  `http(s)://` autolinks.
- **Lists**: `-`, `*`, `+` and `1.`/`1)`, nested by indentation. `- [ ]` /
  `- [x]` becomes a disabled checkbox. Lazy continuation lines join the item.
- **Tables**: pipe rows with an alignment row (`:---`, `:---:`, `---:`) become
  `<th>`/`<td>` with inline `style="text-align:…"`. Escaped `\|` is a literal
  pipe.
- **Blockquotes** `>`, rendered recursively (lists, code and headings inside
  work).
- **Horizontal rules** `---`, `***`, `___`.
- **HTML comments** are passed through untouched.
- **Front matter**: a leading `---` block is parsed for `key: value` pairs
  (`title` selects the page title) and removed from the body.

## Fences

The info string decides:

| fence | output |
| --- | --- |
| ```` ```js ```` | `<pre class="code" data-lang="js"><code>…</code></pre>` |
| ```` ```mermaid ```` | `<pre class="mermaid">…</pre>`, plus the mermaid ESM loader |
| ```` ```verbatim why="…" ```` | `<pre class="verbatim" data-why="…">…</pre>` |
| ```` ``` ```` | `<pre class="code"><code>…</code></pre>` |

This is the one place the skill departs from the feature-map renderer, which
turns a language fence into `class="pseudo"` because a feature-map reader copies
the shape of a command, not its bytes. A converted **document** is read for the
exact command, so the language is preserved and labelled with a `::before` rule.
`mermaid` and `verbatim` are honoured the same way in both.

Four-space indented blocks are also rendered, as an unlabelled `code` block.

## Not supported

Setext headings (`===` underlines), reference-style links, footnotes,
definition lists, HTML blocks interspersed with Markdown, nested emphasis
beyond one level, and tables without a leading and trailing pipe in the header.
If a document needs one of these, add it to `renderBody` and cover it in
`test/selftest.mjs` — do not reach for a dependency.

## Security

Everything from the source is escaped once, in `renderInline` and at each block
boundary. Attribute values are built from already-escaped text, so only their
quotes are guarded; a `javascript:` URL is preserved as written rather than
laundered, so a page is only as trustworthy as the Markdown it came from. The
only script the renderer emits is the mermaid loader, and only when a document
contains a mermaid fence.

## The stylesheet

`DOC_CSS` is one string: light and dark from `prefers-color-scheme`, a 54rem
measure, a labelled code block, a warn-coloured `verbatim` block, a print rule,
and the `pseudo`, `p.status` and `.lede` rules feature-map pages rely on. Pages
share no external font and no framework.

Where those bytes go depends on the page:

| page | head |
| --- | --- |
| inside a `docs/` tree | `<link rel="stylesheet" href="htmldoc.css">` (or `../htmldoc.css` from a subdirectory) |
| outside a `docs/` tree | one inline `<style>` block, so the page is a single file |

`lib/theme.mjs` owns the file name, the depth-aware href and the exact bytes
(`themeSource()` = banner + `DOC_CSS`). `html-docs.mjs theme [root]` writes it
into every docs tree, `--check` reports drift, and `lib/verify.mjs` resolves a
page's link and fails when it does not land. `scripts/relink-html.mjs` rewrites
already-canonical pages whose `<style>` only contains selectors the theme
covers; anything with a bespoke rule is left inline and reported.

One page is still one document, one file to open. A page is no longer a single
file to *copy*: that is what `--inline` is for.

## Adding a construct

1. Add the block to `renderBody` (or the inline rule to `renderInline`) in
   `lib/md.mjs`.
2. Add a fixture line to `test/selftest.mjs` and assert on the output.
3. Run `node test/selftest.mjs` — it also re-checks the whole pipeline.
