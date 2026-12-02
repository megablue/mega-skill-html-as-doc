#!/usr/bin/env node
/**
 * html-docs — turn a project's Markdown documentation into styled HTML pages,
 * and reduce the Markdown to a pointer once the page is verified.
 *
 * Usage:
 *   html-docs.mjs scan    [root] [--json]
 *   html-docs.mjs convert [root] [--stub] [--force] [--dry-run] [--inline] [--only <fragment>]
 *   html-docs.mjs verify  [root] [--json] [--only <fragment>]
 *   html-docs.mjs stub    [root] [--dry-run] [--inline] [--only <fragment>]
 *   html-docs.mjs theme   [root] [--check] [--dry-run]
 *
 * `convert --stub` is the whole pipeline: render, verify, then replace the
 * Markdown. A page that fails verification is left as Markdown.
 *
 * @module html-as-doc/cli
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { scanProject, summarise, IGNORED_DIRS } from '../lib/classify.mjs';
import { convertAll, finishEntry, describeEntry } from '../lib/docs.mjs';
import { verifyEntry, describeReport } from '../lib/verify.mjs';
import { themeDirsUnder, themeMatches, readTheme, ensureTheme, THEME_FILE } from '../lib/theme.mjs';

const USAGE = `html-docs — Markdown docs to styled HTML, with verified pointer stubs

  scan     [root]  list Markdown files and what may be done with each
  convert  [root]  render pages; --stub also replaces verified Markdown
  verify   [root]  check each page against its Markdown
  stub     [root]  verify existing pages, then replace their Markdown
  theme    [root]  write docs/htmldoc.css; --check reports drift

Options
  --stub            after verifying, replace the Markdown with a pointer
  --force           proceed past a warning (a pointer, or a blocked class)
  --dry-run         report what would happen; write nothing
  --inline          keep the stylesheet inside the page (no htmldoc.css)
  --check           with "theme", fail when a htmldoc.css is stale or missing
  --rerender        with "stub", re-render the page from the Markdown first
  --only <fragment> restrict to paths containing this fragment
  --json            machine-readable output
  --help            this text
`;

/** Parse `--flag` / `--key value` arguments and one positional root. */
function parseArgs(argv) {
  const options = { positional: [], only: [], json: false, stub: false, force: false, dryRun: false, rerender: false, inline: false, check: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--stub') options.stub = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--rerender') options.rerender = true;
    else if (arg === '--inline') options.inline = true;
    else if (arg === '--check') options.check = true;
    else if (arg === '--only') options.only.push(String(argv[(index += 1)] ?? ''));
    else if (arg.startsWith('--only=')) options.only.push(arg.slice(7));
    else if (arg.startsWith('--')) options.unknown = arg;
    else options.positional.push(arg);
  }
  return options;
}

/** Should this entry pass the `--only` filter? */
function selected(entry, only) {
  if (!only.length) return true;
  return only.some((fragment) => entry.relative.includes(fragment));
}

function printScan(scan, options) {
  const counts = summarise(scan.entries);
  if (options.json) {
    console.log(JSON.stringify({ root: scan.root, counts, entries: scan.entries.map(({ file, ...rest }) => rest) }, null, 2));
    return;
  }
  const wanted = scan.entries.filter((entry) => selected(entry, options.only));
  for (const entry of wanted) console.log(describeEntry(entry));
  console.log('');
  console.log(
    `${scan.entries.length} Markdown files — ${counts.convert} to convert, ${counts.stub} to finish, ` +
      `${counts.sibling} kept Markdown, ${counts.skip} skipped, ${counts.blocked} blocked`,
  );
  if (counts.convert || counts.stub) {
    console.log(`Next: html-docs convert "${scan.root}" --stub --only <fragment>`);
  }
  if (scan.shape.ssg) console.log(`Note: static-site generator detected (${scan.shape.ssgMarkers.join(', ')}) — those docs are left alone.`);
}

function runScan(root, options) {
  const scan = scanProject(root);
  printScan(scan, options);
  return 0;
}

function runConvert(root, options) {
  const scan = scanProject(root);
  const entries = scan.entries.filter(
    (entry) => selected(entry, options.only)
      && (entry.class === 'convert' || entry.class === 'sibling' || (options.force && entry.class === 'blocked')),
  );
  const toStub = scan.entries.filter((entry) => selected(entry, options.only) && entry.class === 'stub');
  if (!entries.length && !toStub.length) {
    console.log('Nothing to convert.');
    return 0;
  }
  const forcedNote = (entry) => (entry.class === 'blocked' ? ` (forced past: ${entry.reason})` : '');
  if (options.dryRun) {
    for (const entry of entries) console.log(`would render  ${entry.relative} -> ${path.relative(root, entry.html)}${forcedNote(entry)}`);
    for (const entry of toStub) console.log(`would render  ${entry.relative} -> ${path.relative(root, entry.html)}${options.stub ? ', then stub the Markdown' : ''}`);
    return 0;
  }
  const run = convertAll([...entries, ...toStub], { stub: options.stub, force: options.force, inline: options.inline, cli: 'html-docs.mjs' });
  if (options.json) {
    console.log(JSON.stringify({ converted: run.converted, stubbed: run.stubbed, failed: run.failed, results: run.results.map((r) => ({ entry: r.entry.relative, action: r.action, wrote: r.wrote, stubbed: r.stubbed, error: r.error })) }, null, 2));
    return run.failed ? 1 : 0;
  }
  for (const result of run.results) {
    const where = result.entry.relative;
    if (result.error) console.log(`FAIL   ${where}: ${result.error}`);
    else if (result.action === 'convert') console.log(`render ${where} -> ${path.relative(root, result.entry.html)}${forcedNote(result.entry)}`);
    else if (result.stubbed) console.log(`stub   ${where} (Markdown is now a pointer)`);
    else if (result.skipped) console.log(`keep   ${where}: ${result.skipped}`);
  }
  console.log('');
  console.log(`${run.converted} rendered, ${run.stubbed} Markdown stubbed, ${run.failed} failed`);
  return run.failed ? 1 : 0;
}

