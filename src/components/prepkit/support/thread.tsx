import type { Locale } from "@/lib/i18n/config";
import type { SupportLabels } from "./types";
export function SupportThread({
  messages,
  locale,
  labels,
}: {
  messages: {
    id: string;
    body: string;
    authorType: "member" | "staff" | "system";
    source: "web" | "email";
    createdAt: Date | string;
  }[];
  locale: Locale;
  labels: SupportLabels;
}) {
  const format = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <ol className="my-6 flex max-w-3xl flex-col gap-4">
      {messages.map((message) => (
        <li
          key={message.id}
          className={`rounded-pk border border-pk-line p-4 ${message.authorType === "staff" ? "ms-6 bg-pk-accent-soft" : "me-6 bg-pk-surface"}`}
        >
          <div className="mb-2 flex flex-wrap gap-3 text-sm text-pk-ink-muted">
            <strong className="text-pk-ink">
              {labels[message.authorType]}
            </strong>
            <time dateTime={new Date(message.createdAt).toISOString()}>
              {format.format(new Date(message.createdAt))}
            </time>
            {message.source === "email" && <span>{labels.viaEmail}</span>}
          </div>
          <p dir="auto" className="whitespace-pre-wrap break-words text-pk-ink">
            {message.body}
          </p>
        </li>
      ))}
    </ol>
  );
}
