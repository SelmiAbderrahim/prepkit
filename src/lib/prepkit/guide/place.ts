// Prompt 71 P7.2, ported from Pulsy `lib/guide/place.ts`. Where the step card goes beside its target: one pure function, in logical names only. `start` and
// `end` are the inline sides of the reading direction; the caller hands physical rectangles (a browser's) and gets a
// physical position back, so nothing else knows about left and right.
import type { LiveGuidePlacement } from "./types";

/** An index the surrounding code already bounds: a miss is a bug, never a guide state. */
function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("guide: index out of range");
  return value;
}

export interface Box {
  /** The physical inline offset from the viewport's left edge. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export type CardSide = "top" | "bottom" | "start" | "end";

export interface CardPlace {
  side: CardSide;
  /** The card's physical position in the viewport. */
  x: number;
  y: number;
  /** How far the card was moved along the target's edge to stay in the viewport (0 when centred on the target). */
  shift: number;
}

/** The room kept between the target (with its ring) and the card, and between the card and the viewport's edges. */
export const CARD_GAP = 12;
export const CARD_MARGIN = 8;

const SIDES: readonly CardSide[] = ["bottom", "top", "end", "start"];

function room(
  side: CardSide,
  target: Box,
  viewport: Size,
  rtl: boolean,
): number {
  const before = target.x;
  const after = viewport.width - (target.x + target.width);
  if (side === "top") return target.y;
  if (side === "bottom") return viewport.height - (target.y + target.height);
  if (side === "start") return rtl ? after : before;
  return rtl ? before : after;
}

function needs(side: CardSide, card: Size): number {
  return (
    (side === "top" || side === "bottom" ? card.height : card.width) +
    CARD_GAP +
    CARD_MARGIN
  );
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high));

/**
 * The card's side and position: the preferred side when the card fits there; else its opposite (a flip); else the
 * side with the most room. Along the target's edge the card is centred on the target, then moved to stay inside the
 * viewport (the shift). `auto` is the side with the most room left once the card is there, below first when equal.
 * When no side has room the card stands at the bottom edge of the window.
 */
export function placeCard(
  target: Box,
  card: Size,
  viewport: Size,
  direction: "ltr" | "rtl",
  preferred: LiveGuidePlacement = "auto",
  clear?: KeepClear,
): CardPlace {
  const plain = placeBeside(target, card, viewport, direction, preferred);
  if (!clear) return plain;
  return placeClear(plain, target, card, viewport, direction, preferred, clear);
}

function placeBeside(
  target: Box,
  card: Size,
  viewport: Size,
  direction: "ltr" | "rtl",
  preferred: LiveGuidePlacement,
): CardPlace {
  const rtl = direction === "rtl";
  const fits = (side: CardSide) =>
    room(side, target, viewport, rtl) >= needs(side, card);
  const opposite: Record<CardSide, CardSide> = {
    top: "bottom",
    bottom: "top",
    start: "end",
    end: "start",
  };
  const roomiest = () =>
    [...SIDES].sort(
      (a, b) =>
        room(b, target, viewport, rtl) -
        needs(b, card) -
        (room(a, target, viewport, rtl) - needs(a, card)),
    )[0] ?? "bottom";
  let side: CardSide;
  if (preferred !== "auto" && fits(preferred)) side = preferred;
  else if (preferred !== "auto" && fits(opposite[preferred]))
    side = opposite[preferred];
  else side = roomiest();

  const maxX = viewport.width - card.width - CARD_MARGIN;
  const maxY = viewport.height - card.height - CARD_MARGIN;
  // No side has room (a target as large as the window): the card stands at the bottom edge, in the middle, where
  // the page scrolls under it — whatever it covers can be brought out by scrolling.
  if (!fits(side)) {
    const x = clamp((viewport.width - card.width) / 2, CARD_MARGIN, maxX);
    return { side: "bottom", x, y: Math.max(CARD_MARGIN, maxY), shift: 0 };
  }
  if (side === "top" || side === "bottom") {
    const centred = target.x + target.width / 2 - card.width / 2;
    const x = clamp(centred, CARD_MARGIN, maxX);
    const y =
      side === "bottom"
        ? target.y + target.height + CARD_GAP
        : target.y - CARD_GAP - card.height;
    return { side, x, y: clamp(y, CARD_MARGIN, maxY), shift: x - centred };
  }
  const centred = target.y + target.height / 2 - card.height / 2;
  const y = clamp(centred, CARD_MARGIN, maxY);
  // `end` is the right of the target left to right, its left right to left.
  const after = (side === "end") !== rtl;
  const x = after
    ? target.x + target.width + CARD_GAP
    : target.x - CARD_GAP - card.width;
  return { side, x: clamp(x, CARD_MARGIN, maxX), y, shift: y - centred };
}

