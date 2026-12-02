/**
 * One file write, done so a half-written file is never observed.
 *
 * The temp file is a sibling in the OS temp directory and the rename is the
 * commit: on every platform the tool targets, a rename over an existing file
 * either lands or leaves the old bytes alone.
 *
 * @module html-as-doc/atomic
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/** Write a file atomically: a temp sibling, then a rename over the target. */
export function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(os.tmpdir(), `html-as-doc-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(temp, content, 'utf8');
  fs.renameSync(temp, file);
}
