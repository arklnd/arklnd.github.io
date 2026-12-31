//==== Single source of truth for post and album categories ====
export const CATEGORY_IDS = ["engineering", "travel", "philosophy"] as const;

export type Category = (typeof CATEGORY_IDS)[number];

export const CATEGORY_META: Record<Category, { label: string; description: string }> = {
  engineering: {
    label: "Engineering",
    description: "Software, systems and tools, often built from scratch to see how they work.",
  },
  travel: {
    label: "Travel",
    description: "Bike rides and trips across Bengal and the North-East, with plans, notes and photo albums.",
  },
  philosophy: {
    label: "Philosophy",
    description: "Reflections and small observations on life, habits and slow thinking.",
  },
};

//==== Narrows an arbitrary string to a known category ====
export function isCategory(value: string): value is Category {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}
