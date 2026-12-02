#!/usr/bin/env node
/**
 * Move already-canonical pages onto the shared theme.
 *
 * A converted page is the source of truth, so it cannot be re-rendered from
 * Markdown — its Markdown is a pointer. Relinking is therefore surgery on the
 * `<head>`: a generated `<style>` block is replaced by one `<link>`, and
 * nothing from `</head>` onward may move. Anything that does not look
 * generated (a hand-written mockup, a page with bespoke layout CSS) is left
 * alone and reported.
 *
 * Usage:
 *   relink-html.mjs [root] [--dry-run] [--check] [--only <fragment>]
 *
 * @module html-as-doc/relink
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { IGNORED_DIRS } from '../lib/classify.mjs';
import { DOC_CSS } from '../lib/md.mjs';
import { themeDirFor, themeHref, ensureTheme, THEME_FILE } from '../lib/theme.mjs';
import { writeAtomic } from '../lib/atomic.mjs';

const USAGE = `relink-html — swap generated <style> blocks for docs/htmldoc.css

  relink-html.mjs [root] [--dry-run] [--check] [--only <fragment>]

Options
  --dry-run         report what would change; write nothing
  --check           fail when a relinkable page still carries its sheet inline
  --only <fragment> restrict to paths containing this fragment
  --help            this text
`;

/**
 * The selectors a stylesheet defines, flattened out of at-rules.
 *
 * A generated sheet is recognisable by its vocabulary: every selector it
 * defines is one the shared theme also defines. A page that adds `.chart` or
 * `.figure` rules is bespoke, and replacing its sheet would delete those rules.
 */
function selectorsOf(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors = new Set();
  for (const match of clean.matchAll(/([^{}]+)\{/g)) {
    const head = match[1].trim();
    if (!head || head.startsWith('@')) continue;
    for (const part of head.split(',')) {
      const selector = part.trim().replace(/\s+/g, ' ');
      if (selector) selectors.add(selector);
    }
  }
  return selectors;
}

const THEME_SELECTORS = selectorsOf(DOC_CSS);

function parseArgs(argv) {
  const options = { positional: [], only: [], dryRun: false, check: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--check') options.check = true;
    else if (arg === '--only') options.only.push(String(argv[(index += 1)] ?? ''));
    else if (arg.startsWith('--only=')) options.only.push(arg.slice(7));
    else if (arg.startsWith('--')) options.unknown = arg;
    else options.positional.push(arg);
  }
  return options;
}

/** Every HTML page below a root, minus the directories that never hold docs. */
function findPages(root) {
  const pages = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile() && /\.html$/i.test(entry.name)) {
        pages.push(path.join(dir, entry.name));
      }
    }
  };
  walk(path.resolve(root));
  return pages.sort();
}

/**
 * Decide what to do with one page.
 *
 * @returns `{ action: 'relink' | 'skip' | 'error', reason?, next?, href? }`.
 */
function planPage(file, html) {
  const themeDir = themeDirFor(file);
  if (!themeDir) return { action: 'skip', reason: 'not inside a docs/ tree' };
  const href = themeHref(file, themeDir);
  if (html.includes(`href="${href}"`)) return { action: 'skip', reason: 'already linked' };
  const style = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html);
  if (!style) return { action: 'skip', reason: 'no inline stylesheet' };
  const generator = /<meta name="generator" content="([^"]+)"/i.exec(html)?.[1] ?? '';
  const extra = [...selectorsOf(style[1])].filter((selector) => !THEME_SELECTORS.has(selector));
  if (extra.length) {
    return { action: 'skip', reason: `bespoke stylesheet${generator ? ` (${generator})` : ''}: ${extra.slice(0, 3).join(', ')}` };
  }
  const next = html.replace(style[0], `<link rel="stylesheet" href="${href}">`);
  const headEnd = html.indexOf('</head>');
  if (headEnd < 0) return { action: 'error', reason: 'no </head>' };
  if (html.slice(headEnd) !== next.slice(next.indexOf('</head>'))) {
    return { action: 'error', reason: 'the document would change; refusing' };
  }
  return { action: 'relink', next, href, themeDir, generator };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return 0;
  }
  if (options.unknown) {
    console.error(`unknown option: ${options.unknown}\n`);
    console.error(USAGE);
    return 2;
  }
  const root = path.resolve(options.positional[0] ?? process.cwd());
  const wanted = (file) => !options.only.length
    || options.only.some((fragment) => path.relative(root, file).split(path.sep).join('/').includes(fragment));

  let relinked = 0;
  let skipped = 0;
  let failed = 0;
  for (const file of findPages(root)) {
    if (path.basename(file).toLowerCase() === THEME_FILE || !wanted(file)) continue;
    const html = fs.readFileSync(file, 'utf8');
    const result = planPage(file, html);
    const relative = path.relative(root, file);
    if (result.action === 'skip') {
      skipped += 1;
      if (result.reason.startsWith('bespoke')) console.log(`skip     ${relative}  (${result.reason})`);
      continue;
    }
    if (result.action === 'error') {
      failed += 1;
      console.log(`FAIL     ${relative}: ${result.reason}`);
      continue;
    }
    relinked += 1;
    if (options.check || options.dryRun) {
      console.log(`${options.check ? 'stale' : 'would link'}  ${relative} -> ${result.href}`);
      continue;
    }
    ensureTheme(result.themeDir);
    writeAtomic(file, result.next);
    console.log(`relink   ${relative} -> ${result.href}`);
  }

  console.log('');
  if (options.check) {
    console.log(`${relinked} page(s) still inline, ${skipped} left alone, ${failed} failed`);
    return relinked || failed ? 1 : 0;
  }
  if (options.dryRun) {
    console.log(`${relinked} page(s) would be relinked, ${skipped} left alone, ${failed} failed`);
    return failed ? 1 : 0;
  }
  console.log(`${relinked} relinked, ${skipped} left alone, ${failed} failed`);
  return failed ? 1 : 0;
}

process.exit(main());
