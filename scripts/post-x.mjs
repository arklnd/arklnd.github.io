//==== Posts newly published philosophy articles to X through Zernio ====

//==== Usage: bun scripts/post-x.mjs --base <sha> --head <sha>   every article that went live between the two commits ====
//====        bun scripts/post-x.mjs <slug|file> ...              the named articles, without the new-article check ====
//==== Env:   ZERNIO_API_KEY (required), ZERNIO_X_ACCOUNT_ID (optional), ====
//====        DRY_RUN=1 to print the tweets without calling Zernio. ====

//==== Run after the site is deployed so the tweeted link and its preview card resolve. ====

import Zernio, { ZernioV2Error, ZernioV2JobError } from '@zernio/node';
import { parseFrontmatter } from '@astrojs/markdown-remark';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const POSTS_DIR = 'src/content/posts';
const SITE_URL = 'https://arijitk.in';
const X_CATEGORIES = ['philosophy'];
const MAX_TWEET = 280;
const LINK_WEIGHT = 23;
const MAX_HASHTAGS = 2;
const MIN_DESCRIPTION = 40;
const MAX_TITLE = 120;
const SKIP_TAGS = new Set(['personal']);
const POST_FILE = /\.mdx?$/i;
const DRY_RUN = process.env.DRY_RUN === '1';

//==== Arguments ====

const args = process.argv.slice(2);
let base;
let head = 'HEAD';
const names = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--base') base = args[++i];
  else if (args[i] === '--head') head = args[++i];
  else names.push(args[i]);
}

//==== Posts ====

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });

function gitShow(rev, file) {
  try {
    return git('show', `${rev}:${file}`);
  } catch {
    return null;
  }
}

const frontmatter = (text) => parseFrontmatter(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')).frontmatter;

//==== A post without `draft: true` is live on the site ====
const isPublished = (fm) => fm.draft !== true;

//==== Mirrors postId in src/content.config.ts so the tweeted URL is the page's real URL ====
function postId(file, fm) {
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

function toPost(file, fm) {
  return {
    file,
    id: postId(file, fm),
    title: String(fm.title ?? '').trim(),
    description: String(fm.description ?? '').trim(),
    date: new Date(fm.date),
    tags: Array.isArray(fm.tags) ? fm.tags.map(String) : [],
  };
}

//==== Posts that are published at `head` but were not published at `base` ====
//==== This covers a new file, a draft that lost `draft: true`, and a draft file that was renamed while going live. ====
//==== A published post that is only edited or renamed is not new, so it is never tweeted twice. ====
function newlyPublished(from, to) {
  const out = git('diff', '-z', '-M', '--name-status', '--diff-filter=AMR', from, to, '--', POSTS_DIR);
  const tokens = out.split('\0').filter(Boolean);
  const posts = [];
  for (let i = 0; i < tokens.length; ) {
    const kind = tokens[i++][0];
    const before = tokens[i++];
    const file = kind === 'R' ? tokens[i++] : before;
    if (!POST_FILE.test(file)) continue;

    const text = gitShow(to, file);
    if (text == null) continue;
    const fm = frontmatter(text);
    if (!isPublished(fm) || !X_CATEGORIES.includes(String(fm.category))) continue;

    if (kind !== 'A') {
      const previous = gitShow(from, before);
      if (previous != null && isPublished(frontmatter(previous))) continue;
    }
    posts.push(toPost(file, fm));
  }
  return posts;
}

function listPostFiles(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return listPostFiles(rel);
    return POST_FILE.test(entry.name) ? [rel] : [];
  });
}

//==== Posts named by hand, matched by URL slug, file name or path; the category is not checked ====
function namedPosts(wanted) {
  const all = listPostFiles(POSTS_DIR).map((file) => {
    const fm = frontmatter(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    return { file, fm, post: toPost(file, fm) };
  });
  const posts = [];
  const failures = [];
  for (const name of wanted) {
    const hit = all.find(
      ({ file, post }) => name === post.id || name === file || name === path.posix.basename(file).replace(POST_FILE, ''),
    );
    if (!hit) {
      console.error(`  ✗ ${name}: no such post under ${POSTS_DIR}`);
      failures.push(name);
    } else if (!isPublished(hit.fm)) {
      console.error(`  ✗ ${name}: still a draft, not posting`);
      failures.push(name);
    } else {
      posts.push(hit.post);
    }
  }
  return { posts, failures };
}

//==== Tweet text ====

//==== X weighs most Latin, Indic and punctuation characters as 1 and everything else (CJK, emoji) as 2 ====
function weight(ch) {
  const c = ch.codePointAt(0);
  const light = c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247);
  return light ? 1 : 2;
}

const weighted = (text) => [...text].reduce((sum, ch) => sum + weight(ch), 0);
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