/**
 * What the card keeps clear of , in this order when not everything fits: never a lit
 * part (the target, its window, what it opened); then the row the target is in (its tabs, the page bar's controls, a
 * toolbar); then the page's primary action; then the rest (the page's title and breadcrumb, a notice beside the target).
 */
export interface KeepClear {
  lit: readonly Box[];
  row?: Box | null;
  /** Fixed chrome the card never covers: the app header, the bulk toolbar, a sticky form footer, toasts, the open window's header and close control. */
  chrome?: readonly Box[];
  /** The part the next step needs (its target when it is already on the page). */
  next?: Box | null;
  primary?: Box | null;
  others?: readonly Box[];
}

/** The room kept around the target (with its ring) that the card never covers: the target's box plus 8 px. */
export const KEEP_CLEAR_PAD = 8;

function grow(box: Box, by: number): Box {
  return {
    x: box.x - by,
    y: box.y - by,
    width: box.width + by * 2,
    height: box.height + by * 2,
  };
}

/** The area two boxes share. */
export function overlapArea(a: Box, b: Box): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function placeClear(
  plain: CardPlace,
  target: Box,
  card: Size,
  viewport: Size,
  direction: "ltr" | "rtl",
  preferred: LiveGuidePlacement,
  clear: KeepClear,
): CardPlace {
  const rtl = direction === "rtl";
  const maxX = viewport.width - card.width - CARD_MARGIN;
  const maxY = viewport.height - card.height - CARD_MARGIN;
  const candidates: CardPlace[] = [plain];
  const lit = unionBox(clear.lit);
  const anchors = [
    target,
    clear.row ? unionBox([target, clear.row]) : null,
    lit,
    lit && clear.row ? unionBox([lit, clear.row]) : null,
  ].filter((anchor): anchor is Box => anchor !== null);
  for (const anchor of anchors) {
    for (const side of SIDES) {
      const after = (side === "end") !== rtl;
      const block = side === "top" || side === "bottom";
      const alongs = block
        ? [
            anchor.x + anchor.width / 2 - card.width / 2,
            anchor.x,
            anchor.x + anchor.width - card.width,
            CARD_MARGIN,
            maxX,
          ]
        : [
            anchor.y + anchor.height / 2 - card.height / 2,
            anchor.y,
            anchor.y + anchor.height - card.height,
            CARD_MARGIN,
            maxY,
          ];
      for (const along of alongs) {
        const x = block
          ? along
          : after
            ? anchor.x + anchor.width + CARD_GAP
            : anchor.x - CARD_GAP - card.width;
        const y = block
          ? side === "bottom"
            ? anchor.y + anchor.height + CARD_GAP
            : anchor.y - CARD_GAP - card.height
          : along;
        const inX = clamp(x, CARD_MARGIN, maxX);
        const inY = clamp(y, CARD_MARGIN, maxY);
        candidates.push({
          side,
          x: inX,
          y: inY,
          shift: block ? inX - x : inY - y,
        });
      }
    }
  }
  // The window's own corners and edges: where nothing else is free.
  for (const x of [CARD_MARGIN, (viewport.width - card.width) / 2, maxX])
    for (const y of [CARD_MARGIN, maxY])
      candidates.push({
        side: y === CARD_MARGIN ? "top" : "bottom",
        x: clamp(x, CARD_MARGIN, maxX),
        y,
        shift: 0,
      });
  const preferredSide = preferred === "auto" ? plain.side : preferred;
  const score = (place: CardPlace): number[] => {
    const box = {
      x: place.x,
      y: place.y,
      width: card.width,
      height: card.height,
    };
    return [
      ...coverScore(box, clear),
      place.side === preferredSide ? 0 : 1,
      Math.abs(place.shift),
    ];
  };
  let best = plain;
  let bestScore = score(plain);
  for (const place of candidates) {
    const next = score(place);
    for (let index = 0; index < next.length; index += 1) {
      if (must(next[index]) === must(bestScore[index])) continue;
      if (must(next[index]) < must(bestScore[index])) {
        best = place;
        bestScore = next;
      }
      break;
    }
  }
  return best;
}

