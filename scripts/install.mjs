#!/usr/bin/env node
/**
 * Copy this skill into a skills directory.
 *
 *   node scripts/install.mjs                       # ~/.config/opencode/skills/html-as-doc
 *   node scripts/install.mjs --target <dir> --force
 *
 * The skill is a directory of files, so installing is a copy: `SKILL.md`, the
 * two source directories, the references and the test. The repository's own
 * README and agent documents are not part of the skill and are not copied.
 *
 * @module html-as-doc/install
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillRoot = path.resolve(here, '..');

/** Files and directories that belong to the repository, not to the skill. */
const SKIP = new Set([
  'node_modules', '.git', '.cache', 'tmp', 'fixture',
  'AGENTS.md', 'AGENTS.html', 'CLAUDE.md', 'CLAUDE.html',
  'README.md', 'README.html', '.html-as-doc.json', 'docs',
]);

/** Every file to install, as a path relative to the skill root. */
function listTree(from, base = skillRoot) {
  const files = [];
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const source = path.join(from, entry.name);
    if (entry.isDirectory()) files.push(...listTree(source, base));
    else files.push(path.relative(base, source));
  }
  return files.sort();
}

function main() {
  const argv = process.argv.slice(2);
  const options = { force: false, dryRun: false, target: '', help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--force') options.force = true;
    else if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--target') options.target = String(argv[(index += 1)] ?? '');
    else if (arg.startsWith('--target=')) options.target = arg.slice(9);
    else if (arg === '--help' || arg === '-h') options.help = true;
  }
  if (options.help) {
    console.log('usage: install.mjs [--target <skills/html-as-doc dir>] [--force] [--dry-run]');
    return 0;
  }
  const target = path.resolve(options.target || path.join(os.homedir(), '.config', 'opencode', 'skills', 'html-as-doc'));
  const files = listTree(skillRoot);
  if (options.dryRun) {
    console.log(`would write ${files.length} files to ${target}`);
    for (const file of files) console.log(`  ${file}`);
    return 0;
  }
  const copied = [];
  const kept = [];
  for (const relative of files) {
    const to = path.join(target, relative);
    if (fs.existsSync(to) && !options.force) {
      kept.push(relative);
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(skillRoot, relative), to);
    copied.push(relative);
  }
  console.log(`installed ${copied.length} files to ${target}`);
  for (const file of kept) console.log(`  kept existing ${file} (use --force to replace)`);
  if (copied.length) console.log(`\nThe skill is discovered from ${path.join(target, 'SKILL.md')}.`);
  return 0;
}

process.exit(main());
