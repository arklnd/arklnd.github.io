//==== Single source of truth for post and album categories ====
export const CATEGORY_IDS = ["engineering", "travel", "philosophy", /*"cooking"*/] as const;

export type Category = (typeof CATEGORY_IDS)[number];

//==== discussPrompts seed the "Discuss this post" email body with three category-specific prompts ====
export const CATEGORY_META: Record<
  Category,
  { label: string; description: string; discussPrompts: [string, string, string] }
> = {
  engineering: {
    label: "Engineering",
    description: "Software, systems and tools, often built from scratch to see how they work.",
    discussPrompts: [
      "What I'd do differently:",
      "What I'd challenge, or think is wrong:",
      "My own experience with this:",
    ],
  },
  travel: {
    label: "Travel",
    description: "Bike rides and trips across Bengal and the North-East, with plans, notes and photo albums.",
    discussPrompts: [
      "A route or stop I'd add:",
      "A tip from my own ride:",
      "A question for you:",
    ],
  },
  philosophy: {
    label: "Philosophy",
    description: "Reflections and small observations on life, habits and slow thinking.",
    discussPrompts: [
      "What this made me think of:",
      "Where I disagree:",
      "A habit or idea that worked for me:",
    ],
  },
  /*cooking: {
    label: "Cooking",
    description: "Recipes, cooking experiments and culinary adventures.",
    discussPrompts: [
      "A recipe I'd try:",
      "A tip from my own cooking:",
      "A question for you:",
    ],
  },*/
};

//==== Narrows an arbitrary string to a known category ====
export function isCategory(value: string): value is Category {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}
