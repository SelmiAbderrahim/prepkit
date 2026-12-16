import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations:
    (namespace: string) => (key: string, values?: Record<string, unknown>) =>
      `${namespace}.${key}${values ? ` ${JSON.stringify(values)}` : ""}`,
}));

import { describedBy, fieldIds } from "@/lib/prepkit/form-validation";

import {
  CharacterCounter,
  ErrorSummary,
  FieldError,
  useFieldErrors,
} from "./form-validation";

const ORDER = ["subject", "message"] as const;
type Name = (typeof ORDER)[number];
const controlId = (name: Name) => fieldIds("demo", name).control;

function Demo() {
  const { errors, report, clear } = useFieldErrors(ORDER, controlId);
  const [summary, setSummary] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const invalid = report({
          message: message.length < 20 ? "tooShort" : undefined,
          subject: "required",
        });
        setSummary(invalid ? "Fix the fields" : null);
      }}
    >
      <ErrorSummary
        message={summary}
        items={ORDER.filter((name) => errors[name]).map((name) => ({
          id: controlId(name),
          label: `label-${name}`,
        }))}
      />
      {ORDER.map((name) => {
        const ids = fieldIds("demo", name);
        return (
          <div key={name}>
            <label htmlFor={ids.control}>{name}</label>
            <input
              id={ids.control}
              value={name === "message" ? message : undefined}
              onChange={(event) => {
                if (name === "message") setMessage(event.target.value);
                clear(name);
              }}
              aria-invalid={errors[name] ? true : undefined}
              aria-describedby={describedBy(errors[name] && ids.error)}
            />
            <FieldError id={ids.error} message={errors[name]} />
          </div>
        );
      })}
      <CharacterCounter
        id={fieldIds("demo", "message").counter}
        length={message.length}
        min={20}
        max={40}
      />
      <button type="submit">send</button>
    </form>
  );
}

describe("shared form validation pieces (SF.5)", () => {
  it.each(["ltr", "rtl"] as const)(
    "marks fields, summarises, and focuses the first invalid one (%s)",
    (dir) => {
      document.documentElement.dir = dir;
      render(<Demo />);
      expect(screen.queryByRole("alert")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "send" }));
      const subject = screen.getByLabelText("subject");
      expect(subject).toHaveFocus();
      expect(subject).toHaveAttribute("aria-invalid", "true");
      expect(subject).toHaveAttribute("aria-describedby", "demo-subject-error");
      expect(screen.getByText("required")).toHaveAttribute(
        "id",
        "demo-subject-error",
      );
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("Fix the fields");
      const link = screen.getByRole("link", { name: "label-message" });
      expect(link).toHaveAttribute("href", "#demo-message");
      fireEvent.click(link);
      expect(screen.getByLabelText("message")).toHaveFocus();
      // Typing clears only that field's error.
      fireEvent.change(subject, { target: { value: "x" } });
      expect(subject).not.toHaveAttribute("aria-invalid");
      expect(subject).not.toHaveAttribute("aria-describedby");
      expect(screen.getByLabelText("message")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      document.documentElement.dir = "";
    },
  );

  it("reserves the error line even without a message", () => {
    const { container } = render(<FieldError id="e1" message={null} />);
    const line = container.querySelector("#e1");
    expect(line).toHaveClass("min-h-5");
    expect(line).toBeEmptyDOMElement();
  });

  it("keeps an empty summary hidden and out of the alert role", () => {
    const { container } = render(<ErrorSummary message={null} />);
    expect(container.firstElementChild).toHaveClass("sr-only");
    expect(screen.queryByRole("alert")).toBeNull();
    render(<ErrorSummary message="Offline" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Offline");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("announces counter thresholds politely, not every keystroke", () => {
    const { rerender, container } = render(
      <CharacterCounter id="c" length={0} min={5} max={40} />,
    );
    const live = container.querySelector("[aria-live=polite]");
    const visible = container.querySelector("[aria-hidden]");
    expect(visible).toHaveTextContent(
      'prepkit.ui.form.counterOf {"count":0,"max":40}',
    );
    expect(live).toBeEmptyDOMElement();
    act(() =>
      rerender(<CharacterCounter id="c" length={2} min={5} max={40} />),
    );
    expect(live).toHaveTextContent('prepkit.ui.form.counterShort {"count":3}');
    // Another keystroke in the same stage keeps the first message.
    act(() =>
      rerender(<CharacterCounter id="c" length={3} min={5} max={40} />),
    );
    expect(live).toHaveTextContent('prepkit.ui.form.counterShort {"count":3}');
    act(() =>
      rerender(<CharacterCounter id="c" length={6} min={5} max={40} />),
    );
    expect(live).toHaveTextContent("prepkit.ui.form.counterOk");
    act(() =>
      rerender(<CharacterCounter id="c" length={31} min={5} max={40} />),
    );
    expect(live).toHaveTextContent('prepkit.ui.form.counterNear {"count":9}');
    act(() =>
      rerender(<CharacterCounter id="c" length={42} min={5} max={40} />),
    );
    expect(live).toHaveTextContent('prepkit.ui.form.counterOver {"count":2}');
    expect(visible).toHaveClass("text-pk-danger");
    act(() =>
      rerender(<CharacterCounter id="c" length={0} min={5} max={40} />),
    );
    expect(live).toBeEmptyDOMElement();
  });

  it("shows a plain count when there is no maximum", () => {
    render(<CharacterCounter id="c" length={7} />);
    expect(
      screen.getByText('prepkit.ui.form.counterCount {"count":7}'),
    ).toBeInTheDocument();
  });
});
