// Prompt 71 P7.2, ported from Pulsy `lib/guide/dom.ts`. The live guide's thin layer over the page (decision 5): it finds `[data-guide]`, says which targets are on the
// page, measures one, brings one into view and watches for changes. Every PrepKit-specific way of telling an open
// dialog, a popup, a skeleton or fixed chrome lives here; every rule of a guide is in `engine.ts`. Nothing here runs
// while no guide runs.
import { GUIDE_ATTRIBUTE, GUIDE_HANDS_OFF_ATTRIBUTE } from "./entry";
import type { Box } from "./place";
import {
  LIVE_GUIDE_TARGETS,
  type LiveGuideTarget,
  isLiveGuideTarget,
  liveGuideSelector,
} from "./targets";
import { LIVE_GUIDE_DOABLE_KINDS, type LiveGuideValuePredicate } from "./types";

/** Key presses the guide sends itself (a menu opened as a keyboard would, a tooltip closed): never the person's. */
const guideEvents = new WeakSet<Event>();
/** Whether an event is one the guide sent, not the person's press or typing. */
export function isGuideEvent(event: Event): boolean {
  return guideEvents.has(event);
}
function sendKey(at: EventTarget, init: KeyboardEventInit): void {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  guideEvents.add(event);
  at.dispatchEvent(event);
}

/** The guide's own parts: never a target, never "outside" a dialog (`isToastInteraction`). */
export const GUIDE_LAYER_SELECTOR = "[data-guide-layer]";

/** The key area (BYOK): never focused, read, filled or pressed by the guide. */
export const GUIDE_HANDS_OFF_SELECTOR = `[${GUIDE_HANDS_OFF_ATTRIBUTE}]`;

/** Whether an element is in the key area, where the guide keeps its hands off. */
export function isHandsOff(element: Element | null | undefined): boolean {
  return Boolean(element?.closest(GUIDE_HANDS_OFF_SELECTOR));
}

/** jsdom lays nothing out: a test's element is shown unless it or an ancestor says otherwise. */
const NO_LAYOUT =
  typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);

/** Radix dialogs, alert dialogs and sheets that are open (a closing one is `data-state="closed"`). */
export const OPEN_WINDOW_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';
/** What a control opened over the page: Radix popper content (menus, selects, popovers, combobox, date picker). */
export const OPEN_POPUP_SELECTOR =
  '[data-radix-popper-content-wrapper], [role="menu"][data-state="open"], [role="listbox"]';
/** The page is still arriving: the shared skeletons and busy regions. */
export const ARRIVING_SELECTOR =
  '[data-skeleton], [data-route-skeleton], [aria-busy="true"]:not(button):not([role="combobox"])';

