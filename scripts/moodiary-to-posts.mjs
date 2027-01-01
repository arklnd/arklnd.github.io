// Converts Moodiary Markdown exports into site posts.
//
// Usage: bun scripts/moodiary-to-posts.mjs [moodiary/<entry>.md | moodiary/<export>.zip ...]
//        With no arguments every export under moodiary/ is converted.
// Output: src/content/posts/NNN__slug.md, public/images/moodiary/<slug>/, public/media/moodiary/<slug>/
// Env:   GITHUB_OUTPUT receives count=<converted entries> when set.
//
// Conventions and the list of rewrites are described in docs/moodiary-import.md.

import { parseFrontmatter } from '@astrojs/markdown-remark';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORY_IDS } from '../src/data/categories.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.join(ROOT, 'moodiary');
const POSTS_DIR = path.join(ROOT, 'src/content/posts');
const IMAGES = { dir: path.join(ROOT, 'public/images/moodiary'), url: '/images/moodiary' };
const MEDIA = { dir: path.join(ROOT, 'public/media/moodiary'), url: '/media/moodiary' };

const DEFAULT_CATEGORY = CATEGORY_IDS.includes('philosophy') ? 'philosophy' : CATEGORY_IDS[0];
const BASE_TAG = 'personal';
const MAX_TITLE = 70;
const MAX_DESCRIPTION = 160;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const warn = (msg) =>
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : `warning: ${msg}`);

const str = (v) => (v == null ? undefined : String(v).trim() || undefined);
const bool = (v) => (/^(true|false)$/i.test(String(v)) ? String(v).toLowerCase() === 'true' : undefined);
const posix = (p) => p.split(path.sep).join('/');
const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

//==== Sources ====

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'assets' || entry.name === '__MACOSX' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

const isEntryFile = (name) => /\.md$/i.test(name) && !/^readme\.md$/i.test(name);

function extractZip(zipPath, tmpRoot) {
  const dest = fs.mkdtempSync(path.join(tmpRoot, 'zip-'));
  try {
    execFileSync('unzip', ['-q', '-o', zipPath, '-d', dest], { stdio: 'pipe' });
  } catch {
    execFileSync('tar', ['-xf', zipPath, '-C', dest], { stdio: 'pipe' });
  }
  return dest;
}

function collectEntries(args, tmpRoot) {
  const files = args.length
    ? args.map((a) => path.resolve(a))
    : fs.existsSync(SOURCE_DIR)
      ? walk(SOURCE_DIR)
      : [];
  const entries = [];
  for (const file of files) {
    const rel = posix(path.relative(ROOT, file));
    if (!rel.startsWith('moodiary/') || rel.split('/').includes('assets')) {
      warn(`${rel}: not a Moodiary entry under moodiary/, skipped`);
      continue;
    }
    if (!fs.existsSync(file)) continue;

    if (/\.zip$/i.test(file)) {
      try {
        const dir = extractZip(file, tmpRoot);
        for (const md of walk(dir).filter((f) => isEntryFile(path.basename(f)))) {
          entries.push({
            file: md,
            baseDir: path.dirname(md),
            name: path.basename(md, path.extname(md)),
            key: `${rel}!/${posix(path.relative(dir, md))}`,
          });
        }
      } catch (e) {
        warn(`${rel}: cannot extract zip (${e.message})`);
      }
    } else if (isEntryFile(path.basename(file))) {
      entries.push({
        file,
        baseDir: path.dirname(file),
        name: path.basename(file, path.extname(file)),
        key: rel,
      });
    }
  }
  return entries;
}

//==== Existing posts ====

// Mirrors postId in src/content.config.ts so slugs collide exactly when the site's ids would.
const siteSlug = (s) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');

