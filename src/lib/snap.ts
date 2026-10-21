/** The gap above the dashboard at rest: the grid's `scroll-mt-3`, which the opening scroll also uses. */
export const REST_GAP = 12;
/** Share of the dashboard that must be in view for a stopped scroll to settle it back into place. */
export const SNAP_SHARE = 0.9;

/**
 * How far to scroll the window so the dashboard rests `gap` below the top, or null when it is already within 1 px of
 * that or less than `SNAP_SHARE` of it is in view. A dashboard taller than the window counts its share of the window.
 */
export function snapDelta(top: number, height: number, viewport: number, gap = REST_GAP): number | null {
  if (height <= 0 || viewport <= 0) return null;
  const delta = top - gap;
  if (Math.abs(delta) <= 1) return null;
  const visible = Math.max(0, Math.min(top + height, viewport) - Math.max(top, 0));
  return visible / Math.min(height, viewport) >= SNAP_SHARE ? delta : null;
}
