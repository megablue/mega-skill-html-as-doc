# Conversion rules

The CLI is `scripts/html-docs.mjs`. `scan` classifies every `.md` under a root;
`convert` acts on the classes below. Nothing else writes a file.

## Classifying a file

Order matters: the first rule that matches wins, so the conservative rules are
checked before the permissive ones.

1. **The pointer marker** → `skip`. A file whose first 600 bytes contain
   `<!-- html-as-doc:pointer` is already finished. Re-converting it would
   overwrite a hand-edited page with a two-line stub, so `convert` refuses it
   without `--force`.
2. **Template** (`*.template.md`, `*.md.tmpl`, …) → `skip`. A template is not a
   document.
3. **`docs/features/**`** → `skip`. A feature map is already HTML-canonical
   (its pages sit beside `index.html`); see the conflict below.
4. **Named by a build file** → `blocked`. `package.json`, `Makefile`, `justfile`,
   `pyproject.toml`, `Taskfile.yml`, `.github/workflows/*.yml` and friends are
   read once at root, and a file whose path or base name appears in **executable**
   text is left alone. Comments are stripped first (`#`, `//`, `/* ... */`,
   `<!-- ... -->`), and a name must match as a whole path token, so
   `AGENTS.md.bak` is not a reference to `AGENTS.md`. The reason names the build
   file that matched. Renaming or shadowing a real reference would change a
   build. `--force` admits such a file only when the person explicitly asks, and
   may change the build.
5. **Static-site generator** → `blocked`. If a root marker exists (`mkdocs.yml`,
   `docusaurus.config.*`, `.vitepress/config.*`, `astro.config.*`,
   `eleventy.config.*`, `hugo.toml`, `conf.py`, `book.toml`, `_quarto.yml`,
   `antora-playbook.yml`), then Markdown under `docs/`, `content/`, `pages/`,
   `src/`, `site/`, `book/`, `handbook/` is content the generator consumes.
   `config.toml` and `_config.yml` alone are ambiguous and are **not** treated
   as a generator; `hugo.toml`/`conf.py` are explicit.
6. **Host-injected instruction files** (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`,
   `.github/copilot-instructions.md`) → `sibling`. The host reads the Markdown
   itself and injects it into the prompt; it does not follow a link to the HTML
   sibling. The Markdown stays canonical and `convert` never stubs it. If one
   is already a pointer, its reason says so: restore the Markdown from the page
   (or from git) before doing anything else.
7. **`README.md` / `index.md`** → `sibling`. GitHub, npm and many hosts render
   a README from the Markdown itself, so it stays canonical. `convert` writes
   `README.html` beside it and never stubs it.
8. **An HTML sibling already exists** → `stub`. A page was written from this
   Markdown before; `convert --stub` re-renders it, then reduces the Markdown,
   while the `stub` command verifies the page as it stands.
9. **Anything else** → `convert`.

Directories skipped entirely while walking: `node_modules`, `.git`, `dist`,
`build`, `out`, `target`, `coverage`, `vendor`, virtualenvs, caches, and the
agent-tool directories (`.opencode`, `.claude`, `.agents`, `.omo`).

### Keeping some Markdown by hand

A project can name paths that must stay Markdown in `.html-as-doc.json` at the
root:

```json
{ "skip": ["references/", "docs/adr/"] }
```

Each entry is a path or a directory prefix relative to the root. This is how an
agent-facing reference (`SKILL.md`, `references/`) or a decision log stays
readable as text.

## What `convert` does

For each `convert` and `sibling` entry, and for a `blocked` entry only when
`--force` was given:

1. Read the Markdown; refuse if it is a pointer (unless `--force`).
2. Render a full page — `<!doctype html>`, a `<title>` from front matter or the
   first `#` heading, the shared inline stylesheet, a short header naming the
   source, and a footer stating the provenance.
3. Verify the page against the Markdown **before** writing it.
4. Write the page atomically (temp file, then rename over the target).
5. Verify again from disk.

With `--stub`, and only when verification passed, the Markdown becomes the
pointer. With `--stub` a `sibling` (README or host-injected instructions) is
still never stubbed. Forcing a
`blocked` entry treats it like `convert`, including the stub, so the same
verification gate applies.

A `stub` entry is the one class with two entry points, and the difference is
deliberate. `convert --stub` **re-renders the page from the Markdown first**,
then verifies and stubs: `--stub` owns the whole pipeline, so an edit made to the
Markdown after the page was written is rendered rather than silently discarded
while the page goes stale. The `stub` command does the narrow thing — `verify`
the page as it stands and replace the Markdown only if it passes — which is right
once the HTML is the source of truth and has been edited by hand; `stub
--rerender` regenerates the page first when the Markdown is known to be newer.

## The pointer stub

```markdown
<!-- html-as-doc:pointer source="docs/SPEC.html" -->
# SPEC.md

This document lives in [`SPEC.html`](SPEC.html).

The HTML page is the **source of truth**: edit it directly. ...
```

The `source` attribute and the link are relative to the Markdown file's own
directory, so nested documents link correctly. The stub keeps the original file
name so a tool that looks for `docs/SPEC.md` still finds something, and so a
reader who opens it is told where the document went. Host-injected instruction
files never receive this stub: their Markdown is what the host reads.

## A reasonable default for a project

- `docs/SPEC.md` and other reference docs → `convert`, then stub.
- `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` → `sibling`; render the HTML, keep the
  Markdown canonical. These are injected by the host, not read by a person.
- `README.md` → `sibling`; `README.html` only.
- `HANDOFF.md` and `docs/features/**` → leave alone (below).
- Everything else with prose → `convert`.

## The feature-map conflict

The feature-map workflow writes `docs/features/*.html` and `index.html`, and it
deliberately does **not** rewrite `AGENTS.md`, `CLAUDE.md`, `HANDOFF.md`,
`README.md` or `docs/SPEC.md` links to their `.html` siblings. So:

- Leave `docs/features/**` to the feature-map plugin (`skip`). Converting a
  page there would create a second copy of a document the plugin already owns.
- Convert `docs/SPEC.md` here. Its pointer then points at `docs/SPEC.html`,
  which is the format the workflow is moving toward anyway.
- Leave `AGENTS.md` and `CLAUDE.md` as Markdown: they are host-injected, so the
  Markdown is the document and the HTML is only a rendered copy.
- `HANDOFF.md` is session state that tooling reads and rewrites; leave it as
  Markdown.
