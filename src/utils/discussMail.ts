//==== Single place that owns the reply email template used by every discuss / feedback button ====
const OWNER_EMAIL = "mr.kundu.arijit@gmail.com";

interface DiscussMailOptions {
  subject: string;
  prompts: readonly string[];
  title: string;
  url: string;
  //==== Emoji shown before the title in the footer line, for example 📝 for a post or 📷 for a photo ====
  emoji?: string;
}

//==== Prompts for a regular photo in the gallery viewer ====
export const PHOTO_DISCUSS_PROMPTS = [
  "What this photo made me think of:",
  "Something here I'd like to hear more about:",
  "A place like this from my own travels:",
] as const;

//==== Prompts for a 360 panorama, the first two double as feedback on the viewer itself ====
export const PANORAMA_DISCUSS_PROMPTS = [
  "How the 360° view worked on my device and browser:",
  "Anything that felt off or didn't work (drag, zoom, motion):",
  "What this place made me think of:",
] as const;

//==== Prompts for a whole photo album, mostly trips but generic enough for any album ====
export const ALBUM_DISCUSS_PROMPTS = [
  "Which photo or moment stayed with me:",
  "A route, place or tip I'd add:",
  "A similar place or trip from my own life:",
] as const;

//==== Builds a mailto: link with the prompts first and the page link below a divider ====
export function buildDiscussMailto({ subject, prompts, title, url, emoji = "📝" }: DiscussMailOptions): string {
  const body = [
    "Hi 👋 Arijit,",
    "",
    ...prompts.flatMap((prompt) => [prompt, "", ""]),
    "--",
    `${emoji}: ${title}`,
    `🌐: ${url}`,
  ].join("\r\n");
  return `mailto:${OWNER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