/**
 * What a card at `box` covers, most important first: the target (with `KEEP_CLEAR_PAD` around it), the other lit parts
 * (what it opened), the target's row, the fixed chrome, the next step's part, the primary action, the rest. The first
 * five must be zero for a place to be kept (`keepsClear`).
 */
export function coverScore(box: Box, clear: KeepClear): number[] {
  const covers = (boxes: readonly (Box | null | undefined)[]) =>
    boxes.reduce((sum, part) => sum + (part ? overlapArea(box, part) : 0), 0);
  // The target (with `KEEP_CLEAR_PAD`) comes before what it opened: a long open list must never make covering a corner
  // of the field itself look cheaper (the search palette's results at 1094 px, every-guide walk).
  const [target, ...opened] = clear.lit;
  return [
    covers([target ? grow(target, KEEP_CLEAR_PAD - CUTOUT_PAD) : null]),
    covers(opened),
    covers([clear.row]),
    covers(clear.chrome ?? []),
    covers([clear.next]),
    covers([clear.primary]),
    covers(clear.others ?? []),
  ];
}

/** Whether a card at `box` is inside the viewport and covers none of the lit parts, the row, the chrome or the next step's part. */
export function keepsClear(
  box: Box,
  viewport: Size,
  clear: KeepClear,
): boolean {
  const inside =
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.width <= viewport.width &&
    box.y + box.height <= viewport.height;
  const [target, opened, row, chrome, next] = coverScore(box, clear);
  return (
    inside &&
    target === 0 &&
    opened === 0 &&
    row === 0 &&
    chrome === 0 &&
    next === 0
  );
}

/**
 * Decision 4 of 2026-12-09: the card is placed, never moved without a reason. It keeps its last place while that place
 * still keeps clear of everything (`keepsClear`); while the pointer is over it or the person types in the step's target
 * (`hold`) it keeps it unless it would cover the target itself.
 */
export function placeCardKept(
  previous: { x: number; y: number } | null,
  target: Box,
  card: Size,
  viewport: Size,
  direction: "ltr" | "rtl",
  preferred: LiveGuidePlacement,
  clear: KeepClear,
  hold = false,
): CardPlace {
  if (previous) {
    const box = {
      x: previous.x,
      y: previous.y,
      width: card.width,
      height: card.height,
    };
    const inside =
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= viewport.width &&
      box.y + box.height <= viewport.height;
    if (
      keepsClear(box, viewport, clear) ||
      (hold && inside && coverScore(box, clear)[0] === 0)
    )
      return { side: "bottom", x: previous.x, y: previous.y, shift: 0 };
  }
  return placeCard(target, card, viewport, direction, preferred, clear);
}

/**
 * The dim layer around every lit part: rectangles that tile the viewport less the lit boxes, so a press
 * on a lit part reaches the page and a press anywhere else lands on the dim. Horizontal bands cut at every lit edge.
 */
export function dimAround(lit: readonly Box[], viewport: Size): Box[] {
  const parts = lit
    .map((part) => ({
      x: Math.max(0, part.x),
      y: Math.max(0, part.y),
      right: Math.min(viewport.width, part.x + part.width),
      bottom: Math.min(viewport.height, part.y + part.height),
    }))
    .filter((part) => part.right > part.x && part.bottom > part.y);
  const cuts = [
    ...new Set([
      0,
      viewport.height,
      ...parts.flatMap((part) => [part.y, part.bottom]),
    ]),
  ].sort((a, b) => a - b);
  const out: Box[] = [];
  for (let index = 0; index < cuts.length - 1; index += 1) {
    const top = must(cuts[index]);
    const bottom = must(cuts[index + 1]);
    if (bottom <= top) continue;
    const holes = parts
      .filter((part) => part.y < bottom && part.bottom > top)
      .map((part) => [part.x, part.right] as const)
      .sort((a, b) => a[0] - b[0]);
    let x = 0;
    for (const [from, to] of holes) {
      if (from > x)
        out.push({ x, y: top, width: from - x, height: bottom - top });
      x = Math.max(x, to);
    }
    if (x < viewport.width)
      out.push({ x, y: top, width: viewport.width - x, height: bottom - top });
  }
  return out;
}

/** The smallest box that holds every given box: the target with the list it opened, which the card stays clear of. */
export function unionBox(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
}

/** The card in the middle of the viewport: a step without a target, and the lost card. */
export function centreCard(
  card: Size,
  viewport: Size,
): { x: number; y: number } {
  return {
    x: Math.max(CARD_MARGIN, (viewport.width - card.width) / 2),
    y: Math.max(CARD_MARGIN, (viewport.height - card.height) / 2),
  };
}

