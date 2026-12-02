/**
 * Finding Markdown in a project and deciding what may be done with it.
 *
 * The classification is deliberately conservative: the only file the tool ever
 * overwrites is one it has already rendered, and the only Markdown it
 * replaces is one whose HTML sibling it has just written and verified.
 *
 * Classes:
 *
 * - `convert`  — a normal document with no HTML sibling yet. Render it.
 * - `stub`     — the HTML sibling already exists, so the Markdown has done its
 *                job: write the pointer over it.
 * - `sibling`  — `README.md` / `index.md` and host-injected instruction files
 *                (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`). The host reads the
 *                Markdown itself, so write the HTML next to it and leave the
 *                Markdown alone.
 * - `skip`     — the pointer already, a template, or a feature-map page that is
 *                HTML-canonical already.
 * - `blocked`  — a static-site generator or a build file names this file, so
 *                replacing or shadowing it would change a build. Never touch.
 *
 * @module html-as-doc/classify
 */

import fs from 'node:fs';
import path from 'node:path';

/** The comment that marks a Markdown file as a pointer to its HTML sibling. */
export const POINTER_MARKER = '<!-- html-as-doc:pointer';

/** Directories that never hold project prose worth converting. */
export const IGNORED_DIRS = new Set([
  '.git', '.hg', '.svn', 'node_modules', '.cache', '.next', '.nuxt', 'dist', 'build', 'out',
  'target', 'coverage', 'vendor', '.venv', 'venv', '__pycache__', '.pytest_cache', '.tox',
  '.turbo', '.parcel-cache', '.svelte-kit', '.astro', 'tmp', '.tmp', '.omo', '.opencode',
  '.claude', '.agents', '.idea', '.vscode', '.venv-*',
]);

/**
 * Root files whose presence means a static-site generator owns the Markdown.
 * `config.toml`/`_config.yml` are only treated as such when a matching content
 * directory exists, because a bare `config.toml` is far too common.
 */
const SSG_MARKERS = [
  'mkdocs.yml', 'mkdocs.yaml',
  'docusaurus.config.js', 'docusaurus.config.ts', 'docusaurus.config.mjs', 'docusaurus.config.cjs',
  'astro.config.mjs', 'astro.config.ts', 'astro.config.js',
  '.vitepress/config.ts', '.vitepress/config.js', '.vitepress/config.mts', '.vitepress/config.mjs',
  'eleventy.config.js', 'eleventy.config.cjs', 'eleventy.config.mjs', '.eleventy.js',
  'book.toml', '_quarto.yml', '_quarto.yaml', 'antora-playbook.yml', 'antora-playbook.yaml',
  'hugo.toml', 'hugo.yaml', 'hugo.json', 'conf.py', 'sphinx.conf.py',
];

/** Files whose text is searched for a reference to a Markdown path. */
const BUILD_FILES = [
  'package.json', 'Makefile', 'makefile', 'GNUmakefile', 'justfile', 'Justfile', 'Taskfile.yml',
  'pyproject.toml', 'Cargo.toml', 'build.gradle', 'build.gradle.kts', 'pom.xml', 'Gemfile',
  'mkdocs.yml', 'mkdocs.yaml', '.pre-commit-config.yaml', '.readthedocs.yaml', 'netlify.toml',
  'vercel.json', 'Dockerfile', 'docker-compose.yml', 'docker-compose.yaml',
];

/** Directory names that, under an SSG, hold content the generator consumes. */
const SSG_CONTENT_DIRS = ['docs', 'content', 'pages', 'src', 'site', 'book', 'handbook'];

const README_LIKE = /^(readme|index)(\.[a-z]{2})?\.md$/i;
const TEMPLATE_LIKE = /\.(template|tmpl|tpl)\.md$|\.md\.(tmpl|tpl|template)$/i;

/**
 * Instruction files a coding host injects into its prompt. OpenCode loads
 * `AGENTS.md`, Claude Code loads `CLAUDE.md`, the Gemini CLI loads `GEMINI.md`,
 * and GitHub Copilot loads `.github/copilot-instructions.md`. The host reads the
 * Markdown directly and does not follow a pointer to an HTML sibling, so the
 * Markdown must stay the document.
 */
const HOST_INJECTED = /^(agents|claude|gemini)\.md$/i;

