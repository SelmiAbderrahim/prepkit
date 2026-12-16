type Editorial = { locales?: Record<string, { summary?: string }> } | null;
type Entry = { sourceId: string; sourceKey: string; editorial?: Editorial };
export const boilerplateLocales: (
  editorial: Editorial | undefined,
  sentences: Record<string, readonly string[]>,
) => string[];
export const summaryBoilerplateProblems: (input: {
  sentences: Record<string, readonly string[]>;
  editorial: { entries: Entry[] };
  queue: { entries: { sourceId: string; sourceKey: string }[] };
}) => string[];
