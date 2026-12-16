"use client";

// Prompt 71 P7.4: the command palette's "Guides" group. Its rows load with the guide's lazy chunk the first time the
// palette opens (`provideGuideSearch` from the mount); it filters them by what is typed in the palette's own field.
// Choosing a row starts the guide; the runtime closes the palette first.
import { useEffect, useMemo, useRef, useState } from "react";

import {
  type GuideSearchRow,
  requestGuide,
  useGuideSearchLoader,
} from "@/lib/prepkit/guide/bridge";
import { searchGuides } from "@/lib/prepkit/guide/search";

const ROW =
  "flex min-h-11 w-full items-center rounded-pk px-2 text-start text-sm text-pk-ink hover:bg-pk-sunken focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pk-focus";

export function GuidePaletteGroup() {
  const root = useRef<HTMLElement | null>(null);
  const [loaded, setLoaded] = useState<{
    heading: string;
    rows: GuideSearchRow[];
  } | null>(null);
  const [query, setQuery] = useState("");

  const loader = useGuideSearchLoader();

  useEffect(() => {
    let live = true;
    loader?.().then(
      (result) => {
        if (live) setLoaded(result);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [loader]);

  useEffect(() => {
    // The palette's own field: its current text, and each change.
    const field = root.current
      ?.closest("[data-pk-palette]")
      ?.querySelector<HTMLInputElement>("input[name='q']");
    if (field) setQuery(field.value);
    const onInput = () => setQuery(field?.value ?? "");
    field?.addEventListener("input", onInput);
    return () => field?.removeEventListener("input", onInput);
  }, []);

  const rows = useMemo(
    () => (loaded ? searchGuides(loaded.rows, query).slice(0, 5) : []),
    [loaded, query],
  );

  return (
    <section
      ref={root}
      aria-labelledby="pk-palette-guides"
      className="mt-3 border-t border-pk-line pt-3"
      hidden={!loaded || rows.length === 0}
      data-guide-palette
    >
      <h2
        id="pk-palette-guides"
        className="px-2 pb-1 text-xs font-medium text-pk-ink-muted"
      >
        {loaded?.heading}
      </h2>
      <ul className="grid">
        {rows.map((row) => (
          <li key={row.id}>
            <button
              type="button"
              className={ROW}
              onClick={() => requestGuide(row.id, "search")}
              data-guide-palette-row={row.id}
            >
              {row.title}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
