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
  "user persona": "userPersona",
  next: "next",
  continue: "continue",
  // Small Card (minimal) i kompresor
  go: "go",
  "more specific tags": "moreSpecificTags",
  "another first message": "anotherFirstMessage",
  "restore what you dropped": "restoreDropped",
  "even shorter": "evenShorter",
  // Modyfikator karty
  "apply the changes": "applyChanges",
  "keep thinking": "keepThinking",
  "other proposals": "otherProposals",
  // Kreator świata
  more: "more",
} as const;

/** Komendy prowadzące kreator dalej: wyróżnione wizualnie. */
export const primaryActivities: ReadonlySet<string> = new Set(["next", "go"]);

/**
 * Komendy przebiegu (decyzja autora): przyciski nad „Wyślij”, nie w górnym pasku akcji -
 * „Dalej” (next / go) jako główny, „Dokończ uciętą odpowiedź” (continue) obok.
 */
export const flowActivities: readonly string[] = ["next", "go", "continue"];

export type ActivityLabelKey = (typeof activityLabelKeys)[keyof typeof activityLabelKeys];

export function activityLabelKey(activity: string): ActivityLabelKey | undefined {
  return Object.hasOwn(activityLabelKeys, activity)
    ? activityLabelKeys[activity as keyof typeof activityLabelKeys]
    : undefined;
}
