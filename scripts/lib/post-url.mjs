//==== Shared by post-x.mjs and post-urls.mjs so every script derives a post's public URL the same way ====

import { parseFrontmatter } from '@astrojs/markdown-remark';
import path from 'node:path';

export const SITE_URL = 'https://arijitk.in';
export const POSTS_DIR = 'src/content/posts';

export const frontmatter = (text) => parseFrontmatter(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')).frontmatter;

//==== A post without `draft: true` is live on the site ====
export const isPublished = (fm) => fm.draft !== true;

//==== Mirrors postId in src/content.config.ts: a `slug` in the front matter wins, otherwise the file name without its NNN__ index ====
export function postId(file, fm) {
  if (typeof fm.slug === 'string' && fm.slug) return fm.slug;
  return path.posix
    .relative(POSTS_DIR, file)
    .replace(/\.[^./\\]+$/, '')
    .split(/[\\/]/)
    .map((segment) =>
      segment
        .replace(/^\d+__/, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
        .replace(/ /g, '-'),
    )
    .join('/');
}

export const postUrl = (file, fm) => `${SITE_URL}/posts/${postId(file, fm)}/`;
