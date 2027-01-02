//==== Regenerates public/humans.txt, public/llms.txt and public/llms-full.txt from the site's own content ====

//==== Usage: bun scripts/generate-site-metadata.mjs   (or `bun run generate:meta`) ====
//==== Run by the pages workflow before the build so every deploy ships files that match the posts, albums and projects. ====

//==== Posts come from src/content/posts with drafts skipped; categories, projects and albums come from src/data. ====
//==== The .ts data files are imported directly, which is why this needs Bun rather than Node. ====
//==== humans.txt is only patched (Last update and Framework); llms.txt and llms-full.txt are rebuilt in full. ====

import { parseFrontmatter } from '@astrojs/markdown-remark';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATEGORY_IDS, CATEGORY_META } from '../src/data/categories.ts';
import { albums } from '../src/data/photos.ts';
import projects from '../src/data/projects.ts';
import { POSTS_DIR, SITE_URL, isPublished, postId } from './lib/post-url.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const POST_FILE = /\.mdx?$/i;

//==== Facts that live nowhere else in the repo; edit here when they change ====
const SITE_NAME = "Arijit's Blog";
const TAGLINE =
  'A personal blog by Arijit Kundu about technology, systems and tools, often built from scratch to see how they work, plus photos from bike rides across Bengal and the North-East, and small reflections on life, habits and slow thinking. Topics include software engineering, system design, authentication, Git workflows, .NET, C++, Rust, reverse engineering, AI agents, travel and philosophy.';
const AUTHOR = {
  name: 'Arijit Kundu',
  location: 'Kolkata, India',
  role: 'Software Engineer at Hyland Software',
  github: 'https://github.com/a1kundu',
  linkedin: 'https://linkedin.com/in/a1kundu',
  x: 'https://x.com/librarijit',
  primaryTechnologies: 'C# .NET, Angular, Python, C++, TypeScript',
  primaryStack: 'C# .NET, Angular, TypeScript',
  secondaryStack: 'Python, Java, Kotlin, C, C++',
  tools: 'Git, SQL Server, Docker, Azure',
  bio: 'Arijit Kundu is a software engineer in Kolkata at Hyland Software, specializing in enterprise software development with C# .NET and Angular. He has experience across multiple technology stacks including Python, Java, Kotlin, C, and C++. He started programming during high school with C/C++ and PHP, did freelance web development, and transitioned to professional software engineering. Outside of work he builds side projects, rides a Royal Enfield Scram 440 across Bengal and the North-East, takes photographs, and writes short reflections.',
};
const SITE_FEATURES = [
  'PWA support',
  'RSS feeds (site-wide and per category)',
  'full-text search',
  'tag and category pages',
  'photo gallery and albums',
  'interactive 360° panorama viewer (Three.js)',
  'code syntax highlighting (Shiki)',
  'Mermaid diagrams',
  'KaTeX math rendering',
  'text-to-speech',
  'emoji reactions',
  'dark/light theme',
];
const ANALYTICS = 'none by default; optional Google Analytics 4 is only active when a measurement ID is configured';

//==== Tuning ====
const SKIP_TAGS = new Set(['personal']);
const TOPIC_TAGS_PER_CATEGORY = 12;
const EXCERPT_MAX = 280;
const ALBUM_SUMMARY_MAX = 240;

//==== Text helpers ====

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

//==== Cuts at a word boundary and marks the cut with an ellipsis ====
function truncate(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${cut.slice(0, at > max * 0.6 ? at : max).trimEnd()}…`;
}

//==== Square brackets in a title would end the Markdown link text early ====
const linkText = (text) => text.replace(/[[\]]/g, '\\$&');

//==== YYYY-MM-DD of a front matter date, read in UTC so the result never depends on the machine's time zone ====
function isoDate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const match = String(value ?? '').match(/^\d{4}-\d{2}-\d{2}/);
  if (!match) throw new Error(`Unreadable post date: ${value}`);
  return match[0];
}

//==== First real paragraph of a post, for the few posts whose description is empty ====
function excerpt(body) {
  for (const block of body.split(/\n\s*\n/)) {
    if (/^\s*(#|>|-|\d+\.|\||<|import |export |```|---)/.test(block)) continue;
    const text = oneLine(block.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, ''));
    if (text.length >= 40) return truncate(text, EXCERPT_MAX);
  }
  return '';
}

//==== Posts ====

function listPostFiles(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return listPostFiles(rel);
    return POST_FILE.test(entry.name) ? [rel] : [];
  });
}