/** Is this path an instruction file the host injects into a model prompt? */
export function isHostInjected(relative) {
  return HOST_INJECTED.test(path.posix.basename(relative))
    || relative === '.github/copilot-instructions.md';
}

/** Files whose `//` and `/* *\/` comments are comments, not content. */
const C_STYLE_COMMENTS = /\.(gradle|kts|js|ts|mjs|cjs)$/i;

/** Characters that make up a path token; a match touching one is a different path. */
const TOKEN_CHAR = /[A-Za-z0-9_.\-/]/;

/** Read a file as UTF-8, or `''` when it cannot be read. */
export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Strip comments from a build file before searching it for document paths.
 *
 * A comment that mentions `AGENTS.md` does not make the build depend on it, so
 * only executable text should count. The stripping is deliberately shallow:
 * full-line and inline `#` comments (YAML, TOML, Make, Docker), `//` and
 * `/* ... *\/` for JavaScript-ish files, `<!-- ... -->` for XML. JSON is left
 * alone because it has no comments.
 */
export function withoutComments(text, file = '') {
  let body = String(text ?? '');
  if (C_STYLE_COMMENTS.test(file)) {
    body = body.replace(/\/\*[\s\S]*?\*\//g, '');
    // Keep `https://` and friends: the slash must not follow a colon.
    body = body.replace(/(^|[^:\\])\/\/[^\n]*/gm, '$1');
  } else if (/\.xml$/i.test(file)) {
    body = body.replace(/<!--[\s\S]*?-->/g, '');
  }
  if (!/\.json$/i.test(file)) {
    body = body.replace(/^[ \t]*#[^\n]*$/gm, '');
    body = body.replace(/(^|[ \t])#[^\n]*/gm, '$1');
  }
  return body;
}

/**
 * Does `text` contain `token` as a whole path token?
 *
 * A plain substring search treats `AGENTS.md.bak` as a reference to
 * `AGENTS.md`; a boundary check on both sides avoids that.
 */
export function namesToken(text, token) {
  if (!token) return false;
  for (let from = 0; from <= text.length;) {
    const index = text.indexOf(token, from);
    if (index < 0) return false;
    const before = index === 0 ? '' : text[index - 1];
    const after = text[index + token.length] ?? '';
    if (!TOKEN_CHAR.test(before) && !TOKEN_CHAR.test(after)) return true;
    from = index + 1;
  }
  return false;
}

/** Is this Markdown file a pointer stub written by this tool? */
export function isPointer(markdown) {
  return /^\s*<!--\s*html-as-doc:pointer\b/.test(String(markdown ?? ''));
}

/** Recursively collect Markdown files under `root`. */
export function findMarkdown(root, options = {}) {
  const found = [];
  const maxDepth = options.maxDepth ?? 8;
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith('.venv')) continue;
        walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (/\.md$/i.test(entry.name) || /\.markdown$/i.test(entry.name)) found.push(full);
    }
  };
  walk(path.resolve(root), 0);
  return found.sort();
}

/** Every HTML sibling that already exists beside a Markdown file. */
export function htmlSiblingOf(file) {
  return file.replace(/\.(md|markdown)$/i, '.html');
}

/** The project-relative path, always with forward slashes. */
export function relPath(root, file) {
  return path.relative(path.resolve(root), file).split(path.sep).join('/');
}

/**
 * Learn what the project builds, once, so a per-file decision is cheap.
 *
 * @returns `{ ssg, contentDirs, buildSources, buildText, skipPrefixes }`.
 */
export function readProjectShape(root) {
  const markers = [];
  for (const marker of SSG_MARKERS) {
    if (fs.existsSync(path.join(root, marker))) markers.push(marker);
  }
  const contentDirs = SSG_CONTENT_DIRS.filter((dir) => fs.existsSync(path.join(root, dir)));
  let skipPrefixes = [];
  try {
    const config = JSON.parse(readText(path.join(root, '.html-as-doc.json')));
    if (Array.isArray(config.skip)) skipPrefixes = config.skip.map(String);
  } catch {
    /* no config, or not JSON: nothing to skip */
  }
  let buildText = '';
  const buildSources = [];
  const addBuildSource = (file, full) => {
    const text = withoutComments(readText(full), file);
    buildSources.push({ file, text });
    buildText += `\n${text}`;
  };
  for (const file of BUILD_FILES) {
    const full = path.join(root, file);
    if (fs.existsSync(full)) addBuildSource(file, full);
  }
  const workflows = path.join(root, '.github', 'workflows');
  try {
    for (const entry of fs.readdirSync(workflows)) {
      if (/\.ya?ml$/i.test(entry)) addBuildSource(`.github/workflows/${entry}`, path.join(workflows, entry));
    }
  } catch {
    /* no workflows */
  }
  return { ssg: markers.length > 0, ssgMarkers: markers, contentDirs, skipPrefixes, buildSources, buildText };
}

