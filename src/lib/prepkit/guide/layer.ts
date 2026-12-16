// Prompt 71 P7.2: overlays and the guide's layer. A press or focus on the guide's card (`[data-guide-layer]`) is not
// "outside" a Radix dialog, sheet, popover, menu or the command palette: the overlay stays open while the person uses
// the card. Eager and tiny; every overlay's content passes it as `onInteractOutside`.

/** The guide's card host and its dim/ring layer. */
export const GUIDE_LAYER_ATTRIBUTE = "data-guide-layer";

type OutsideEvent = {
  target: EventTarget | null;
  detail?: { originalEvent?: Event };
  preventDefault: () => void;
};

/** Whether an outside event started on the guide's layer. */
export function isGuideLayerEvent(event: OutsideEvent): boolean {
  const from = event.detail?.originalEvent?.target ?? event.target;
  return (
    typeof Element !== "undefined" &&
    from instanceof Element &&
    from.closest(`[${GUIDE_LAYER_ATTRIBUTE}]`) !== null
  );
}

/** Radix `onInteractOutside` / `onPointerDownOutside`: the overlay ignores the guide's layer. */
export function keepOpenForGuide(event: OutsideEvent): void {
  if (isGuideLayerEvent(event)) event.preventDefault();
}

/** An overlay's own outside handler, behind the guide's layer guard. */
export function withGuideLayer<E extends OutsideEvent>(
  own?: (event: E) => void,
): (event: E) => void {
  return (event) => {
    // A press on the guide's card or ring belongs to the guide: the overlay neither closes nor hears it.
    if (isGuideLayerEvent(event)) {
      event.preventDefault();
      return;
    }
    own?.(event);
  };
}
