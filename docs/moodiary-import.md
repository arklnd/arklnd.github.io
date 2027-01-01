# Moodiary import

Push a Moodiary Markdown export to `moodiary/` at the repository root and the deploy workflow turns it
into posts. The `moodiary-import` job in `.github/workflows/deploy.yml` (defined in `_moodiary-import.yml`) runs first, converts only the
files added or modified in that push, commits the result as `github-actions[bot]` and hands that commit
to the build, so one run deploys the converted posts.

## Exporting from Moodiary

- Export as Markdown with **Merge into one file** off: a merged file holds one front matter block per entry,
  and only the first is read.
- Keep the media option on **Embed images** so the `assets/` folder is included.
- Turn **Date and weather** off if you do not want the meta line (the converter removes it anyway).
- Commit the files as exported, either a `.zip` or the extracted `.md` files with their `assets/` folder:

```
moodiary/
├── 2026-12-18.md
├── 2026-12-19.md
├── assets/image/...        (next to the .md files that use them)
└── moodiary-markdown-20261221-100000.zip
```

`README.md` files and anything inside an `assets/` folder are ignored.

## What the converter writes

`bun scripts/moodiary-to-posts.mjs [files...]` creates `src/content/posts/NNN__slug.md` with the next free
index, copies images to `public/images/moodiary/<slug>/` and video, audio and attachments to
`public/media/moodiary/<slug>/`.

| Moodiary | Post |
|---|---|
| `time` | `date`, the entry's own calendar day |
| `tags` | `tags`, lowercased and hyphenated, plus `personal` |
| `category` | used only if it is one of the site categories, otherwise `philosophy` |
| `id`, `mood`, `weather`, `position` | dropped (`id` is kept as `moodiaryId` to find the post again) |
| no title | see below |
| no description | the first paragraph, cut at 160 characters |

Every new post starts as **`draft: true`**, so nothing goes live until you set `draft: false`.

The title is the first of: `title` in the front matter, a leading `# Heading` (removed from the body), a
file name you wrote yourself, the first sentence of the entry. Moodiary's default file name, the date plus
the first characters of the entry, is recognised and not used as a title.

Body rewrites: `$` is escaped so prices are not read as math, `==x==` becomes `<mark>x</mark>`, `[[link]]`
becomes plain text, headings move down a level when the body has an `h1`, images, videos, audio and files
point at the copies under `public/`. A referenced file that is missing from the export is dropped with a
warning.

## Overriding the result

Add any of these to the entry's front matter before pushing: `title`, `description`, `category`,
`draft`, `image`, `slug` (file name only), `date`.

## Editing posts afterwards

Converting an entry again, because you pushed a changed export, refreshes the body, `date` and `tags` of the
existing post and keeps everything else in its front matter (`title`, `description`, `category`, `draft`,
extra keys). Moodiary's own `id` decides which post an entry maps to, or the path of the file when the
front matter has no `id`.

## Notes

- A failed import does not block the deploy; `build` runs either way.
- The indexing notification only looks at the commit you pushed, so converted posts are not submitted by
  the run that created them. Editing a post in a later commit, for example setting `draft: false`, is.
- X posting (`post-x` job, `scripts/post-x.mjs`) tweets a `philosophy` or `engineering` post once, when it first goes live: a new
  file without `draft: true`, or a draft that loses `draft: true`. Imports start as drafts, so the bot commit
  tweets nothing; removing `draft: true` in a later commit does. An entry exported with `draft: false` is
  tweeted by the run that imported it, because the job reads the bot commit too.
- Imports default to `philosophy`, so publishing any imported entry tweets it. `travel` is the only site category
  that is not tweeted, so an entry that should stay unshared needs `category: travel` in the export's front matter
  or to stay a draft. The list lives in `X_CATEGORIES` in `scripts/post-x.mjs`.
- The tweet links to the post's URL at the moment it goes live. Set the final file name before removing
  `draft: true`: renaming a live post later is not tweeted again, but it breaks the link that was tweeted.
- The raw export stays in `moodiary/` and in git history, including `mood`, `weather` and `position`.
  Leave **Include location** off in Moodiary if you do not want coordinates in the repository.
- Local run: `bun scripts/moodiary-to-posts.mjs` converts everything under `moodiary/`.
