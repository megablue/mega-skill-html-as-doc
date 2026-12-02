#!/usr/bin/env node
/**
 * End-to-end test: build a fixture project, scan it, convert it with stubs,
 * and assert on both the decisions and the pages.
 *
 *   node test/selftest.mjs
 *
 * It is the acceptance test for "the HTML carries the document" and "the
 * pointer is only written after verification". Every failure prints the case
 * and exits non-zero.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { renderDocument, renderBody, renderInline, escapeHtml, DOC_CSS } from '../lib/md.mjs';
import { scanProject, isPointer } from '../lib/classify.mjs';
import { convertAll, convertEntry, pointerStub } from '../lib/docs.mjs';
import { verifyDocument, verifyEntry, describeReport } from '../lib/verify.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillRoot = path.resolve(here, '..');
const cli = path.join(skillRoot, 'scripts', 'html-docs.mjs');
const relinkCli = path.join(skillRoot, 'scripts', 'relink-html.mjs');

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
    process.stdout.write('.');
  } catch (error) {
    failures.push({ name, error });
    process.stdout.write('F');
  }
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'html-as-doc-selftest-'));
const write = (relative, content) => {
  const full = path.join(root, relative);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
};

const AGENTS = `---
title: Agent instructions
---

# Agent instructions

A real document with **bold**, *italic*, \`inline code\`, a [link](https://example.com) and a literal <angle>.

## Commands

Run this:

\`\`\`js
console.log("**not bold**", 1 < 2)
\`\`\`

## Graph

\`\`\`mermaid
graph TD
  A --> B
\`\`\`

## Table

| Name | Value |
| :--- | ---: |
| alpha | 1 |
| beta | 2 |

## Lists

- one
  - nested
- two
  - [ ] todo
  - [x] done

1. first
2. second

> A quote with \`code\`.

---

## Verbatim

\`\`\`verbatim why="exact bytes matter"
literal   spaces
\`\`\`
`;

write('README.md', '# Project\n\nRead me.\n\n```sh\nnpm test\n```\n');
write('AGENTS.md', AGENTS);
write('CLAUDE.md', '# Claude instructions\n\nRead AGENTS.md.\n');
write('docs/SPEC.md', '# Spec\n\n## Behaviour\n\nNested doc.\n');
write('notes/deep/topic.md', '# Topic\n\nDeeply nested.\n');
write('docs/features/thing.md', '# Thing\n\nFeature page markdown.\n');
write('docs/features/index.html', '<!doctype html><title>map</title>');
write('HANDOFF.md', '# Handoff\n\nSession state.\n');
write('docs/GUIDE.md', '# Guide\n\nBuild-owned.\n');
write('package.json', JSON.stringify({ scripts: { docs: 'node build-html.mjs docs/GUIDE.md' } }, null, 2));
write(
  '.github/workflows/ci.yml',
  [
    '# The commit gate from AGENTS.md, on every push and pull request.',
    'name: CI',
    'on: [push, pull_request]',
    'jobs:',
    '  check:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      # the commands AGENTS.md names, run on Node',
    '      - run: node scripts/check.mjs docs/REAL.md',
    '      - run: cp AGENTS.md.bak archive/',
    '',
  ].join('\n'),
);
write('docs/REAL.md', '# Real\n\nA genuinely build-owned document.\n');
write('STALE.md', '# Stale\n\nPage already rendered.\n');
write(path.join('STALE.html'), renderDocument('# Stale\n\nPage already rendered.\n', { sourcePath: 'STALE.md' }).html);
write('MENTIONS.md', '# Marker docs\n\nThe tool writes `<!-- html-as-doc:pointer source="X.html" -->` at the top of a stub.\n');
write('.html-as-doc.json', JSON.stringify({ skip: ['kept/'] }));
write('kept/reference.md', '# Kept\n\nAgent-facing reference stays Markdown.\n');
write('OLD.md', pointerStub({ file: path.join(root, 'OLD.md'), html: path.join(root, 'OLD.html') }));
write('OLD.html', renderDocument('# Old\n\nAlready moved.\n', { sourcePath: 'OLD.md' }).html);
write('injected/AGENTS.md', pointerStub({ file: path.join(root, 'injected/AGENTS.md'), html: path.join(root, 'injected/AGENTS.html') }));

/* ------------------------------------------------------------------ renderer */