function drawn(element: Element): boolean {
  if (!element.isConnected || typeof window === "undefined") return false;
  if (element.closest(`[hidden], [inert], ${GUIDE_LAYER_SELECTOR}`))
    return false;
  // A dialog, sheet or menu in its closing movement still draws its content: it is gone.
  if (
    element.closest(
      '[role="dialog"][data-state="closed"], [role="alertdialog"][data-state="closed"], [role="menu"][data-state="closed"]',
    )
  )
    return false;
  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  if (NO_LAYOUT) return true;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

/**
 * The open dialogs and sheets, the guide's card excluded, in document order (the last is on top). A popover (a Radix
 * popper with `role="dialog"`: the date picker) is a popup a control opened, not a window.
 */
export function openWindows(root: ParentNode = document): HTMLElement[] {
  return Array.from(
    root.querySelectorAll<HTMLElement>(OPEN_WINDOW_SELECTOR),
  ).filter(
    (element) =>
      !element.closest(GUIDE_LAYER_SELECTOR) &&
      !element.closest("[data-radix-popper-content-wrapper]"),
  );
}

/** The open window (dialog or sheet) an element is in, or `null` on the page. */
export function windowOf(element: Element): HTMLElement | null {
  for (const window_ of openWindows().reverse())
    if (window_.contains(element)) return window_;
  return null;
}

/** The Cmd/Ctrl+K palette (`data-palette`). */
export const PALETTE_SELECTOR = "[data-pk-palette]";

/**
 * Closes what closes without loss (ticket 6): an open menu, select, popover or combobox list, and with `palette` the
 * search palette, each with Escape as the person would. Never a form dialog or a sheet: those close only through their
 * own close control (`closeTopWindowForPerson`).
 */
export function closeLeftoverPopups(
  options: { palette?: boolean } = {},
  root: ParentNode = document,
): void {
  if (typeof document === "undefined") return;
  const pressEscape = () => {
    const at =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : document.body;
    sendKey(at, { key: "Escape", code: "Escape" });
  };
  for (let turn = 0; turn < 4; turn += 1) {
    const popup = Array.from(root.querySelectorAll(OPEN_POPUP_SELECTOR)).some(
      (element) => !element.closest(GUIDE_LAYER_SELECTOR) && drawn(element),
    );
    const palette =
      options.palette === true &&
      topWindow(root)?.matches(PALETTE_SELECTOR) === true;
    if (!popup && !palette) return;
    pressEscape();
  }
}

/** The fixed chrome the card never covers: the sticky header, the phone's tab bar, and the header and close control of the window the target is in. */
export function chromeBoxes(
  target: Element | null,
  root: ParentNode = document,
): Box[] {
  if (typeof window === "undefined") return [];
  const out: Element[] = [];
  const add = (element: Element | null | undefined) => {
    if (element && drawn(element)) out.push(element);
  };
  const within = target ? windowOf(target) : null;
  if (!within) {
    for (const element of Array.from(
      root.querySelectorAll("header.sticky, [data-pk-bottom-bar]"),
    ))
      add(element);
    const sidebar = root.querySelector("[data-pk-sidebar]");
    if (!(target && sidebar?.contains(target))) add(sidebar);
  } else {
    for (const element of Array.from(
      within.querySelectorAll(
        "[data-overlay-close], [data-window-header], [data-window-footer]",
      ),
    ))
      add(element);
  }
  return out.map(boxOf);
}

/** The dialog or sheet on top, where the card and the toasts stand while it is open (decision 7). */
export function topWindow(root: ParentNode = document): HTMLElement | null {
  return openWindows(root).at(-1) ?? null;
}

/**
 * Closes the top window (a dialog or sheet, never a question in an alert dialog) with its own close button, as the
 * person would: for "Do it for me" on a step whose control that window covers. Closing writes nothing; a changed draft
 * still asks before it is discarded. `false` when there is none to close.
 */
export function closeTopWindowForPerson(root: ParentNode = document): boolean {
  const top = topWindow(root);
  if (!top || top.getAttribute("role") !== "dialog") return false;
  const close = top.querySelector<HTMLElement>(
    "[data-overlay-close], [data-pk-sheet-close]",
  );
  if (!close) return false;
  close.click();
  return true;
}

/**
 * Whether an element is behind the open dialog: Radix hides everything but the top dialog and the popups it opened
 * (`aria-hidden` on the rest), so a drawn element outside them is on this screen but not usable now.
 */
export function isBehindWindow(
  element: Element,
  root: ParentNode = document,
): boolean {
  const top = topWindow(root);
  if (!top) return false;
  if (top.contains(element) || element.closest(OPEN_POPUP_SELECTOR))
    return false;
  return true;
}

/** Whether an element is on the page for the person: drawn and not behind an open dialog. */
export function isShown(element: Element): boolean {
  return drawn(element) && !isBehindWindow(element);
}

/** The element of a target: the first one shown, in the document's order (a row at `lg`+ and its card below). */
export function findTarget(
  name: LiveGuideTarget,
  root: ParentNode = document,
): HTMLElement | null {
  for (const element of Array.from(
    root.querySelectorAll<HTMLElement>(liveGuideSelector(name)),
  )) {
    if (isShown(element)) return element;
  }
  return null;
}

function namedTargets(
  root: ParentNode,
  keep: (element: HTMLElement) => boolean,
): Set<LiveGuideTarget> {
  const found = new Set<LiveGuideTarget>();
  for (const element of Array.from(
    root.querySelectorAll<HTMLElement>(`[${GUIDE_ATTRIBUTE}]`),
  )) {
    const name = element.getAttribute(GUIDE_ATTRIBUTE);
    if (isLiveGuideTarget(name) && !found.has(name) && keep(element))
      found.add(name);
  }
  return found;
}

/** The registry's targets that are on the page now. */
export function presentTargets(
  root: ParentNode = document,
): Set<LiveGuideTarget> {
  return namedTargets(root, isShown);
}

/** The targets drawn on the page behind an open dialog: on this screen, the dialog is part of it. */
export function coveredTargets(
  root: ParentNode = document,
): Set<LiveGuideTarget> {
  if (!topWindow(root)) return new Set();
  return namedTargets(
    root,
    (element) => drawn(element) && isBehindWindow(element, root),
  );
}

/** The present targets inside an open dialog or sheet. */
export function windowTargets(
  present: ReadonlySet<LiveGuideTarget>,
  root: ParentNode = document,
): Set<LiveGuideTarget> {
  const inside = new Set<LiveGuideTarget>();
  for (const name of present) {
    if (findTarget(name, root)?.closest(OPEN_WINDOW_SELECTOR)) inside.add(name);
  }
  return inside;
}

const FIELDS =
  'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, [contenteditable="true"]';
const CHECKED =
  'input:checked, [aria-checked="true"], [aria-pressed="true"], [data-state="checked"], [data-state="on"]';

/**
 * Whether a target holds a value now: `filled` — one of its fields has text; `checked` — something in it is checked;
 * `chosen` — a choice in it is made (a checked box or radio, a selected option, a Radix select showing a value).
 */
export function valueHoldsNow(
  valid: LiveGuideValuePredicate,
  target: Element,
): boolean {
  // The key area is never read: not even whether it holds text.
  if (isHandsOff(target)) return false;
  if (valid === "filled") {
    const fields = [
      ...(target.matches(FIELDS) ? [target] : []),
      ...Array.from(target.querySelectorAll(FIELDS)),
    ].filter((field) => !isHandsOff(field));
    return fields.some((field) => {
      const text =
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement
          ? field.value
          : (field.textContent ?? "");
      return text.trim().length > 0;
    });
  }
  const checked =
    target.matches(CHECKED) || target.querySelector(CHECKED) !== null;
  if (valid === "checked") return checked;
  if (checked) return true;
  if (
    target.querySelector(
      '[aria-selected="true"], option:checked:not([value=""])',
    )
  )
    return true;
  // A Radix select shows its value in the trigger; with none it shows the placeholder (`data-placeholder`).
  const trigger = target.matches('[role="combobox"]')
    ? target
    : target.querySelector('[role="combobox"]');
  return (
    trigger !== null &&
    !trigger.hasAttribute("data-placeholder") &&
    (trigger.textContent ?? "").trim().length > 0
  );
}

export interface GuideDomObservation {
  present: Set<LiveGuideTarget>;
  covered: Set<LiveGuideTarget>;
  inWindow: Set<LiveGuideTarget>;
  holding: Set<LiveGuideTarget>;
}

/** What the page shows for the guide: the targets, those behind a dialog, those in it, and the values that hold. */
export function observeTargets(
  values: readonly {
    target: LiveGuideTarget;
    valid: LiveGuideValuePredicate;
  }[] = [],
): GuideDomObservation {
  const present = presentTargets();
  const holding = new Set<LiveGuideTarget>();
  for (const { target, valid } of values) {
    const element = findTarget(target);
    if (element && valueHoldsNow(valid, element)) holding.add(target);
  }
  return {
    present,
    covered: coveredTargets(),
    inWindow: windowTargets(present),
    holding,
  };
}

/** Whether the page is still arriving: a skeleton or a busy region shows. Queries in flight are asked by the caller. */
export function pageIsArriving(root: ParentNode = document): boolean {
  for (const element of Array.from(root.querySelectorAll(ARRIVING_SELECTOR))) {
    if (drawn(element)) return true;
  }
  return false;
}

export function boxOf(element: Element): Box {
  const box = element.getBoundingClientRect();
  return { x: box.left, y: box.top, width: box.width, height: box.height };
}

export function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 &&
    Math.abs(a.height - b.height) < 0.5
  );
}

