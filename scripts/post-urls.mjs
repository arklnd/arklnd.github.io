//==== Prints the public URL of each post file read from stdin, one path per line, skipping drafts ====
//==== Usage: git diff --name-only ... | bun scripts/post-urls.mjs ====
//==== A draft is not built, so it has no URL; paths that no longer exist are skipped too. Skips are reported on stderr. ====

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontmatter, isPublished, postUrl } from './lib/post-url.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const files = fs
  .readFileSync(0, 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);

for (const file of files) {
  if (!/\.mdx?$/i.test(file)) continue;

  let text;
  try {
    text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  } catch {
    console.error(`skipped (missing): ${file}`);
    continue;
  }

  const fm = frontmatter(text);
  if (!isPublished(fm)) {
    console.error(`skipped (draft): ${file}`);
    continue;
  }
  console.log(postUrl(file, fm));
}