test('inline escapes and keeps code literal', () => {
  const html = renderInline('a <b> **bold** `**not**` & done');
  assert.match(html, /&lt;b&gt;/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<code>\*\*not\*\*<\/code>/);
  assert.match(html, /&amp; done/);
});

test('escapeHtml covers the five characters', () => {
  assert.equal(escapeHtml('<&>"\''), '&lt;&amp;&gt;&quot;&#39;');
});

test('document renders front matter, title, code and mermaid', () => {
  const { html, title } = renderDocument(AGENTS, { sourcePath: 'AGENTS.md' });
  assert.equal(title, 'Agent instructions');
  assert.match(html, /<!doctype html>/);
  assert.match(html, /<pre class="code" data-lang="js"><code>console\.log/);
  assert.match(html, /<pre class="mermaid">graph TD/);
  assert.match(html, /<pre class="verbatim" data-why="exact bytes matter">/);
  assert.match(html, /<table>/);
  assert.match(html, /style="text-align:right"/);
  assert.match(html, /&lt;angle&gt;/);
  assert.match(html, /<li class="task"><input type="checkbox" disabled>/);
  assert.ok(!html.includes('\u0000'));
});

test('a wrapped bullet stays one item', () => {
  const { html } = renderBody('- first line\n  continues here\n- second\n');
  assert.equal((html.match(/<li>/g) ?? []).length, 2);
  assert.match(html, /first line\ncontinues here/);
});

test('a fence indented under a list is still code', () => {
  const { html } = renderBody('1. Run:\n\n   ```sh\n   echo hi\n   ```\n');
  assert.match(html, /<pre class="code" data-lang="sh"><code>echo hi<\/code><\/pre>/);
});

/* --------------------------------------------------------------------- scan */

const scan = scanProject(root);
const byPath = Object.fromEntries(scan.entries.map((entry) => [entry.relative, entry]));

test('scan finds every stage-able document', () => {
  assert.equal(byPath['AGENTS.md'].class, 'sibling');
  assert.equal(byPath['CLAUDE.md'].class, 'sibling');
  assert.equal(byPath['docs/SPEC.md'].class, 'convert');
  assert.equal(byPath['notes/deep/topic.md'].class, 'convert');
  assert.equal(byPath['README.md'].class, 'sibling');
  assert.equal(byPath['STALE.md'].class, 'stub');
  assert.equal(byPath['OLD.md'].class, 'skip');
  assert.equal(byPath['HANDOFF.md'].class, 'skip');
  assert.equal(byPath['docs/features/thing.md'].class, 'skip');
  assert.equal(byPath['docs/GUIDE.md'].class, 'blocked');
  assert.equal(byPath['docs/REAL.md'].class, 'blocked');
  assert.equal(byPath['AGENTS.md'].class, 'sibling', 'a comment mentioning AGENTS.md does not block it');
  assert.equal(byPath['MENTIONS.md'].class, 'convert', 'a document that mentions the marker is not a pointer');
  assert.equal(byPath['kept/reference.md'].class, 'skip', '.html-as-doc.json can keep a path as Markdown');
});

test('a build reference names its source', () => {
  assert.equal(byPath['docs/REAL.md'].reason, 'named by .github/workflows/ci.yml; converting would change a build');
});

test('scan does not classify a pointer as convertible', () => {
  assert.equal(byPath['OLD.md'].pointer, true);
});

test('a host-injected pointer is reported, not silently accepted', () => {
  assert.equal(byPath['injected/AGENTS.md'].class, 'skip');
  assert.match(byPath['injected/AGENTS.md'].reason, /host-injected.*pointer/);
});

