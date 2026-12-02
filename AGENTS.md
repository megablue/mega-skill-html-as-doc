# Working on html-as-doc

A zero-dependency Node skill that converts Markdown documentation to styled
HTML pages and reduces the Markdown to a verified pointer.

## Commands

```bash
node test/selftest.mjs                     # the acceptance test; run before every change
node scripts/html-docs.mjs scan .           # what this repo would convert
node scripts/html-docs.mjs verify .         # pages against their Markdown
node scripts/html-docs.mjs theme . --check  # every docs/htmldoc.css is current
node scripts/relink-html.mjs . --check      # no relinkable page is still inline
```

There is no build, no package.json and no dependency. Node's standard library
is the whole toolchain.

## Hard rules

1. **Never render over a pointer.** A Markdown file whose first line is
   `<!-- html-as-doc:pointer` has a canonical HTML sibling; `convert` refuses it
   without `--force`. Remove that guard and a stub will overwrite a hand-edited
   page.
2. **Verify gates the stub.** `convert --stub` writes the page, verifies it, and
   only then replaces the Markdown. If verification fails the Markdown stays.
3. **Re-render before stubbing an existing page.** `convert --stub` on a
   Markdown whose page already exists re-renders from that Markdown, then
   verifies, then stubs. Skipping the re-render stubs a stale page and loses the
   Markdown edit that would have fixed it. `stub` is the narrow path (verify the
   page as it stands, then stub) and `stub --rerender` makes it regenerate first.
   Pinned by `convert --stub re-renders an existing page before stubbing it` in
   `test/selftest.mjs`.
4. **Host-injected instruction files stay Markdown.** `AGENTS.md` (OpenCode),
   `CLAUDE.md` (Claude Code), `GEMINI.md` and `.github/copilot-instructions.md`
   are read from the `.md` file and injected into the prompt; the host does not
   follow a link to the HTML sibling. `scan` classifies them as `sibling`: render
   the HTML page, keep the Markdown canonical, never stub it.
5. **`README.md` stays Markdown.** A host renders it; the tool only writes a
   `README.html` sibling.
6. **`SKILL.md` and `references/**` stay Markdown.** They are read by the agent,
   not by a person, and `.html-as-doc.json` keeps them out of `scan`.
7. **`docs/features/**` belongs to the feature-map workflow.** Do not convert
   those pages. Relinking their stylesheet — `scripts/relink-html.mjs` — is not
   a conversion, and is the post-step after the feature map regenerates a page.

## The renderer

`lib/md.mjs` is the only renderer and it has no dependency. When adding a
construct, add it there, cover it in `test/selftest.mjs`, and update
`references/renderer.md`. Do not reach for a Markdown library: the fence policy
(`class="code"` with a `data-lang` label, plus `mermaid` and `verbatim`) and the
escaping rules are the product.

## Style

Match the surrounding code: short modules, JSDoc on exports, comments that say
why rather than what, and no dependency when twenty lines will do.

## Documentation format

`docs/SPEC.html` is a document; `docs/SPEC.md` is a pointer. Host-injected
instructions are the opposite: `AGENTS.md` and `CLAUDE.md` are the source of
truth. `CLAUDE.html` is a rendered copy; `AGENTS.html` is not kept. Edit the
Markdown, run
`node scripts/html-docs.mjs convert . --only CLAUDE.md --only README.md`, then
`node scripts/html-docs.mjs verify .`.
