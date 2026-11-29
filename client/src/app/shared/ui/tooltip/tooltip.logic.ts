/**
 * Pure placement of the tooltip bubble (no Angular here: tested from the root `tests/`).
 */

/** Space between the element and the bubble, and between the bubble and the window edge. */
export const TOOLTIP_GAP = 6;
export const TOOLTIP_EDGE = 8;

export interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly width: number;
}

/**
 * Where the bubble goes: centred above the element; below it when there is no room above; always inside the window
 * horizontally (a bubble wider than the window starts at the left edge).
 */
export function placeTooltip(owner: Box, tip: { width: number; height: number }, viewportWidth: number): { top: number; left: number; below: boolean } {
  const below = owner.top - tip.height - TOOLTIP_GAP < TOOLTIP_EDGE;
  const top = below ? owner.bottom + TOOLTIP_GAP : owner.top - tip.height - TOOLTIP_GAP;
  const centred = owner.left + owner.width / 2 - tip.width / 2;
  const left = Math.max(TOOLTIP_EDGE, Math.min(centred, viewportWidth - tip.width - TOOLTIP_EDGE));
  return { top: Math.round(top), left: Math.round(left), below };
}
