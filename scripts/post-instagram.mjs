// Posts deployed gallery photos to Instagram through Zernio.
//
// Usage: bun scripts/post-instagram.mjs IMG_1.jpg IMG_2.jpg ...
// Env:   ZERNIO_API_KEY (required), ZERNIO_INSTAGRAM_ACCOUNT_ID (optional),
//        DRY_RUN=1 to print captions/URLs without calling Zernio.
//
// Run after the site is deployed: each photo's watermarked image is already public at
// /images/gallery/display/<filename>.jpg, a watermarked JPEG (Instagram does not take WebP).

import Zernio, { ZernioV2Error, ZernioV2JobError } from '@zernio/node';
import photos from '../src/data/photos.ts';

const SITE_URL = 'https://arijitk.in';
const MAX_HASHTAGS = 30;
const MAX_CAPTION = 2200;
const DRY_RUN = process.env.DRY_RUN === '1';

const filenames = process.argv.slice(2);
if (filenames.length === 0) {
  console.log('No gallery photos to post.');
  process.exit(0);
}

if (!DRY_RUN && !process.env.ZERNIO_API_KEY) {
  console.log('ZERNIO_API_KEY secret not configured — skipping Instagram posting.');
  process.exit(0);
}

function hashtag(tag) {
  const cleaned = tag
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1)))
    .join('');
  return cleaned ? `#${cleaned}` : '';
}

function buildCaption(photo) {
  const lines = [photo.caption];
  if (photo.description) lines.push('', photo.description);
  if (photo.place) lines.push('', `📍 ${photo.place}`);
  if (photo.camera) lines.push(`📷 ${photo.camera}`);
  lines.push('', `${SITE_URL}/photo-gallery/${photo.slug}/`);

  const tags = [...new Set((photo.tags ?? []).map(hashtag).filter(Boolean))].slice(0, MAX_HASHTAGS);
  if (tags.length) lines.push('', tags.join(' '));

  return lines.join('\n').slice(0, MAX_CAPTION);
}

// The deploy job reports success before the CDN may serve the new files
async function waitForUrl(url) {
  for (let attempt = 1; attempt <= 10; attempt++) {
    const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
    if (res?.ok) return;
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`Image not publicly available: ${url}`);
}

const zernio = DRY_RUN ? null : new Zernio();
let accountId = process.env.ZERNIO_INSTAGRAM_ACCOUNT_ID;
if (!DRY_RUN && !accountId) {
  const accounts = await zernio.v2.accounts.listAccounts({ query: { platform: 'instagram' } });
  accountId = accounts.data?.[0]?.id;
  if (!accountId) throw new Error('No connected Instagram account found in Zernio.');
}

const byFilename = new Map(photos.map((p) => [p.filename, p]));
const failures = [];

for (const filename of filenames) {
  console.log(`Posting: ${filename}`);
  const photo = byFilename.get(filename);

  if (!photo) {
    console.warn('  ! Not listed in src/data/photos.ts — skipping');
    continue;
  }
  if (photo.panorama) {
    console.log('  ↷ 360° panorama — skipping');
    continue;
  }

  const imageUrl = `${SITE_URL}/images/gallery/display/${encodeURIComponent(filename)}.jpg`;
  const caption = buildCaption(photo);

  if (DRY_RUN) {
    console.log(`  [dry run] ${imageUrl}\n${caption}\n`);
    continue;
  }

  try {
    await waitForUrl(imageUrl);
    const created = await zernio.v2.posts.createPost({
      body: {
        content: caption,
        mediaItems: [{ type: 'image', url: imageUrl, altText: photo.alt ?? photo.caption }],
        platforms: [{ platform: 'instagram', accountId }],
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
      failures.push(filename);
    } else {
      console.error(`  ✗ ${err?.message ?? err}`);
      failures.push(filename);
    }
  }
}

if (failures.length) {
  console.error(`Failed to post: ${failures.join(', ')}`);
  process.exit(1);
}
