/**
 * Text a field already holds when its component mounts.
 *
 * A browser can autofill, or a visitor can type into, a server-rendered field
 * before React hydrates. That text is in the DOM but not in component state,
 * so the next render would erase it and validation would call the field
 * empty. Forms read it once, after mount, and put it in state.
 */
export function typedBeforeHydration(elementId: string): string {
  if (typeof document === "undefined") return "";
  const node = document.getElementById(elementId);
  return node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement
    ? node.value
    : "";
}