function clip(text, budget) {
  if (weighted(text) <= budget) return text;
  const room = budget - weight('…');
  let cut = '';
  let used = 0;
  for (const ch of text) {
    if (used + weight(ch) > room) break;
    cut += ch;
    used += weight(ch);
  }
  const space = cut.lastIndexOf(' ');
  if (space > cut.length / 2) cut = cut.slice(0, space);
  return `${cut.replace(/[\s,;:.\-–—]+$/, '')}…`;
}

function hashtag(tag) {
  const cleaned = tag
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1)))
    .join('');
  return cleaned ? `#${cleaned}` : '';
}

//==== Layout: title, description, link, hashtags. The description takes whatever room the rest leaves. ====
function buildTweet(post) {
  const title = clip(oneLine(post.title), MAX_TITLE);
  const url = `${SITE_URL}/posts/${post.id}/`;
  const tags = [...new Set(post.tags.filter((t) => !SKIP_TAGS.has(t.toLowerCase())).map(hashtag).filter(Boolean))].slice(
    0,
    MAX_HASHTAGS,
  );

  const fixed = (tagLine) => weighted(title) + 2 + LINK_WEIGHT + (tagLine ? 2 + weighted(tagLine) : 0);
  let tagLine = tags.join(' ');
  let room = MAX_TWEET - fixed(tagLine) - 2;
  if (room < MIN_DESCRIPTION) {
    tagLine = '';
    room = MAX_TWEET - fixed('') - 2;
  }
  const description = room >= MIN_DESCRIPTION ? clip(oneLine(post.description), room) : '';

  const text = [title, description, url, tagLine].filter(Boolean).join('\n\n');
  return { text, url, length: weighted(text) - weighted(url) + LINK_WEIGHT };
}

//==== The deploy job reports success before the CDN may serve the new page ====
async function waitForUrl(url) {
  for (let attempt = 1; attempt <= 10; attempt++) {
    const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
    if (res?.ok) return;
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`Page not publicly available: ${url}`);
}

//==== Main ====

const failures = [];
let posts;
if (names.length) {
  const named = namedPosts(names);
  posts = named.posts;
  failures.push(...named.failures);
} else if (base) {
  posts = newlyPublished(base, head);
} else {
  console.error('Pass --base <sha> [--head <sha>] or one or more post slugs.');
  process.exit(2);
}
posts.sort((a, b) => a.date - b.date || a.file.localeCompare(b.file));

if (posts.length === 0 && failures.length === 0) {
  console.log('No newly published philosophy posts to share.');
  process.exit(0);
}

if (posts.length && !DRY_RUN && !process.env.ZERNIO_API_KEY) {
  console.log('ZERNIO_API_KEY secret not configured — skipping X posting.');
  process.exit(0);
}

const zernio = DRY_RUN || posts.length === 0 ? null : new Zernio();
let accountId = process.env.ZERNIO_X_ACCOUNT_ID;
if (zernio && !accountId) {
  const accounts = await zernio.v2.accounts.listAccounts({ query: { platform: 'twitter' } });
  accountId = accounts.data?.[0]?.id;
  if (!accountId) throw new Error('No connected X account found in Zernio.');
}

for (const post of posts) {
  console.log(`Posting: ${post.file}`);
  const tweet = buildTweet(post);

  //==== Logged before sending so the text is in the run log even when posting fails; the indent keeps a line from reading as a workflow command ====
  console.log(`  ${DRY_RUN ? '[dry run] ' : ''}${tweet.length}/${MAX_TWEET}`);
  console.log(tweet.text.split('\n').map((line) => `  | ${line}`).join('\n'));
  if (DRY_RUN) continue;

  try {
    await waitForUrl(tweet.url);
    const created = await zernio.v2.posts.createPost({
      body: {
        content: tweet.text,
        platforms: [{ platform: 'twitter', accountId }],
        publishNow: true,
      },
    });
    const job = await zernio.v2.waitForJob(`job_post_${created.id}`, { timeoutMs: 300_000 });
    console.log(`  ✓ Published (post ${created.id}, job ${job.status})`);
  } catch (err) {
    if (err instanceof ZernioV2Error && err.code === 'duplicate_content') {
      console.log(`  ↷ Already posted (${err.details?.existingPostId ?? 'existing post'})`);
    } else if (err instanceof ZernioV2JobError) {
      console.error(`  ✗ Publish job ${err.reason}: ${JSON.stringify(err.job)}`);
      failures.push(post.file);
    } else {
      const gate = err instanceof ZernioV2Error && err.details?.paymentReason;
      console.error(`  ✗ ${err?.message ?? err}${gate ? ` [billing gate: ${gate}, ${err.details.dashboardUrl ?? 'see Zernio dashboard'}]` : ''}`);
      failures.push(post.file);
    }
  }
}

if (failures.length) {
  console.error(`Failed to post: ${failures.join(', ')}`);
  process.exit(1);
}
