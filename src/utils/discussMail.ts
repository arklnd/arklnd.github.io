//==== Single place that owns the reply email template used by every discuss / feedback button ====
const OWNER_EMAIL = "mr.kundu.arijit@gmail.com";

interface DiscussMailOptions {
  subject: string;
  prompts: readonly string[];
  title: string;
  url: string;
  //==== Word shown before the title in the footer line, for example "Post" or "Photo" ====
  label?: string;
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

//==== Builds a mailto: link with the prompts first and the page link below a divider ====
export function buildDiscussMailto({ subject, prompts, title, url, label = "Post" }: DiscussMailOptions): string {
  const body = [
    "Hi 👋 Arijit,",
    "",
    ...prompts.flatMap((prompt) => [prompt, "", ""]),
    "--",
    `${label}: ${title}`,
    url,
  ].join("\r\n");
  return `mailto:${OWNER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
