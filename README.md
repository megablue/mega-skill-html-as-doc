# html-as-doc

Turn a project's Markdown documentation into styled, self-contained HTML pages
— then reduce the Markdown to a pointer, so there is one source of truth per
document.

No build step, no dependency, no server. A page in a `docs/` tree links one
shared `htmldoc.css` beside it — so a theme change is one file, not a re-render
of every page — and a page outside a docs tree stays a single file you can open
from disk.

```html
<!-- before --> docs/SPEC.md       (prose)
<!-- after  --> docs/SPEC.html     (the document)
                 docs/SPEC.md      (a two-line pointer to it)
```

Host-injected instruction files (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) are the
exception: the host reads the Markdown itself, so their Markdown stays canonical
and the HTML is only a rendered copy.

## Install

```bash
node scripts/install.mjs            # ~/.config/opencode/skills/html-as-doc
node scripts/install.mjs --target <dir> --force
```

OpenCode discovers the skill from `~/.config/opencode/skills/<id>/SKILL.md`; the
id is the directory name, so keep it `html-as-doc`.

## Use

```bash
S=<skill>/scripts/html-docs.mjs

node "$S" scan                      # what is here, and what may be done
node "$S" convert . --dry-run       # show the plan
node "$S" convert . --stub          # render, verify, then stub the Markdown
node "$S" verify .                  # re-check pages against their source
node "$S" theme .                   # write docs/htmldoc.css into each docs tree
node "$S" theme . --check           # fail when a copy has drifted

node scripts/relink-html.mjs .      # move canonical pages onto htmldoc.css
```

`convert` without `--stub` is the safe first pass: pages are written and the
Markdown is untouched. Look at one page, then re-run with `--stub`.

## What it will not do

- Convert Markdown a static-site generator owns (MkDocs, Docusaurus, VitePress,
  Hugo, Sphinx, Jekyll, Eleventy, Astro), or a file a build script names.
- Stub `README.md`, which GitHub renders from Markdown.
- Stub `AGENTS.md`, `CLAUDE.md` or another host-injected instruction file; the
  host injects the Markdown, and a pointer would hide the instructions.
- Render over a pointer, or stub a Markdown whose page failed verification.
- Touch `docs/features/**` — that is the feature-map workflow's page set.

## Layout

| path | what it is |
| --- | --- |
| `SKILL.md` | the skill the agent loads |
| `lib/md.mjs` | Markdown → HTML renderer and `DOC_CSS` |
| `lib/theme.mjs` | the shared `htmldoc.css` and its relative link |
| `lib/atomic.mjs` | the temp-file-and-rename write |
| `lib/classify.mjs` | finding Markdown and deciding what may be done with it |
| `lib/docs.mjs` | render, stub, and the theme on convert |
| `lib/verify.mjs` | the checks that gate the stub |
| `scripts/html-docs.mjs` | the CLI |
| `scripts/relink-html.mjs` | move canonical pages onto `htmldoc.css` |
| `scripts/install.mjs` | copy the skill into a skills directory |
| `test/selftest.mjs` | end-to-end test over a generated fixture |

## Test

```bash
node test/selftest.mjs
```

It builds a project with every class of document, runs the whole pipeline, and
asserts that each page carries its document and each pointer was earned.

## Documentation format

This project follows its own rule: prose documents are HTML, and the Markdown
next to them is a pointer. See `docs/SPEC.html`. `README.md` stays Markdown
because a host renders it, and `AGENTS.md` / `CLAUDE.md` stay Markdown because
the host injects them and never follows a link to an HTML copy. `CLAUDE.html`
is kept as a rendered copy; there is no `AGENTS.html`.
