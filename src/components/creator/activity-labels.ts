// Etykiety przycisków akcji. Do modelu zawsze idzie oryginalny tekst z recipe;
// tłumaczona jest tylko etykieta. Nieznane akcje pokazujemy w oryginale.

export const activityLabelKeys = {
  "you decide everything": "youDecideEverything",
  "make it darker": "makeItDarker",
  shorter: "shorter",
  status: "status",
  draft: "draft",
  skip: "skip",
  finish: "finish",
  "you decide": "youDecide",
  "another variant": "anotherVariant",
  "more tension": "moreTension",
  tags: "tags",
  "image prompt": "imagePrompt",
  next: "next",
  continue: "continue",
} as const;

/** Komendy prowadzące kreator dalej: wyróżnione wizualnie w pasku akcji. */
export const primaryActivities: ReadonlySet<string> = new Set(["next"]);

export type ActivityLabelKey = (typeof activityLabelKeys)[keyof typeof activityLabelKeys];

export function activityLabelKey(activity: string): ActivityLabelKey | undefined {
  return Object.hasOwn(activityLabelKeys, activity)
    ? activityLabelKeys[activity as keyof typeof activityLabelKeys]
    : undefined;
}