/* ------------------------------------------------------------------ convert */

const report = convertAll(
  scan.entries.filter((entry) => ['convert', 'sibling', 'stub'].includes(entry.class)),
  { stub: true, cli: 'html-docs.mjs' },
);

test('every conversion and stub succeeded', () => {
  assert.equal(report.failed, 0, JSON.stringify(report.results.filter((r) => r.error), null, 2));
  assert.ok(report.converted >= 6);
  assert.ok(report.stubbed >= 4);
});

test('ordinary Markdown became a pointer', () => {
  assert.ok(isPointer(fs.readFileSync(path.join(root, 'docs/SPEC.md'), 'utf8')));
  assert.ok(isPointer(fs.readFileSync(path.join(root, 'notes/deep/topic.md'), 'utf8')));
});

test('host-injected instruction files keep their Markdown', () => {
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const markdown = fs.readFileSync(path.join(root, name), 'utf8');
    assert.ok(!isPointer(markdown), `${name} was stubbed`);
    assert.ok(fs.existsSync(path.join(root, name.replace(/\.md$/, '.html'))), `${name} has no HTML sibling`);
  }
});

test('pointer link is relative to the Markdown file', () => {
  assert.match(fs.readFileSync(path.join(root, 'docs/SPEC.md'), 'utf8'), /source="SPEC\.html"/);
  assert.match(fs.readFileSync(path.join(root, 'notes/deep/topic.md'), 'utf8'), /source="topic\.html"/);
});

test('README keeps its Markdown and gains a page', () => {
  assert.ok(!isPointer(fs.readFileSync(path.join(root, 'README.md'), 'utf8')));
  assert.ok(fs.existsSync(path.join(root, 'README.html')));
});

test('a docs page links the shared theme', () => {
  const html = fs.readFileSync(path.join(root, 'docs/SPEC.html'), 'utf8');
  assert.match(html, /<link rel="stylesheet" href="htmldoc\.css">/);
  assert.ok(!html.includes('<style>'), 'the sheet was also inlined');
  const theme = fs.readFileSync(path.join(root, 'docs/htmldoc.css'), 'utf8');
  assert.ok(theme.includes(DOC_CSS.split('\n')[1]), 'the theme is not the skill sheet');
});

test('a page outside a docs tree stays self-contained', () => {
  const html = fs.readFileSync(path.join(root, 'notes/deep/topic.html'), 'utf8');
  assert.match(html, /<style>/);
  assert.ok(!html.includes('htmldoc.css'));
});

test('verification catches a theme link that does not resolve', () => {
  const page = path.join(root, 'notes/deep/topic.html');
  const html = fs.readFileSync(page, 'utf8').replace('</head>', '<link rel="stylesheet" href="nope.css">\n</head>');
  const result = verifyDocument('# Topic\n\nDeeply nested.\n', html, { pagePath: page });
  assert.equal(result.ok, false);
  assert.ok(result.checks.some((check) => check.name === 'stylesheet resolves' && !check.ok));
});

test('theme --check reports a stale theme and the command refreshes it', () => {
  const theme = path.join(root, 'docs/htmldoc.css');
  const good = fs.readFileSync(theme, 'utf8');
  fs.writeFileSync(theme, good + '/* drift */\n', 'utf8');
  assert.throws(() => execFileSync(process.execPath, [cli, 'theme', root, '--check'], { encoding: 'utf8' }));
  execFileSync(process.execPath, [cli, 'theme', root], { encoding: 'utf8' });
  assert.equal(fs.readFileSync(theme, 'utf8'), good);
});