function runVerify(root, options) {
  const scan = scanProject(root);
  const entries = scan.entries.filter((entry) => selected(entry, options.only));
  const reports = [];
  let failed = 0;
  let warned = 0;
  let pointers = 0;
  for (const entry of entries) {
    if (entry.pointer) {
      pointers += 1;
      continue;
    }
    const htmlPath = entry.html;
    if (!fs.existsSync(htmlPath)) continue;
    const report = verifyEntry({ ...entry, html: htmlPath }, {});
    reports.push({ entry: entry.relative, ok: report.ok, detail: describeReport(report), warnings: report.warnings });
    if (!report.ok) failed += 1;
    if (report.warnings.length) warned += 1;
  }
  if (options.json) {
    console.log(JSON.stringify({ failed, warned, pointers, reports }, null, 2));
    return failed ? 1 : 0;
  }
  for (const report of reports) {
    console.log(`${report.ok ? 'ok    ' : 'FAIL  '} ${report.entry.padEnd(46)} ${report.detail}`);
    for (const warning of report.warnings) console.log(`      ! ${warning}`);
  }
  console.log('');
  console.log(`${reports.length} pages checked, ${failed} failed, ${warned} with warnings`);
  if (pointers) console.log(`${pointers} Markdown pointer${pointers === 1 ? '' : 's'} skipped (the HTML is the source of truth)`);
  return failed ? 1 : 0;
}

function runStub(root, options) {
  const scan = scanProject(root);
  const entries = scan.entries.filter((entry) => selected(entry, options.only) && entry.class === 'stub');
  if (!entries.length) {
    console.log('No Markdown to stub (no page is waiting for its Markdown to be reduced).');
    return 0;
  }
  if (options.dryRun) {
    for (const entry of entries) {
      const verb = options.rerender ? 'would render' : 'would verify';
      console.log(`${verb} ${entry.relative} against ${path.relative(root, entry.html)}, then stub`);
    }
    return 0;
  }
  let stubbed = 0;
  let failed = 0;
  for (const entry of entries) {
    const result = finishEntry(entry, { stub: true, rerender: options.rerender, inline: options.inline, cli: 'html-docs.mjs' });
    if (result.stubbed) {
      stubbed += 1;
      console.log(`stub   ${entry.relative} (Markdown is now a pointer)`);
    } else {
      failed += 1;
      console.log(`FAIL   ${entry.relative}: ${result.error}`);
    }
  }
  console.log('');
  console.log(`${stubbed} stubbed, ${failed} failed`);
  return failed ? 1 : 0;
}

/**
 * Write the shared theme into every docs/ tree, or report drift with `--check`.
 *
 * A project may hold several docs trees; each gets its own `htmldoc.css` so a
 * page's relative link never has to climb out of the tree it lives in.
 */
function runTheme(root, options) {
  const dirs = themeDirsUnder(root, IGNORED_DIRS);
  if (!dirs.length) {
    console.log('No docs/ tree with HTML pages found.');
    return 0;
  }
  let stale = 0;
  for (const dir of dirs) {
    const relative = path.relative(root, path.join(dir, THEME_FILE));
    const state = !readTheme(dir) ? 'missing' : themeMatches(dir) ? 'ok' : 'stale';
    if (state !== 'ok') stale += 1;
    if (options.check || options.dryRun) {
      console.log(`${state.padEnd(8)} ${relative}`);
      continue;
    }
    const { wrote } = ensureTheme(dir);
    console.log(`${wrote ? 'wrote' : 'ok'}     ${relative}`);
  }
  if (!options.check && !options.dryRun) return 0;
  console.log('');
  if (options.check && stale) {
    console.log(`${stale} of ${dirs.length} theme file(s) out of date — run: html-docs.mjs theme ${path.relative(process.cwd(), root) || '.'}`);
    return 1;
  }
  console.log(`${dirs.length} theme file(s) ${options.check ? 'up to date' : 'would be written'}`);
  return 0;
}

async function main() {
  const argv = process.argv.slice(2);
  const command = argv[0] && !argv[0].startsWith('-') ? argv[0] : 'scan';
  const rest = command === argv[0] ? argv.slice(1) : argv;
  const options = parseArgs(rest);
  if (options.help || options.unknown === '--help') {
    console.log(USAGE);
    return 0;
  }
  const root = path.resolve(options.positional[0] ?? process.cwd());
  switch (command) {
    case 'scan':
      return runScan(root, options);
    case 'convert':
      return runConvert(root, options);
    case 'verify':
      return runVerify(root, options);
    case 'stub':
      return runStub(root, options);
    case 'theme':
      return runTheme(root, options);
    default:
      console.error(`unknown command: ${command}\n`);
      console.error(USAGE);
      return 2;
  }
}

main().then((code) => process.exit(code)).catch((error) => {
  console.error(error?.stack ?? String(error));
  process.exit(1);
});
