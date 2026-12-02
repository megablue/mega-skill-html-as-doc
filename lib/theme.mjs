/**
 * The shared stylesheet: one `htmldoc.css` per `docs/` tree.
 *
 * A page that links the theme carries only its document, its header and its
 * footer — the ~3.3 KB of CSS stops being duplicated on every file. The bytes
 * are owned by the skill (`DOC_CSS`), not by the project: `theme` writes them,
 * `theme --check` reports drift, and a page's `<link>` is resolved relative to
 * the page so `docs/features/x.html` reaches `docs/htmldoc.css` as
 * `../htmldoc.css`.
 *
 * Pages outside a `docs/` tree stay self-contained: there is no theme
 * directory to share, and a stray `htmldoc.css` at a repository root would be
 * a surprise rather than a convention.
 *
 * @module html-as-doc/theme
 */

import fs from 'node:fs';
import path from 'node:path';
import { DOC_CSS } from './md.mjs';
import { writeAtomic } from './atomic.mjs';

/** The file name every docs tree shares. */
export const THEME_FILE = 'htmldoc.css';

/** The banner that marks a file as generated. */
export const THEME_BANNER = '/* html-as-doc theme — generated from the skill; edit lib/md.mjs, not this file. */\n';

/** The exact bytes a `docs/htmldoc.css` should contain. */
export function themeSource() {
  return `${THEME_BANNER}${DOC_CSS}\n`;
}

/**
 * The `docs/` directory a page belongs to, or `null` when it has none.
 *
 * The nearest ancestor named `docs` wins, so a page in `docs/features/` shares
 * the theme of its parent tree rather than starting a second one.
 */
export function themeDirFor(htmlPath) {
  let dir = path.dirname(path.resolve(htmlPath));
  for (;;) {
    if (path.basename(dir).toLowerCase() === 'docs') return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** The relative link from a page to the theme file at its docs root. */
export function themeHref(htmlPath, themeDir) {
  return path
    .relative(path.dirname(path.resolve(htmlPath)), path.join(themeDir, THEME_FILE))
    .split(path.sep)
    .join('/');
}

/** The theme file a docs directory currently holds, or `''`. */
export function readTheme(themeDir) {
  try {
    return fs.readFileSync(path.join(themeDir, THEME_FILE), 'utf8');
  } catch {
    return '';
  }
}

/** Is the theme in this directory the bytes the skill would write today? */
export function themeMatches(themeDir) {
  return readTheme(themeDir) === themeSource();
}

/**
 * Write the theme into a docs tree, unless it is already exact.
 *
 * @returns `{ file, wrote }`.
 */
export function ensureTheme(themeDir) {
  const file = path.join(themeDir, THEME_FILE);
  if (themeMatches(themeDir)) return { file, wrote: false };
  writeAtomic(file, themeSource());
  return { file, wrote: true };
}

/**
 * Every `docs/` tree below a root that already holds at least one page.
 *
 * @returns absolute directory paths, sorted.
 */
export function themeDirsUnder(root, ignored = new Set()) {
  const dirs = new Set();
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile() && /\.html$/i.test(entry.name)) {
        const themeDir = themeDirFor(path.join(dir, entry.name));
        if (themeDir) dirs.add(themeDir);
      }
    }
  };
  walk(path.resolve(root));
  return [...dirs].sort();
}
