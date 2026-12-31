import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";
import { CATEGORY_IDS } from "./data/categories";

/**
 * Post files may carry a leading ordering index (e.g. `1__foo.md`, `102__bar.mdx`).
 * The index is stripped from the entry id so it never shows up in URLs, links, or feeds.
 */
const INDEX_PREFIX = /^\d+__/;

const postId = ({ entry, data }: { entry: string; data: Record<string, unknown> }) => {
  if (typeof data.slug === "string" && data.slug) return data.slug;
  return entry
    .replace(/\.[^./\\]+$/, "")
    .split(/[\\/]/)
    .map((segment) =>
      segment
        .replace(INDEX_PREFIX, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
        .replace(/ /g, "-"),
    )
    .join("/");
};

const posts = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/posts", generateId: postId }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    /** Last modified date — used for dateModified in structured data and article:modified_time OG tag */
    lastModified: z.coerce.date().optional(),
    /***==== Category of the post, see src/data/categories.ts ====***/
    category: z.enum(CATEGORY_IDS),
    /** Tags for content clustering, topical authority, and structured data keywords */
    tags: z.array(z.string()).default([]),
    /** OG image path (relative to public/) for social sharing and structured data */
    image: z.string().optional(),
    /** Post author — defaults to site owner */
    author: z.string().default("Arijit Kundu"),
    /** Exclude draft posts from production builds and sitemap */
    draft: z.boolean().default(false),
    /** ID from src/data/projects.ts — links this post to a project */
    project: z.string().optional(),
  }),
});

export const collections = { posts };
