import { getCollection } from "astro:content";
import type { CollectionEntry } from "astro:content";
import photos, { albums } from "../data/photos";
import type { Album, GalleryPhoto } from "../data/photos";
import type { Category } from "../data/categories";

export type FeedItem =
  | { kind: "post"; date: Date; category: Category; post: CollectionEntry<"posts"> }
  | { kind: "album"; date: Date; category: Category; album: Album; coverPhoto: GalleryPhoto | undefined };

//==== Builds the newest-first feed of posts and albums, optionally limited to one category ====
export async function getFeedItems(category?: Category): Promise<FeedItem[]> {
  const posts = await getCollection(
    "posts",
    ({ data }) => import.meta.env.DEV || import.meta.env.PUBLIC_LOCAL_DEV === "true" || !data.draft,
  );

  const items: FeedItem[] = [
    ...posts.map((post) => ({ kind: "post" as const, date: post.data.date, category: post.data.category, post })),
    ...albums
      .filter((album) => album.date)
      .map((album) => {
        const coverSlug = album.coverSlug ?? album.photoSlugs[0];
        const coverPhoto = photos.find((p) => p.slug === coverSlug);
        return { kind: "album" as const, date: new Date(album.date!), category: album.category, album, coverPhoto };
      }),
  ];

  return items
    .filter((item) => !category || item.category === category)
    .sort((a, b) => b.date.valueOf() - a.date.valueOf());
}