test('relink replaces a generated sheet and leaves the document byte-identical', () => {
  const legacy = path.join(root, 'docs/LEGACY.html');
  const inline = renderDocument('# Legacy\n\nOld page.\n', { sourcePath: 'docs/LEGACY.md' }).html;
  fs.writeFileSync(legacy, inline, 'utf8');
  assert.throws(() => execFileSync(process.execPath, [relinkCli, root, '--check', '--only', 'docs/LEGACY.html'], { encoding: 'utf8' }));
  execFileSync(process.execPath, [relinkCli, root, '--only', 'docs/LEGACY.html'], { encoding: 'utf8' });
  const after = fs.readFileSync(legacy, 'utf8');
  assert.match(after, /<link rel="stylesheet" href="htmldoc\.css">/);
  assert.ok(!after.includes('<style>'));
  assert.equal(after.slice(after.indexOf('</head>')), inline.slice(inline.indexOf('</head>')), 'the document moved');
});

test('relink leaves a bespoke page alone', () => {
  const bespoke = path.join(root, 'docs/mock.html');
  const custom = '<!doctype html>\n<html><head><title>Mock</title><style>body{max-width:70rem}.card{color:red}</style></head><body><p>mock</p></body></html>\n';
  fs.writeFileSync(bespoke, custom, 'utf8');
  const output = execFileSync(process.execPath, [relinkCli, root, '--only', 'docs/mock.html'], { encoding: 'utf8' });
  assert.match(output, /bespoke stylesheet/);
  assert.equal(fs.readFileSync(bespoke, 'utf8'), custom);
});

test('blocked and skipped files are untouched', () => {
  assert.match(fs.readFileSync(path.join(root, 'docs/GUIDE.md'), 'utf8'), /Build-owned/);
  assert.ok(!fs.existsSync(path.join(root, 'docs/GUIDE.html')));
  assert.match(fs.readFileSync(path.join(root, 'docs/features/thing.md'), 'utf8'), /Feature page/);
  assert.match(fs.readFileSync(path.join(root, 'HANDOFF.md'), 'utf8'), /Session state/);
  assert.match(fs.readFileSync(path.join(root, 'OLD.md'), 'utf8'), /html-as-doc:pointer/);
});

test('the page carries the document', () => {
  const html = fs.readFileSync(path.join(root, 'AGENTS.html'), 'utf8');
  assert.match(html, /<section id="commands">\n<h2>Commands<\/h2>/);
  assert.match(html, /console\.log\(&quot;\*\*not bold\*\*&quot;, 1 &lt; 2\)/);
  assert.match(html, /<td style="text-align:right">1<\/td>/);
  assert.match(html, /&lt;angle&gt;/);
});

test('every page passes verification', () => {
  for (const relative of ['AGENTS.html', 'CLAUDE.html', 'README.html', 'docs/SPEC.html', 'notes/deep/topic.html', 'STALE.html']) {
    const full = path.join(root, relative);
    const md = full.replace(/\.html$/, '.md');
    const source = isPointer(fs.readFileSync(md, 'utf8')) ? null : fs.readFileSync(md, 'utf8');
    if (source === null) continue;
    const result = verifyDocument(source, fs.readFileSync(full, 'utf8'));
    assert.ok(result.ok, `${relative}: ${describeReport(result)}`);
  }
});

test('verification catches a truncated page', () => {
  const result = verifyDocument('# A\n\n## B\n\n```js\nx()\n```\n', '<!doctype html><html><body>nothing</body></html>');
  assert.equal(result.ok, false);
});

test('a pointer is never rendered over', () => {
  const entry = byPath['OLD.md'];
  const result = convertEntry(entry, {});
  assert.equal(result.wrote, false);
  assert.match(result.error, /already a pointer/);
});

test('convert without --stub leaves an existing page\'s Markdown alone', () => {
  write('LATER.md', '# Later\n\nKeep me.\n');
  write('LATER.html', renderDocument('# Later\n\nKeep me.\n', { sourcePath: 'LATER.md' }).html);
  const entry = {
    file: path.join(root, 'LATER.md'),
    html: path.join(root, 'LATER.html'),
    relative: 'LATER.md',
    class: 'stub',
  };
  const run = convertAll([entry], { stub: false });
  assert.equal(run.stubbed, 0);
  assert.equal(run.failed, 0);
  assert.match(fs.readFileSync(entry.file, 'utf8'), /Keep me/);
});

