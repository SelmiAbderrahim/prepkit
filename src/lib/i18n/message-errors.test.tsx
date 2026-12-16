import { render, screen } from "@testing-library/react";
import { useTranslations } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ClientMessages } from "@/components/providers";
import {
  MissingMessageError,
  messageErrorHandlers,
  readableFallback,
  resetMessageErrorLog,
  strictMessagesEnabled,
} from "./message-errors";

const missing = {
  code: "MISSING_MESSAGE",
  message:
    "MISSING_MESSAGE: Could not resolve `prepkit.console.work.fields.publisher` in messages for locale `en`.",
};

afterEach(() => {
  vi.restoreAllMocks();
  resetMessageErrorLog();
});

describe("strictMessagesEnabled", () => {
  it("is strict in tests and CI, lenient in production", () => {
    expect(strictMessagesEnabled({ NODE_ENV: "test" })).toBe(true);
    expect(strictMessagesEnabled({ NODE_ENV: "production", CI: "true" })).toBe(
      true,
    );
    expect(strictMessagesEnabled({ NODE_ENV: "production", CI: "1" })).toBe(
      true,
    );
    expect(strictMessagesEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(strictMessagesEnabled({ NODE_ENV: "production", CI: "false" })).toBe(
      false,
    );
    expect(strictMessagesEnabled({ NODE_ENV: "development", CI: "0" })).toBe(
      false,
    );
    // Vitest itself runs with NODE_ENV=test.
    expect(strictMessagesEnabled()).toBe(true);
  });
});

describe("messageErrorHandlers", () => {
  it("throws on a missing message when strict", () => {
    const handlers = messageErrorHandlers(true);
    expect(() => handlers.onError(missing)).toThrow(MissingMessageError);
    expect(() =>
      handlers.getMessageFallback({
        namespace: "prepkit.console.work",
        key: "fields.publisher",
        error: missing,
      }),
    ).toThrow("Missing translation: prepkit.console.work.fields.publisher");
  });

  it("logs other errors without throwing, even when strict", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const formatting = { code: "FORMATTING_ERROR", message: "bad" };
    messageErrorHandlers(true).onError(formatting);
    expect(log).toHaveBeenCalledWith(formatting);
    expect(
      messageErrorHandlers(true).getMessageFallback({
        key: "x",
        error: formatting,
      }),
    ).toBe("x");
  });

  it("keeps a production fallback for a missing message", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const handlers = messageErrorHandlers(false);
    expect(() => handlers.onError(missing)).not.toThrow();
    expect(log).toHaveBeenCalledOnce();
    expect(
      handlers.getMessageFallback({
        namespace: "prepkit.console.work",
        key: "fields.publisher",
        error: missing,
      }),
    ).toBe("Publisher");
  });

  it("logs one missing key once, however often it renders (prompt 70 P0-3)", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    for (let render = 0; render < 5; render++) {
      const handlers = messageErrorHandlers(false);
      handlers.onError(missing);
      handlers.onError({ ...missing, message: `${missing.message} other` });
    }
    expect(log).toHaveBeenCalledTimes(2);
  });

  it("falls back to English text, then to words, never to the dotted path", () => {
    const english = (path: string) =>
      path === "prepkit.jobs.practice.back" ? "Back to the job" : undefined;
    const handlers = messageErrorHandlers(false, { lookup: english });
    expect(
      handlers.getMessageFallback({
        namespace: "prepkit.jobs.practice",
        key: "back",
        error: missing,
      }),
    ).toBe("Back to the job");
    expect(readableFallback("prepkit.shell.boundary.notFoundTitle")).toBe(
      "Not found title",
    );
    expect(readableFallback("prepkit.x.snake_case-key")).toBe("Snake case key");
    expect(readableFallback("prepkit.x.y")).not.toContain(".");
  });
});

// The namespace exists; only the leaf the editor asks for is missing.
const messages = {
  prepkit: { console: { work: { fields: { title: "Title" } } } },
};

function Label() {
  const t = useTranslations("prepkit.console.work");
  return <span>{t("fields.publisher")}</span>;
}

describe("client provider", () => {
  it("fails a strict render that looks up a missing key", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() =>
      render(
        <ClientMessages locale="en" messages={messages} strict>
          <Label />
        </ClientMessages>,
      ),
    ).toThrow(
      /^Missing translation: .*prepkit\.console\.work\.fields\.publisher/,
    );
  });

  it("renders the fallback outside strict mode", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ClientMessages locale="en" messages={messages}>
        <Label />
      </ClientMessages>,
    );
    expect(screen.getByText("Publisher")).toBeInTheDocument();
    expect(
      screen.queryByText("prepkit.console.work.fields.publisher"),
    ).not.toBeInTheDocument();
  });

  it("lets a caller still override the handlers", () => {
    const onError = vi.fn();
    render(
      <ClientMessages
        locale="en"
        messages={messages}
        strict
        onError={onError}
        getMessageFallback={() => "Publisher"}
      >
        <Label />
      </ClientMessages>,
    );
    expect(onError).toHaveBeenCalledOnce();
    expect(screen.getByText("Publisher")).toBeInTheDocument();
  });
});