/** The least of an oversized region that stays lit when the card takes the bottom band (two list rows). */
export const MIN_LIT_HEIGHT = 96;

/**
 * A lit region with no room for the card on any side (the whole monitor list) stays lit from its top down to the band
 * the card needs at the bottom of the window, and the card stands in that band: it never covers the part of the region
 * the step is about, and the rest comes up by scrolling. `band` is the card's height with its gap and margin (a floating
 * card) or the sheet's height (a phone). A region with room on a side, or too little of it left above the band, is kept.
 */
export function fitCutout(
  cutout: Box,
  band: number,
  viewport: Size,
  card?: Size,
  direction: "ltr" | "rtl" = "ltr",
): Box {
  if (band <= 0) return cutout;
  if (viewport.height - (cutout.y + cutout.height) >= band || cutout.y >= band)
    return cutout;
  if (
    card &&
    (["start", "end"] as const).some(
      (side) =>
        room(side, cutout, viewport, direction === "rtl") >= needs(side, card),
    )
  )
    return cutout;
  const bottom = viewport.height - band;
  const top = Math.max(0, cutout.y);
  if (bottom - top < MIN_LIT_HEIGHT) return cutout;
  return { ...cutout, y: top, height: bottom - top };
}

/**
 * The room a floating card needs at the bottom of the viewport when it cannot stand beside the target (a wide target):
 * the scroll that brings the target into view keeps this band free, so the target and the card fit one above the
 * other instead of the target being cut short. 0 when the card fits at either side.
 */
export function cardBand(
  target: Box,
  card: Size,
  viewport: Size,
  direction: "ltr" | "rtl" = "ltr",
): number {
  const rtl = direction === "rtl";
  if (
    (["start", "end"] as const).some(
      (side) => room(side, target, viewport, rtl) >= needs(side, card),
    )
  )
    return 0;
  return Math.ceil(card.height + CARD_GAP + CARD_MARGIN);
}

/** The ring's room around the target (4 px, the spacing scale). */
export const CUTOUT_PAD = 4;

/** The target's box with the ring's room, kept inside the viewport. */
export function cutoutBox(target: Box, viewport: Size): Box {
  const x = Math.max(0, target.x - CUTOUT_PAD);
  const y = Math.max(0, target.y - CUTOUT_PAD);
  const right = Math.min(viewport.width, target.x + target.width + CUTOUT_PAD);
  const bottom = Math.min(
    viewport.height,
    target.y + target.height + CUTOUT_PAD,
  );
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y),
  };
}

/**
 * The dim layer as four rectangles around the cutout: above, below, and the two sides of the cutout's
 * band. Together with the cutout they tile the viewport, so a click outside the cutout lands on one of them and a
 * click inside reaches the page.
 */
export function dimBoxes(
  cutout: Box,
  viewport: Size,
): { above: Box; below: Box; before: Box; after: Box } {
  const bottom = cutout.y + cutout.height;
  const right = cutout.x + cutout.width;
  return {
    above: { x: 0, y: 0, width: viewport.width, height: cutout.y },
    below: {
      x: 0,
      y: bottom,
      width: viewport.width,
      height: Math.max(0, viewport.height - bottom),
    },
    before: { x: 0, y: cutout.y, width: cutout.x, height: cutout.height },
    after: {
      x: right,
      y: cutout.y,
      width: Math.max(0, viewport.width - right),
      height: cutout.height,
    },
  };
}

/**
 * On a phone the card is a sheet: docked on the side away from the lit parts and never over them — at the
 * top when they are in the lower half, else at the bottom; when the sheet fits on one side only, that side; when it
 * fits on neither (the lit parts fill the screen: a dialog on a phone), at the bottom, where the page scrolls under it:
 * the sheet then publishes its height (`--guide-sheet-height`), and a dialog ends above it (`globals.css`).
 */
export function sheetDock(
  lit: Box | null,
  viewport: Size,
  sheetHeight = 0,
): "top" | "bottom" {
  if (!lit) return "bottom";
  const away = lit.y + lit.height / 2 > viewport.height / 2 ? "top" : "bottom";
  if (sheetHeight <= 0) return away;
  const fitsTop = lit.y >= sheetHeight;
  const fitsBottom = viewport.height - (lit.y + lit.height) >= sheetHeight;
  if (away === "top" && fitsTop) return "top";
  if (away === "bottom" && fitsBottom) return "bottom";
  if (fitsTop) return "top";
  return "bottom";
}
