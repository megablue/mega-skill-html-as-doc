# CLAUDE.md

Project instructions for Claude-based agents working in this repository.

The canonical instructions live in **`AGENTS.md`**. Read it before changing the
skill, and keep `AGENTS.md` as the document: the host injects the Markdown, so
there is no `AGENTS.html` to edit.

## In short

- The skill is a zero-dependency Node CLI: `lib/` plus `scripts/html-docs.mjs`.
- Run `node test/selftest.mjs` before claiming a change works.
- Never render over a pointer; never stub a Markdown whose page failed
  verification; leave `README.md`, `AGENTS.md`, `CLAUDE.md`, `SKILL.md`,
  `references/**` and `docs/features/**` as they are.
- Documentation in this project is HTML, except host-injected instructions:
  `.md` files beside a page are pointers, but `AGENTS.md` and `CLAUDE.md` are
  the canonical instructions.
