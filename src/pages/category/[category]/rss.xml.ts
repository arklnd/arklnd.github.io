import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { CATEGORY_IDS, CATEGORY_META } from "../../../data/categories";
import type { Category } from "../../../data/categories";
import { getFeedItems } from "../../../utils/feed";

export function getStaticPaths() {
  return CATEGORY_IDS.map((category) => ({ params: { category } }));
}

export async function GET(context: APIContext) {
  const category = context.params.category as Category;
  const { label, description } = CATEGORY_META[category];
  const siteUrl = context.site!.toString().replace(/\/$/, "");

  const items = (await getFeedItems(category)).map((item) =>
    item.kind === "post"
      ? {
          title: item.post.data.title,
          pubDate: item.date,
          description: item.post.data.description,
          link: `/posts/${item.post.id}`,
          author: item.post.data.author,
          categories: item.post.data.tags,
        }
      : {
          title: `📷 ${item.album.title}`,
          pubDate: item.date,
          description: item.album.description?.split("\n")[0] ?? `${item.album.photoSlugs.length} photos`,
          link: `/photo-albums/${item.album.slug}`,
          content: item.coverPhoto
            ? `<img src="${siteUrl}/images/gallery/og/${item.coverPhoto.filename}.jpg" alt="${item.album.title}" />`
            : undefined,
        },
  );

  return rss({
    title: `${label} — Arijit's Blog`,
    description,
    site: context.site!,
    items,
    customData: `<language>en-us</language>
<managingEditor>Arijit Kundu</managingEditor>
<webMaster>Arijit Kundu</webMaster>`,
  });
}