/** The boxes a step lights besides its target: the dialog or sheet it is in, and on `allowOutside` steps any open popup. */
export function litBoxesOf(
  target: Element,
  options: { popups: boolean },
): { window: Box | null; popups: Box[] } {
  const within = target.closest(OPEN_WINDOW_SELECTOR);
  const windowBox = within && drawn(within) ? boxOf(within) : null;
  const popups: Box[] = [];
  // In a window (no dim there) a list the person opened in its form (a channel type before Save) is kept clear of
  // too: the card and the phone sheet never stand on it.
  if (options.popups || windowBox) {
    for (const element of Array.from(
      document.querySelectorAll(OPEN_POPUP_SELECTOR),
    )) {
      if (
        element.closest(GUIDE_LAYER_SELECTOR) ||
        !drawn(element) ||
        element.parentElement?.closest(OPEN_POPUP_SELECTOR)
      )
        continue;
      popups.push(boxOf(element));
    }
  }
  return { window: windowBox, popups };
}

/** The row a target is in: its tabs or a toolbar. */
// A list's row counts too (a table row, a grid row, a list item): the card never stands over the row the step is about.
export const ROW_SELECTOR =
  '[role="tablist"], [role="toolbar"], tr, [role="row"], li';

/** What the card keeps clear of: the target's row and the page's title. */
export function keepClearOf(target: Element): {
  row: Box | null;
  primary: Box | null;
  others: Box[];
} {
  const rowElement = target.parentElement?.closest(ROW_SELECTOR) ?? null;
  const row = rowElement && drawn(rowElement) ? boxOf(rowElement) : null;
  const main = document.getElementById("main-content");
  const others: Box[] = [];
  const title = main?.querySelector("h1");
  if (title && isShown(title) && !title.contains(target))
    others.push(boxOf(title));
  return { row, primary: null, others };
}

