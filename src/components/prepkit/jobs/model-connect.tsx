"use client";

import { useTranslations } from "next-intl";
import { useCallback, useRef, useState } from "react";

import {
  type InterviewConnection,
  InterviewKeyEntry,
} from "@/lib/prepkit/interview-browser";
import { trpc } from "@/lib/trpc/client";

import { KeyConnect, OpenRouterKeyLink } from "../interview/key-connect";
import { ModelCombobox } from "../interview/model-combobox";

export type ModelConnection = {
  connection: InterviewConnection | null;
  model: string;
};

/**
 * The model picker and the key leaf, for the job and drill flows. The key
 * stays inside `InterviewKeyEntry`; this component only learns whether a
 * connection exists and which model id was chosen.
 */
export function ModelConnect({
  locale,
  owner,
  onChange,
  disabled = false,
}: {
  locale: string;
  owner: string;
  onChange: (value: ModelConnection) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("prepkit.jobs.connect");
  const [model, setModel] = useState("");
  const [connection, setConnection] = useState<InterviewConnection | null>(
    null,
  );
  const [wanted, setWanted] = useState(false);
  const models = trpc.interview.models.useQuery(undefined, {
    enabled: wanted,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const selected = models.data?.models.find((item) => item.id === model);
  // The key leaf clears its key whenever this callback changes, so it must
  // keep one identity for the life of the page: read the latest values
  // through refs instead of closing over them.
  const latest = useRef({ model, connection, onChange });
  latest.current = { model, connection, onChange };
  const pickModel = (id: string) => {
    setModel(id);
    onChange({ connection: latest.current.connection, model: id });
  };
  const onConnection = useCallback((next: InterviewConnection | null) => {
    setConnection(next);
    latest.current.connection = next;
    latest.current.onChange({ connection: next, model: latest.current.model });
  }, []);
  return (
    <section aria-labelledby="pk-job-connect" className="space-y-4">
      <h2 id="pk-job-connect" className="text-base font-semibold">
        {t("title")}
      </h2>
      <p className="text-sm text-pk-ink-muted">{t("intro")}</p>
      <ModelCombobox
        value={model}
        onChange={pickModel}
        options={models.data?.models}
        status={
          models.isError
            ? "error"
            : models.data
              ? "ready"
              : wanted
                ? "loading"
                : "idle"
        }
        stale={models.data?.stale}
        onRequestOptions={() => setWanted(true)}
        onRetry={() => void models.refetch()}
        disabled={disabled}
        locale={locale}
      />
      <KeyConnect>
        <InterviewKeyEntry
          ownerId={owner}
          onConnection={onConnection}
          disabled={disabled}
          keyLink={<OpenRouterKeyLink />}
          testModel={
            selected
              ? { id: selected.id, outputLimit: selected.outputLimit }
              : null
          }
        />
      </KeyConnect>
    </section>
  );
}