/**
 * Which build file, if any, names this Markdown file?
 *
 * @returns the matching `{ file, text }` source, or `null`.
 */
function referencedByBuild(shape, relative) {
  const sources = shape.buildSources
    ?? (shape.buildText ? [{ file: 'a build file', text: shape.buildText }] : []);
  if (!sources.length) return null;
  const stem = relative.replace(/\.(md|markdown)$/i, '');
  const base = path.posix.basename(relative);
  const candidates = [relative, `./${relative}`, stem, `./${stem}`, base, `./${base}`];
  for (const source of sources) {
    for (const candidate of candidates) {
      if (candidate.length >= 3 && namesToken(source.text, candidate)) return source;
    }
  }
  return null;
}

/**
 * Classify one Markdown file.
 *
 * @returns `{ file, relative, html, class, reason, size, pointer }`.
 */
export function classifyFile(root, file, shape) {
  const relative = relPath(root, file);
  const html = htmlSiblingOf(file);
  const markdown = readText(file);
  const pointer = isPointer(markdown);
  const base = path.posix.basename(relative);
  const top = relative.split('/')[0];
  const result = (cls, reason) => ({
    file,
    relative,
    html,
    class: cls,
    reason,
    size: Buffer.byteLength(markdown, 'utf8'),
    pointer,
  });

  if (pointer) {
    return result(
      'skip',
      isHostInjected(relative)
        ? 'host-injected instruction file is a pointer; the host reads this .md, not the HTML — restore the Markdown'
        : 'already a pointer to its HTML sibling',
    );
  }

  const skipped = (shape.skipPrefixes ?? []).find(
    (prefix) => relative === prefix || relative.startsWith(prefix.replace(/\/$/, '') + '/'),
  );
  if (skipped) return result('skip', `listed in .html-as-doc.json (${skipped})`);

  if (TEMPLATE_LIKE.test(base)) return result('skip', 'a template, not a document');

  if (/^docs\/features\//i.test(relative))
    return result('skip', 'feature-map page (already HTML-canonical next to README.md)');

  if (/^HANDOFF\.md$/i.test(base))
    return result('skip', 'session state that tooling reads and rewrites');

  if (/^SKILL\.md$/i.test(base))
    return result('skip', 'skill definition; the host reads it as Markdown');

  const buildRef = referencedByBuild(shape, relative);
  if (buildRef)
    return result('blocked', `named by ${buildRef.file}; converting would change a build`);

  if (shape.ssg && (shape.contentDirs.includes(top) || /^docs?\//i.test(relative)))
    return result('blocked', `static-site generator detected (${(shape.ssgMarkers ?? []).join(', ') || 'content dir'})`);

  if (isHostInjected(relative) || README_LIKE.test(base)) {
    const kind = isHostInjected(relative) ? 'host-injected instruction file' : 'README page';
    return fs.existsSync(html)
      ? result('sibling', `${kind}: HTML sibling exists; keep Markdown canonical`)
      : result('sibling', `${kind}: render HTML alongside, keep Markdown canonical`);
  }

  if (fs.existsSync(html)) return result('stub', 'HTML sibling exists; replace the Markdown with a pointer');

  return result('convert', 'a document with no HTML sibling yet');
}

/** Classify every Markdown file under `root`. */
export function scanProject(root, options = {}) {
  const resolved = path.resolve(root);
  const shape = readProjectShape(resolved);
  const files = findMarkdown(resolved, options);
  return { root: resolved, shape, entries: files.map((file) => classifyFile(resolved, file, shape)) };
}

/** Summarise a scan: counts per class, ready for a report. */
export function summarise(entries) {
  const counts = { convert: 0, stub: 0, sibling: 0, skip: 0, blocked: 0 };
  for (const entry of entries) counts[entry.class] = (counts[entry.class] ?? 0) + 1;
  return counts;
}
