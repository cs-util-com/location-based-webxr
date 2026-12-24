/**
 * What a finger means where a thumb works without being looked at: it rests
 * to end a take, and one that slides away does not.
 *
 * Sidecar: `hold-area.ts.md`.
 */

/** A finger that slides this far does not hold, px. */
const SLIDE_PX = 40;

/** Calls `down` for a finger that lands on `area` and `up` when it is lifted
 *  or slides away; the caller counts the time between. Space and Enter count
 *  as a finger. */
export function onHold(
  area: HTMLElement,
  down: () => void,
  up: () => void,
): void {
  const landed = new Map<number, { readonly x: number; readonly y: number }>();
  const lift = (id: number): void => {
    if (!landed.delete(id)) return;
    up();
  };
  area.addEventListener("pointerdown", (e) => {
    area.setPointerCapture(e.pointerId);
    landed.set(e.pointerId, { x: e.clientX, y: e.clientY });
    down();
  });
  area.addEventListener("pointermove", (e) => {
    const from = landed.get(e.pointerId);
    if (from === undefined) return;
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLIDE_PX) {
      lift(e.pointerId);
    }
  });
  for (const type of ["pointerup", "pointercancel"] as const) {
    area.addEventListener(type, (e) => lift(e.pointerId));
  }
  area.addEventListener("contextmenu", (e) => e.preventDefault());
  area.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) down();
  });
  area.addEventListener("keyup", (e) => {
    if (e.key === " " || e.key === "Enter") up();
  });
}