/** The toasts on screen as one box: they stand above the guide, so the card keeps clear of them and Undo stays in reach. */
export function toastBox(): Box | null {
  const boxes = Array.from(document.querySelectorAll(".pk-toast-region > *"))
    .filter(drawn)
    .map(boxOf);
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

function cssPixels(element: Element, name: string): number {
  const raw = window.getComputedStyle(element).getPropertyValue(name).trim();
  if (!raw) return 0;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith("rem")
    ? value *
        Number.parseFloat(
          window.getComputedStyle(document.documentElement).fontSize || "16",
        )
    : value;
}

/** The sticky header's height. */
export function headerHeight(): number {
  if (typeof window === "undefined") return 0;
  const header = document.querySelector("header.sticky");
  return header && drawn(header) ? header.getBoundingClientRect().height : 0;
}

/** The fixed chrome at the bottom a target must stay above: the phone's tab bar (`--pk-sticky-bottom`). */
export function bottomChrome(_target: Element): number {
  if (typeof window === "undefined") return 0;
  return cssPixels(document.documentElement, "--pk-sticky-bottom");
}

function scrolls(element: HTMLElement, axis: "x" | "y"): boolean {
  const style = window.getComputedStyle(element);
  const overflow = axis === "x" ? style.overflowX : style.overflowY;
  if (overflow !== "auto" && overflow !== "scroll") return false;
  return axis === "x"
    ? element.scrollWidth > element.clientWidth + 1
    : element.scrollHeight > element.clientHeight + 1;
}

/** Whether an element moves when the window scrolls: `false` inside a fixed or sticky part (header, sidebar, dialog). */
export function movesWithPage(element: Element): boolean {
  if (typeof window === "undefined") return true;
  for (
    let node: Element | null = element;
    node && node !== document.body && node !== document.documentElement;
    node = node.parentElement
  ) {
    const position = window.getComputedStyle(node).position;
    if (position === "fixed" || position === "sticky") return false;
  }
  return true;
}

/**
 * Brings a target into view below the sticky header and above the docked card and the bottom chrome. Scrolls only the
 * scrolling ancestors, only as far as needed; never `scrollIntoView`, which drags every ancestor.
 */
export function bringIntoView(
  element: HTMLElement,
  reserveBottom = 0,
  options: { layout?: boolean } = {},
): () => void {
  if (typeof window === "undefined" || !(options.layout ?? !NO_LAYOUT))
    return () => undefined;
  const margin = 16;
  const below = reserveBottom + bottomChrome(element);
  // What it scrolls inside fixed chrome outside any window (the sidebar's list): given back when the step ends
  // (ticket 18 of 2026-12-09), so a guide never leaves the navigation scrolled away from where the person had it.
  const chrome: { parent: HTMLElement; top: number; left: number }[] = [];
  const undo = () => {
    for (const { parent, top, left } of chrome)
      if (parent.isConnected) {
        parent.scrollTop = top;
        parent.scrollLeft = left;
      }
  };
  for (
    let parent = element.parentElement;
    parent && parent !== document.body && parent !== document.documentElement;
    parent = parent.parentElement
  ) {
    if (
      (scrolls(parent, "x") || scrolls(parent, "y")) &&
      !movesWithPage(parent) &&
      !parent.closest('[role="dialog"],[role="alertdialog"]') &&
      !chrome.some((entry) => entry.parent === parent)
    )
      chrome.push({ parent, top: parent.scrollTop, left: parent.scrollLeft });
    if (scrolls(parent, "x")) {
      const box = parent.getBoundingClientRect();
      const own = element.getBoundingClientRect();
      if (own.left < box.left)
        parent.scrollLeft += own.left - box.left - margin;
      else if (own.right > box.right)
        parent.scrollLeft += own.right - box.right + margin;
    }
    if (scrolls(parent, "y")) {
      const box = parent.getBoundingClientRect();
      const frame = {
        top: Math.max(box.top, 0),
        bottom: Math.min(box.bottom, window.innerHeight - below),
      };
      const own = element.getBoundingClientRect();
      if (own.top < frame.top + margin)
        parent.scrollTop += own.top - frame.top - margin;
      else if (own.bottom > frame.bottom - margin)
        parent.scrollTop += Math.min(
          own.bottom - frame.bottom + margin,
          own.top - frame.top - margin,
        );
    }
  }
  if (!movesWithPage(element)) return undo;
  const own = element.getBoundingClientRect();
  const top = headerHeight() + margin;
  const bottom = window.innerHeight - below - margin;
  if (own.top < top) window.scrollBy({ top: own.top - top, behavior: "auto" });
  else if (own.bottom > bottom)
    window.scrollBy({
      top: Math.min(own.bottom - bottom, own.top - top),
      behavior: "auto",
    });
  return undo;
}

/**
 * The guide's own focus moves: no scroll, and a tooltip the move opened (Radix opens one on focus) is closed at once
 * (ticket 18), so none stays over the page after the step.
 */
export function focusQuietly(element: HTMLElement | null | undefined): void {
  if (!element || isHandsOff(element)) return;
  element.focus({ preventScroll: true });
  const state = element.getAttribute("data-state");
  if (state === "delayed-open" || state === "instant-open")
    sendKey(element, { key: "Escape" });
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** The controls of an element a keyboard reaches, in order; the element itself when it is one. */
export function focusableIn(
  element: HTMLElement,
  options: { ofGuide?: boolean } = {},
): HTMLElement[] {
  const all = [
    ...(element.matches(FOCUSABLE) ? [element] : []),
    ...Array.from(element.querySelectorAll<HTMLElement>(FOCUSABLE)),
  ].filter((item) => !isHandsOff(item));
  return options.ofGuide ? all : all.filter((item) => drawn(item));
}

/** What a click chooses with: an option, a radio, a checkbox, a switch, a menu choice. */
export const CHOICE_SELECTOR =
  '[role="radio"], [role="option"], [role="checkbox"], [role="switch"], [role="menuitemradio"], [role="menuitemcheckbox"], input[type="radio"], input[type="checkbox"], label:has(input[type="radio"]), label:has(input[type="checkbox"])';

/**
 * Whether what happened on the page gives a `value` step its value. `chosen`: a choice was made in the target.
 * `checked`: something in it is checked. `filled`: a field of it holds text and the focus has left the target, so
 * typing is never interrupted.
 */
export function valueHolds(
  valid: LiveGuideValuePredicate,
  target: HTMLElement,
  event: Event,
): boolean {
  const from = event.target instanceof Element ? event.target : null;
  if (!from || !target.contains(from)) return false;
  if (valid === "chosen") {
    if (event.type === "change") return true;
    return event.type === "click" && from.closest(CHOICE_SELECTOR) !== null;
  }
  if (valid === "checked") {
    if (event.type !== "change" && event.type !== "click") return false;
    return valueHoldsNow("checked", target);
  }
  if (event.type !== "focusout") return false;
  if (!from.closest(FIELDS)) return false;
  const to = (event as FocusEvent).relatedTarget;
  if (to instanceof Node && target.contains(to)) return false;
  // Focus going to the guide's own card (its Next, Back or Stop, or the card taking the focus back) leaves the step to
  // that button: ending it here would move the card under the person's press, and the press would land on the next.
  if (to instanceof Element && to.closest("[data-guide-layer]")) return false;
  return valueHoldsNow("filled", target);
}

/**
 * "Do it for me" selects a target for the person. The last line of the rule that the guide never commits: a target
 * whose kind is not `nav`, `tab` or `open` is not selected, whatever asked for it.
 */
export function selectTargetForPerson(
  name: LiveGuideTarget,
  root: ParentNode = document,
): boolean {
  if (
    !(LIVE_GUIDE_DOABLE_KINDS as readonly string[]).includes(
      LIVE_GUIDE_TARGETS[name],
    )
  )
    return false;
  const element = findTarget(name, root);
  if (!element) return false;
  const controls =
    'a[href], button, [role="tab"], [role="button"], [role="menuitem"]';
  const control = element.matches(controls)
    ? element
    : (element.querySelector<HTMLElement>(controls) ?? element);
  if (isHandsOff(control)) return false;
  // Radix tabs and menu triggers answer pointerdown and keydown, not click: they are opened as a keyboard would.
  // A menu opened from the keyboard focuses its first item, so the chain's next press finds it mounted.
  if (control.matches('[role="tab"], [aria-haspopup="menu"]')) {
    focusQuietly(control);
    sendKey(control, { key: "Enter", code: "Enter" });
    return true;
  }
  control.click();
  return true;
}

/**
 * Whether the control a target names cannot be pressed yet ("Use template" until a template is chosen): "Do it for me"
 * waits for it instead of pressing a disabled control and doing nothing.
 */
export function targetControlDisabled(element: Element | null): boolean {
  if (!element) return false;
  const controls =
    'a[href], button, [role="tab"], [role="button"], [role="menuitem"]';
  const control = element.matches(controls)
    ? element
    : (element.querySelector(controls) ?? element);
  return control.matches(':disabled, [aria-disabled="true"], [data-disabled]');
}

const nextFrame = () =>
  new Promise<void>((resolve) =>
    typeof window === "undefined"
      ? resolve()
      : window.requestAnimationFrame(() => resolve()),
  );

/**
 * Decision 9: "Do it for me" through a whole opener chain in one press. Each control of `chain` (outermost first, the
 * step's own control last) is selected once it is on the page, waiting up to `waitMs` for it to mount (the menu's item
 * after the menu opened). Every press goes through `selectTargetForPerson`, so only `nav`, `tab` and `open` targets are
 * ever pressed. `false` when a control did not come.
 */
export async function pressChainForPerson(
  chain: readonly LiveGuideTarget[],
  waitMs = 2000,
): Promise<boolean> {
  for (const [index, name] of chain.entries()) {
    const until = Date.now() + waitMs;
    while (!findTarget(name)) {
      if (Date.now() > until) return false;
      await nextFrame();
    }
    // An opener already open (the person opened the menu) is not pressed again: that would close it.
    const element = findTarget(name);
    if (!element) return false;
    const trigger = element.matches("[aria-haspopup], [aria-expanded]")
      ? element
      : element.querySelector("[aria-haspopup], [aria-expanded]");
    const isLast = index === chain.length - 1;
    if (!isLast && trigger?.getAttribute("aria-expanded") === "true") continue;
    const before = topWindow();
    if (!selectTargetForPerson(name)) return false;
    if (isLast) continue;
    await nextFrame();
    // A window the press opened (the phone's drawer) focuses itself once it has mounted: the chain's next press
    // waits for that, or the window's own focus move would close the menu the next press opens.
    const opened = topWindow();
    if (opened && opened !== before) {
      const settle = Date.now() + 1000;
      while (
        opened.isConnected &&
        !opened.contains(document.activeElement) &&
        Date.now() < settle
      )
        await nextFrame();
      await nextFrame();
    }
  }
  return true;
}

/**
 * Watches the page while a guide runs: a change of the tree or of what shows, a scroll, a resize. `onChange` runs at
 * most once per animation frame, and not while the tab is hidden. The returned function disconnects everything.
 */
export function watchPage(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  let frame = 0;
  let stopped = false;
  const schedule = () => {
    if (stopped || frame || document.hidden) return;
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      if (!stopped) onChange();
    });
  };
  const observer =
    typeof MutationObserver === "function"
      ? new MutationObserver(schedule)
      : null;
  observer?.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      GUIDE_ATTRIBUTE,
      "hidden",
      "inert",
      "class",
      "style",
      "aria-busy",
      "aria-hidden",
      "data-state",
      "open",
      "disabled",
      "aria-disabled",
    ],
  });
  const resize =
    typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
  resize?.observe(document.documentElement);
  window.addEventListener("scroll", schedule, { capture: true, passive: true });
  window.addEventListener("resize", schedule, { passive: true });
  document.addEventListener("visibilitychange", schedule);
  // Typing changes no attribute: a field's value is seen as it is typed, so its step offers Next while the focus is
  // still in the field.
  document.addEventListener("input", schedule, true);
  document.addEventListener("change", schedule, true);
  return () => {
    stopped = true;
    if (frame) window.cancelAnimationFrame(frame);
    observer?.disconnect();
    resize?.disconnect();
    window.removeEventListener("scroll", schedule, { capture: true });
    window.removeEventListener("resize", schedule);
    document.removeEventListener("visibilitychange", schedule);
    document.removeEventListener("input", schedule, true);
    document.removeEventListener("change", schedule, true);
  };
}
