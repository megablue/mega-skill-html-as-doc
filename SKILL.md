---
name: html-as-doc
description: Convert a project's Markdown documentation into styled, self-contained HTML pages and reduce the Markdown to a verified pointer stub, so HTML becomes the default doc format. Use when the user asks to make docs HTML, convert .md docs to .html, render Markdown documentation as web pages, replace Markdown docs with pointers, or scan a project for Markdown worth converting. Also use when a doc must stay readable in a browser and a stub must keep old paths working.
---

# html-as-doc

Markdown is fine until a person has to read it. This skill renders a project's
documentation as real HTML pages — one file per document, no build step, no
dependency, readable in a browser and on a phone — and then reduces the
Markdown to a small pointer so there is exactly one source of truth per
document.

It ships one CLI, `scripts/html-docs.mjs`, and one rule that matters:

> **A page is written first, verified second, and only then may its Markdown be
> replaced. HTML is the source of truth after that.**

## When to use it

- "Make the docs HTML", "convert these `.md` files", "render the docs as web pages".
- "Turn `SPEC.md` and other reference docs into HTML and leave a pointer."
- "Which Markdown in this project should become HTML?" → `scan`.
- A project where `docs/` is read in a browser and Markdown is the only format.

Do **not** use it to convert Markdown that a generator consumes (MkDocs,
Docusaurus, VitePress, Hugo, Sphinx, Jekyll, Eleventy, Astro). `scan` detects
those and reports them as `blocked`; that classification does not convert unless
you force it explicitly, because a generator would stop seeing its source.

**Host-injected instruction files are the exception.** OpenCode loads
`AGENTS.md`, Claude Code loads `CLAUDE.md`, the Gemini CLI loads `GEMINI.md`, and
GitHub Copilot loads `.github/copilot-instructions.md`. The host reads the
Markdown itself and injects it into the prompt; it does not follow a link to an
HTML sibling. A pointer stub there would leave the agent with a file that only
says "read `AGENTS.html`", so `scan` classes those files as `sibling`: render
the HTML for people, keep the Markdown canonical, and never stub it.

## The workflow

```bash
S=<skill>/scripts/html-docs.mjs

node "$S" scan  [root]                 # what is here, and what may be done
node "$S" convert [root] --dry-run     # show the plan
node "$S" convert [root] --stub        # render, verify, then stub the Markdown
node "$S" verify [root]                # re-check every page against its source
node "$S" theme [root]                 # write docs/htmldoc.css into each docs tree
node "$S" theme [root] --check         # fail when a copy has drifted
```

On Windows, `<skill>` is `C:\Users\<you>\.config\opencode\skills\html-as-doc`;
elsewhere `~/.config/opencode/skills/html-as-doc`. Quoting the path is enough.

`convert` without `--stub` renders pages and leaves the Markdown intact. That is
the safe first pass: look at one page, then run `--stub` to finish. A second
`convert --stub` picks up documents whose page already exists, **re-renders the
page from the Markdown**, and only then stubs it, so an edit made to the Markdown
between runs is not silently discarded. The `stub` command is the narrow one: it
verifies the page as it stands and replaces the Markdown, with `--rerender` to
regenerate first.

## The shared theme

A page under a `docs/` tree does not carry its stylesheet. `convert` writes
`docs/htmldoc.css` once and every page links it — `htmldoc.css` from the tree
root, `../htmldoc.css` from `docs/features/` — so a page is its document plus a
header and a footer. The bytes live in `lib/md.mjs` (`DOC_CSS`) and
`lib/theme.mjs` owns the file and the relative link.

- `theme [root]` writes or refreshes one `htmldoc.css` per docs tree;
  `theme --check` exits non-zero when a copy is stale or missing. Run it in CI,
  or after editing the skill, so four projects do not drift into four themes.
- `--inline` keeps a page self-contained (no `htmldoc.css`); use it for a page
  that must survive being copied or emailed on its own. Pages outside a `docs/`
  tree, such as `README.html`, stay inline automatically.
- `scripts/relink-html.mjs` migrates pages that are already canonical (their
  Markdown is a pointer, so they cannot be re-rendered). It replaces a
  `<style>` block only when every selector in it belongs to the shared theme,
  leaves everything from `</head>` onward byte-identical, and reports bespoke
  pages instead of flattening them. `--check` fails while a relinkable page is
  still inline.

Feature-map pages (`docs/features/**`) take the same link. They are generated
by another tool, so after it regenerates a page, run `relink-html.mjs` again.

## What `scan` decides

| class | meaning | action |
| --- | --- | --- |
| `convert` | a normal document, no HTML sibling yet | render, then stub |
| `stub` | an HTML sibling already exists | `convert --stub` re-renders then stubs; `stub` verifies then stubs |
| `sibling` | `README.md` / `index.md` and host-injected `AGENTS.md` / `CLAUDE.md` / `GEMINI.md` | render the HTML sibling, **keep** the Markdown canonical |
| `skip` | already a pointer, a template, or a `docs/features/` page | leave it |
| `blocked` | a static-site generator or executable build text names it | leave it alone; `--force` is the explicit override |

The reasoning behind each class, and the one conflict to watch for (a project
using the feature-map workflow), is in `references/conversion-rules.md`.

A project that must keep some Markdown readable as text lists it in
`.html-as-doc.json` at the root — `{ "skip": ["references/"] }` — and `scan`
reports those as `skip`.

## The pointer stub

`--stub` replaces the Markdown with:

```markdown
<!-- html-as-doc:pointer source="docs/SPEC.html" -->
# SPEC.md

This document lives in [`SPEC.html`](SPEC.html).
...
```

A host-injected instruction file never takes this path: its Markdown is
canonical, and the HTML beside it is a rendered copy.

Two things follow from that, and both are deliberate:

- **Edit the HTML, not the Markdown.** The stub says so.
- **Never convert a pointer.** `convert` refuses a file carrying the marker
  unless `--force` is given; rendering a stub over its own page would replace a
  hand-edited document with a two-line page. The marker is the guard.

## Verification is the gate

`verify` checks a page against the Markdown it came from: the doctype and
closing tag, a title and a `<main>`, every heading and every code block present,
one `<pre>` per fence, balanced tags, and no leftover inline placeholder. It is
the same check `convert --stub` runs before it touches the Markdown, so a page
that fails verification is left as Markdown and reported.

When a page links a stylesheet, `verify` also resolves the link from the page
and fails if the file is missing, so a moved `docs/` tree cannot ship a page
that renders unstyled.

Run `verify` after editing an HTML page by hand — it is how a page is shown to
still carry the document.

## Files

- `scripts/html-docs.mjs` — the CLI (`scan`, `convert`, `verify`, `stub`, `theme`).
- `scripts/relink-html.mjs` — move canonical pages onto `htmldoc.css`.
- `lib/md.mjs` — the Markdown → HTML renderer and `DOC_CSS`.
- `lib/theme.mjs` — the shared `htmldoc.css` and its relative link.
- `lib/atomic.mjs` — the temp-file-and-rename write.
- `lib/classify.mjs` — finding Markdown and deciding what may be done with it.
- `lib/docs.mjs` — render, stub, and the theme on convert.
- `lib/verify.mjs` — the checks that gate the stub.
- `scripts/install.mjs` — copy the skill to a skills directory.
- `test/selftest.mjs` — an end-to-end run against a generated fixture project.
- `references/conversion-rules.md` — classification and stub rules in full.
- `references/renderer.md` — what the renderer supports, and its limits.