function loadPosts() {
  const posts = listPostFiles(POSTS_DIR).flatMap((file) => {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const { frontmatter: fm, content } = parseFrontmatter(text);
    if (!isPublished(fm)) return [];

    const category = String(fm.category);
    if (!CATEGORY_IDS.includes(category)) throw new Error(`${file}: unknown category "${category}"`);

    const id = postId(file, fm);
    return [
      {
        id,
        url: `${SITE_URL}/posts/${id}/`,
        title: oneLine(fm.title),
        summary: oneLine(fm.description) || excerpt(content),
        date: isoDate(fm.date),
        category,
        tags: Array.isArray(fm.tags) ? fm.tags.map(String) : [],
        project: projects.find((p) => p.id === fm.project),
      },
    ];
  });

  if (posts.length === 0) throw new Error(`No published posts found under ${POSTS_DIR}; refusing to write empty index files`);
  return posts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

const postsIn = (posts, category) => posts.filter((p) => p.category === category);

//==== Most used tags per category, so the topic list follows what is actually written ====
function topTags(posts) {
  const counts = new Map();
  for (const tag of posts.flatMap((p) => p.tags)) {
    if (!SKIP_TAGS.has(tag)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TOPIC_TAGS_PER_CATEGORY)
    .map(([tag]) => tag);
}

//==== Albums, newest first ====

const albumUrl = (album) => `${SITE_URL}/photo-albums/${album.slug}/`;
const albumSummary = (album) => truncate(oneLine(album.description), ALBUM_SUMMARY_MAX);
const sortedAlbums = () => [...albums].filter((a) => a.date).sort((a, b) => b.date.localeCompare(a.date));

//==== Site facts read from the repository ====

//==== "7.4.14" or "^7.4.14" becomes "7.4" ====
function astroVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const match = String(pkg.dependencies?.astro ?? '').match(/(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}` : 'unknown';
}

//==== The date of the commit being built, so rebuilding the same commit gives the same file ====
function lastUpdate() {
  try {
    const date = execFileSync('git', ['log', '-1', '--format=%cs'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) return date;
  } catch {
    //==== No git history available: fall back to today ====
  }
  return new Date().toISOString().slice(0, 10);
}

//==== llms.txt ====

function buildLlms(posts) {
  const out = [];
  out.push(`# ${SITE_NAME}`, '', `> ${TAGLINE}`, '');

  out.push(
    '## About',
    '',
    `- Author: ${AUTHOR.name}`,
    `- Website: ${SITE_URL}`,
    `- GitHub: ${AUTHOR.github}`,
    `- LinkedIn: ${AUTHOR.linkedin}`,
    `- X: ${AUTHOR.x}`,
    `- Location: ${AUTHOR.location}`,
    `- Role: ${AUTHOR.role}`,
    `- Primary Technologies: ${AUTHOR.primaryTechnologies}`,
    '',
  );

  out.push('## Categories', '');
  for (const id of CATEGORY_IDS) {
    const { label, description } = CATEGORY_META[id];
    out.push(`- [${label}](${SITE_URL}/category/${id}/): ${description}`);
  }
  out.push('');

  out.push('## Blog Posts', '');
  for (const id of CATEGORY_IDS) {
    const inCategory = postsIn(posts, id);
    if (inCategory.length === 0) continue;
    out.push(`### ${CATEGORY_META[id].label}`, '');
    for (const p of inCategory) out.push(`- [${linkText(p.title)}](${p.url})${p.summary ? `: ${p.summary}` : ''}`);
    out.push('');
  }

  out.push('## Topics Covered', '');
  for (const id of CATEGORY_IDS) {
    const tags = topTags(postsIn(posts, id));
    if (tags.length > 0) out.push(`- ${CATEGORY_META[id].label}: ${tags.join(', ')}`);
  }
  out.push('');

  out.push('## Projects', '');
  for (const p of projects) out.push(`- [${p.name}](${p.repoUrl}): ${oneLine(p.description)}`);
  out.push('');

  out.push(
    '## Photo Albums',
    '',
    `- [Photo Albums](${SITE_URL}/photo-albums/): Curated albums from bike rides and trips`,
    `- [Photo Gallery](${SITE_URL}/photo-gallery/): Every photo with captions, places, and 360° photospheres`,
  );
  for (const a of sortedAlbums()) out.push(`- [${linkText(oneLine(a.title))}](${albumUrl(a)}): ${albumSummary(a)} (${a.date.slice(0, 7)})`);
  out.push('');

  out.push('## Additional Resources', '', `- [RSS Feed](${SITE_URL}/rss.xml)`);
  for (const id of CATEGORY_IDS) out.push(`- [${CATEGORY_META[id].label} RSS Feed](${SITE_URL}/category/${id}/rss.xml)`);
  out.push(
    `- [Sitemap](${SITE_URL}/sitemap-index.xml)`,
    `- [About Page](${SITE_URL}/about/)`,
    `- [Tags](${SITE_URL}/tags/)`,
    `- [Search](${SITE_URL}/search/)`,
    `- [Full Content Index](${SITE_URL}/llms-full.txt)`,
  );

  return `${out.join('\n')}\n`;
}

//==== llms-full.txt ====

function buildLlmsFull(posts) {
  const out = [];
  out.push(
    `# ${SITE_NAME} — Full Content Index`,
    '',
    `> ${TAGLINE} This file provides comprehensive content summaries for AI agents and language models.`,
    '',
  );

  out.push(
    '## About the Author',
    '',
    AUTHOR.bio,
    '',
    `- Website: ${SITE_URL}`,
    `- GitHub: ${AUTHOR.github}`,
    `- LinkedIn: ${AUTHOR.linkedin}`,
    `- X: ${AUTHOR.x}`,
    `- Primary Stack: ${AUTHOR.primaryStack}`,
    `- Secondary: ${AUTHOR.secondaryStack}`,
    `- Tools: ${AUTHOR.tools}`,
    '',
    '---',
    '',
  );

  out.push('## Categories', '', 'Every post and photo album belongs to one category. Each category has its own page and RSS feed.', '');
  for (const id of CATEGORY_IDS) {
    const { label, description } = CATEGORY_META[id];
    out.push(`- ${label} (${SITE_URL}/category/${id}/): ${description} RSS: ${SITE_URL}/category/${id}/rss.xml`);
  }
  out.push('', '---', '');

  out.push('## Blog Posts (Detailed Summaries)', '');
  let n = 0;
  for (const id of CATEGORY_IDS) {
    const inCategory = postsIn(posts, id);
    if (inCategory.length === 0) continue;
    out.push(`### ${CATEGORY_META[id].label}`, '');
    for (const p of inCategory) {
      out.push(`#### ${++n}. ${p.title}`, `- URL: ${p.url}`, `- Date: ${p.date}`);
      if (p.tags.length > 0) out.push(`- Tags: ${p.tags.join(', ')}`);
      if (p.project) out.push(`- Project: ${p.project.name} (${p.project.repoUrl})`);
      if (p.summary) out.push(`- Summary: ${p.summary}`);
      out.push('');
    }
  }
  out.push('---', '');

  out.push(
    '## Photo Albums',
    '',
    `Curated albums from bike rides and trips, with captions, places, and 360° photospheres rendered in an interactive viewer. Albums are listed at ${SITE_URL}/photo-albums/ and every individual photo is at ${SITE_URL}/photo-gallery/.`,
    '',
  );
  for (const a of sortedAlbums()) {
    out.push(`### ${oneLine(a.title)}`, `- URL: ${albumUrl(a)}`, `- Category: ${a.category}`, `- Date: ${a.date}`);
    if (a.location) out.push(`- Location: ${oneLine(a.location)}`);
    if (a.description) out.push(`- Summary: ${albumSummary(a)}`);
    out.push('');
  }
  out.push('---', '');

  out.push('## Projects', '');
  for (const p of projects) {
    out.push(`### ${p.name}`, `- Repository: ${p.repoUrl}`, `- Tech: ${p.tech.join(', ')}`, `- Description: ${oneLine(p.description)}`, '');
  }
  out.push('---', '');

  out.push(
    '## Site Technical Details',
    '',
    `- Built with: Astro ${astroVersion()} (static site generator)`,
    '- Hosted on: GitHub Pages',
    `- Domain: ${new URL(SITE_URL).host}`,
    `- Features: ${SITE_FEATURES.join(', ')}`,
    '- Content: Markdown/MDX blog posts',
    `- Analytics: ${ANALYTICS}`,
    '',
  );

  out.push('## Additional Resources', '', `- RSS Feed: ${SITE_URL}/rss.xml`);
  out.push(
    `- Sitemap: ${SITE_URL}/sitemap-index.xml`,
    `- About Page: ${SITE_URL}/about/`,
    `- Tags: ${SITE_URL}/tags/`,
    `- Search: ${SITE_URL}/search/`,
    `- Short index: ${SITE_URL}/llms.txt`,
    '',
  );

  out.push(
    '## Contact',
    '',
    'For questions about the content on this blog, reach out via:',
    `- LinkedIn: ${AUTHOR.linkedin}`,
    `- GitHub: ${AUTHOR.github}`,
    `- X: ${AUTHOR.x}`,
  );

  return `${out.join('\n')}\n`;
}

//==== humans.txt ====

//==== Replaces the value of one "Key: value" line and leaves the rest of the file as it was written ====
function setField(text, key, value) {
  const line = new RegExp(`^(${key}:[ \\t]*).*$`, 'm');
  if (!line.test(text)) throw new Error(`humans.txt has no "${key}:" line to update`);
  return text.replace(line, (_, prefix) => `${prefix}${value}`);
}

function patchHumans(file) {
  const current = fs.readFileSync(file, 'utf8');
  return setField(setField(current, 'Last update', lastUpdate()), 'Framework', `Astro ${astroVersion()}`);
}

//==== Run ====

function write(name, content) {
  const file = path.join(PUBLIC_DIR, name);
  const changed = !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content;
  if (changed) fs.writeFileSync(file, content, 'utf8');
  console.log(`${changed ? 'updated  ' : 'unchanged'} public/${name}`);
}

const posts = loadPosts();
write('llms.txt', buildLlms(posts));
write('llms-full.txt', buildLlmsFull(posts));
write('humans.txt', patchHumans(path.join(PUBLIC_DIR, 'humans.txt')));
console.log(`${posts.length} published posts, ${albums.length} albums, ${projects.length} projects`);