test('convert --stub re-renders an existing page before stubbing it', () => {
  write('EDITED.md', '# Edited\n\n## Fresh\n\nThe edited paragraph.\n');
  write('EDITED.html', renderDocument('# Edited\n\n## Old\n\nStale paragraph.\n', { sourcePath: 'EDITED.md' }).html);
  const entry = {
    file: path.join(root, 'EDITED.md'),
    html: path.join(root, 'EDITED.html'),
    relative: 'EDITED.md',
    class: 'stub',
  };
  const run = convertAll([entry], { stub: true });
  assert.equal(run.failed, 0, JSON.stringify(run.results, null, 2));
  assert.ok(isPointer(fs.readFileSync(entry.file, 'utf8')));
  const html = fs.readFileSync(entry.html, 'utf8');
  assert.match(html, /The edited paragraph\./);
  assert.ok(!/Stale paragraph/.test(html), 'stale page survived the stub');
});

test('stub refuses an unverified page', () => {
  write('BROKEN.md', '# Broken\n\n## Section\n');
  write('BROKEN.html', '<!doctype html><html><title>x</title><main><p>wrong</p></main></html>');
  const entry = {
    file: path.join(root, 'BROKEN.md'),
    html: path.join(root, 'BROKEN.html'),
    relative: 'BROKEN.md',
    class: 'stub',
  };
  const result = verifyEntry(entry, {});
  assert.equal(result.ok, false);
});

/* ---------------------------------------------------------------------- CLI */

test('CLI scan --json reports the same classes', () => {
  const output = execFileSync(process.execPath, [cli, 'scan', root, '--json'], { encoding: 'utf8' });
  const parsed = JSON.parse(output);
  const classes = Object.fromEntries(parsed.entries.map((entry) => [entry.relative, entry.class]));
  assert.equal(classes['docs/GUIDE.md'], 'blocked');
  assert.equal(classes['docs/REAL.md'], 'blocked');
  assert.equal(classes['docs/features/thing.md'], 'skip');
  assert.equal(classes['AGENTS.md'], 'sibling');
  assert.equal(classes['CLAUDE.md'], 'sibling');
  assert.equal(parsed.counts.blocked, 2);
});

test('CLI --force selects a blocked entry', () => {
  const output = execFileSync(process.execPath, [cli, 'convert', root, '--dry-run', '--force', '--only', 'docs/REAL.md'], { encoding: 'utf8' });
  assert.match(output, /would render\s+docs\/REAL\.md/);
  assert.match(output, /forced past: named by \.github\/workflows\/ci\.yml/);
});

test('CLI leaves a blocked entry alone without --force', () => {
  const output = execFileSync(process.execPath, [cli, 'convert', root, '--dry-run', '--only', 'docs/REAL.md'], { encoding: 'utf8' });
  assert.match(output, /Nothing to convert/);
});

test('CLI verify exits zero on a converted project', () => {
  const output = execFileSync(process.execPath, [cli, 'verify', root, '--json', '--only', 'README.md'], { encoding: 'utf8' });
  const parsed = JSON.parse(output);
  assert.equal(parsed.failed, 0, JSON.stringify(parsed.reports.filter((r) => !r.ok), null, 2));
});

test('CLI dry-run writes nothing', () => {
  const before = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  execFileSync(process.execPath, [cli, 'convert', root, '--dry-run'], { encoding: 'utf8' });
  assert.equal(fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), before);
});

/* -------------------------------------------------------------------- result */

console.log('');
if (failures.length) {
  console.log(`\n${failures.length} failed, ${passed} passed\n`);
  for (const failure of failures) {
    console.log(`FAIL ${failure.name}`);
    console.log(`  ${failure.error?.message ?? failure.error}`);
  }
  fs.rmSync(root, { recursive: true, force: true });
  process.exit(1);
}
console.log(`\n${passed} passed (fixture: ${root})`);
fs.rmSync(root, { recursive: true, force: true });