function loadPosts() {
  const state = { byId: new Map(), slugs: new Set(), maxIndex: 0 };
  for (const name of fs.readdirSync(POSTS_DIR)) {
    const m = /^(?:(\d+)__)?(.+)\.mdx?$/.exec(name);
    if (!m) continue;
    const index = m[1] ? Number(m[1]) : 0;
    const slug = siteSlug(m[2]);
    state.slugs.add(slug);
    state.maxIndex = Math.max(state.maxIndex, index);
    if (!name.endsWith('.md')) continue;
    const id = /^moodiaryId:\s*"?([^"\n\r]+?)"?\s*$/m.exec(fs.readFileSync(path.join(POSTS_DIR, name), 'utf8'))?.[1];
    if (id) state.byId.set(id, { name, slug });
  }
  return state;
}

function uniqueSlug(base, state) {
  let slug = base;
  for (let n = 2; state.slugs.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

//==== Text helpers ====

function plain(md) {
  return segments(md)
    .filter((s) => !s.code)
    .map((s) => s.text)
    .join('\n')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[((?:[^\]\\]|\\.)*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[ \t>]*(?:#{1,6}|[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/(?<!\\)(\*\*|__|~~|==|[*`])/g, '')
    .replace(/\\(.)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(text, max) {
  const chars = [...text];
  if (chars.length <= max) return text;
  let cut = chars.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  if (space > max / 2) cut = cut.slice(0, space);
  return `${cut.replace(/[\s,;:.\-–—]+$/, '')}…`;
}

function firstSentence(text) {
  const sentence = /^(.+?[.!?。！？।])(?:\s|$)/.exec(text)?.[1] ?? text;
  return truncate(sentence.replace(/[.。।]+$/, ''), MAX_TITLE);
}

const slugify = (s) =>
  siteSlug(
    [...s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')]
      .slice(0, 60)
      .join('')
      .replace(/-+$/, ''),
  );

const tagify = (t) =>
  String(t)
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');

//==== Body rewrites ====

const FENCE_OPEN = /^[ >]*(`{3,}|~{3,})(.*)$/;

// Splits Markdown into alternating prose and fenced-code segments; both kinds are whole lines.
function segments(body) {
  const out = [];
  let prose = [];
  let code = [];
  let fence = null;
  const flush = () => {
    if (prose.length) out.push({ code: false, text: prose.join('\n') });
    prose = [];
  };
  for (const line of body.split('\n')) {
    if (fence) {
      code.push(line);
      const close = /^[ >]*(`{3,}|~{3,})\s*$/.exec(line);
      if (close && close[1][0] === fence.ch && close[1].length >= fence.len) {
        out.push({ code: true, text: code.join('\n') });
        code = [];
        fence = null;
      }
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    // A backtick fence's info string cannot hold backticks, so "```a``b```" is inline code.
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      flush();
      fence = { ch: open[1][0], len: open[1].length };
      code.push(line);
      continue;
    }
    prose.push(line);
  }
  flush();
  if (code.length) out.push({ code: true, text: code.join('\n') });
  return out;
}

const mapProse = (body, fn) => segments(body).map((s) => (s.code ? s.text : fn(s.text))).join('\n');

const CODE_SPAN = /(?<![`\\])(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\1(?!`)/g;

function mapOutsideInlineCode(text, fn) {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(CODE_SPAN)) {
    out += fn(text.slice(last, m.index)) + m[0];
    last = m.index + m[0].length;
  }
  return out + fn(text.slice(last));
}

function dropMetaLine(body) {
  const lines = body.split('\n');
  const i = lines.findIndex((l) => l.trim() !== '');
  if (i >= 0 && /^> \d{4}-\d{2}-\d{2} \d{1,2}:\d{2}(?: · .*)?$/.test(lines[i])) lines.splice(i, 1);
  return lines.join('\n');
}

function takeLeadingH1(body) {
  const lines = body.split('\n');
  const i = lines.findIndex((l) => l.trim() !== '');
  const m = i >= 0 ? /^# +(.+?)(?: +#+)?\s*$/.exec(lines[i]) : null;
  if (!m) return { title: undefined, body };
  lines.splice(i, 1);
  return { title: plain(m[1]) || undefined, body: lines.join('\n') };
}

// The page title is already the <h1>, so body headings move one level down when an h1 remains.
function demoteHeadings(body) {
  const heading = /^((?:> ?)*)(#{1,6})(?=[ \t])/gm;
  const hasH1 = segments(body).some((s) => !s.code && /^(?:> ?)*# /m.test(s.text));
  if (!hasH1) return body;
  return mapProse(body, (text) =>
    text.replace(heading, (_, quote, hashes) => quote + '#'.repeat(Math.min(hashes.length + 1, 6))),
  );
}

const ASSET_LINK = /(!?)\[((?:[^\]\\]|\\.)*)\]\((assets\/(image|video|audio|file)\/[^)\s]+)\)/g;

function rewriteInline(text, asset) {
  return text
    .replace(ASSET_LINK, (_, bang, label, target, kind) => asset(bang, label, target, kind))
    .replace(/(?<!\\)\[\[([^\[\]\n]+)\]\]/g, '$1')
    .replace(/(?<!\\)==(?!=)([^\n]+?)(?<!\\)==/g, '<mark>$1</mark>')
    .replace(/(\\*)\$/g, (m, slashes) => (slashes.length % 2 ? m : `${slashes}\\$`));
}

//==== Front matter ====

function yamlValue(v) {
  if (v instanceof Date) {
    const iso = v.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  if (Array.isArray(v)) return `[${v.map(yamlValue).join(', ')}]`;
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}

const serialize = (fm, body) =>
  `---\n${Object.entries(fm)
    .map(([k, v]) => `${k}: ${k === 'category' && typeof v === 'string' && /^[\w-]+$/.test(v) ? v : yamlValue(v)}`)
    .join('\n')}\n---\n\n${body.trim()}\n`;

function entryDate(rawFrontmatter, name) {
  const fromFm = (key) => new RegExp(`^${key}:\\s*["']?(\\d{4}-\\d{2}-\\d{2})`, 'm').exec(rawFrontmatter)?.[1];
  const candidate = fromFm('date') ?? fromFm('time') ?? /^(\d{4}-\d{2}-\d{2})/.exec(name)?.[1];
  if (candidate && !Number.isNaN(Date.parse(candidate))) return candidate;
  return new Date().toISOString().slice(0, 10);
}

//==== Conversion ====

function convert(entry, state) {
  const text = fs.readFileSync(entry.file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const { frontmatter: fm, rawFrontmatter, content } = parseFrontmatter(text);

  const source = {
    title: str(fm.title),
    description: str(fm.description),
    image: str(fm.image),
    category: CATEGORY_IDS.find((c) => c === str(fm.category)?.toLowerCase()),
    draft: bool(fm.draft),
  };
  const id = str(fm.id) ?? entry.key;
  const date = entryDate(rawFrontmatter, entry.name);

  let body = dropMetaLine(content.replace(/^\n+/, ''));
  const h1 = source.title ? { title: undefined, body } : takeLeadingH1(body);
  body = h1.body;
  const bodyText = plain(body);
  const lead = plain(
    body.split(/\n\s*\n/).find((p) => p.trim() && !/^\s*(?:#{1,6}[ \t]|\||<|!\[|```|~~~)/.test(p)) ?? body,
  );

  // Moodiary names files "<date>-<first 48 characters of the entry>", which is a poor title.
  const letters = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const fromName = entry.name
    .replace(/^\d{4}-\d{2}-\d{2}/, '')
    .replace(/^[\s._-]+/, '')
    .replace(/\s*\(\d+\)$/, '')
    .trim();
  const nameIsTitle = fromName && !UUID.test(fromName) && !letters(bodyText).startsWith(letters(fromName));
  const derivedTitle = (nameIsTitle ? truncate(fromName, MAX_TITLE) : '') || firstSentence(lead) || `Untitled — ${date}`;

  const existing = state.byId.get(id);
  const existingFm = existing
    ? parseFrontmatter(fs.readFileSync(path.join(POSTS_DIR, existing.name), 'utf8').replace(/\r\n?/g, '\n')).frontmatter
    : {};
  const title = source.title ?? h1.title ?? existingFm.title ?? derivedTitle;

  const slug = existing?.slug ?? uniqueSlug(slugify(str(fm.slug) ?? title) || slugify(date), state);
  const fileName = existing?.name ?? `${String(state.maxIndex + 1).padStart(3, '0')}__${slug}.md`;

  // Assets are staged per entry and replace the previous copy, so removed media disappear too.
  const staged = new Map();
  const asset = (bang, label, target, kind) => {
    const assetsRoot = path.join(entry.baseDir, 'assets');
    const src = path.join(assetsRoot, kind, safeDecode(target.slice(`assets/${kind}/`.length)));
    if (path.relative(assetsRoot, src).startsWith('..') || !fs.existsSync(src)) {
      warn(`${entry.key}: missing ${target}, dropped`);
      return '';
    }
    const store = kind === 'image' ? IMAGES : MEDIA;
    if (!staged.has(src)) {
      const clean = path.basename(src).replace(/[^\p{L}\p{N}._-]+/gu, '-');
      const { name, ext } = path.parse(clean);
      let candidate = clean;
      for (let n = 2; [...staged.values()].some((s) => s.dest === path.join(store.dir, slug, candidate)); n++) {
        candidate = `${name}-${n}${ext}`;
      }
      staged.set(src, { dest: path.join(store.dir, slug, candidate), url: `${store.url}/${slug}/${candidate}` });
    }
    const { url } = staged.get(src);
    if (kind === 'video') return `<video controls preload="metadata" style="max-width:100%" src="${url}"></video>`;
    if (kind === 'audio') return `<audio controls preload="none" src="${url}"></audio>`;
    return `${kind === 'image' ? bang : ''}[${label}](${url})`;
  };

  body = demoteHeadings(body);
  body = mapProse(body, (prose) => mapOutsideInlineCode(prose, (t) => rewriteInline(t, asset)));
  body = body.replace(/\n{3,}/g, '\n\n');

  const tags = [
    ...new Set([
      BASE_TAG,
      ...(Array.isArray(fm.tags) ? fm.tags : (str(fm.tags)?.split(',') ?? [])).map(tagify).filter(Boolean),
    ]),
  ];

  // Existing posts keep their own front matter; only source-driven fields are refreshed.
  const next = { ...existingFm };
  next.title = title;
  next.description = source.description ?? existingFm.description ?? truncate(lead, MAX_DESCRIPTION);
  next.date = new Date(`${date}T00:00:00Z`);
  next.category = source.category ?? existingFm.category ?? DEFAULT_CATEGORY;
  next.tags = tags;
  if (source.image) next.image = source.image;
  next.draft = source.draft ?? existingFm.draft ?? true;
  next.moodiaryId = id;

  for (const root of [IMAGES, MEDIA]) fs.rmSync(path.join(root.dir, slug), { recursive: true, force: true });
  for (const [src, { dest }] of staged) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
  fs.writeFileSync(path.join(POSTS_DIR, fileName), serialize(next, body));

  if (!existing) {
    state.maxIndex += 1;
    state.slugs.add(slug);
    state.byId.set(id, { name: fileName, slug });
  }
  console.log(`${existing ? 'updated' : 'created'} ${fileName}  <-  ${entry.key}`);
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'moodiary-'));
try {
  const entries = collectEntries(process.argv.slice(2), tmpRoot);
  if (entries.length === 0) {
    console.log('No Moodiary entries to convert.');
  } else {
    const state = loadPosts();
    let converted = 0;
    for (const entry of entries) {
      try {
        convert(entry, state);
        converted += 1;
      } catch (e) {
        warn(`${entry.key}: conversion failed (${e.message})`);
      }
    }
    console.log(`Converted ${converted} of ${entries.length} Moodiary entries.`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `count=${converted}\n`);
  }
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
