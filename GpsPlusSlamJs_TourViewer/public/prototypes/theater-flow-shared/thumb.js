// What a finger means where a thumb works without being looked at.

/** The second tap of a double tap must not answer the next question, ms. */
export const SETTLE_MS = 350;
/** A finger that slides this far looks around; it does not hold, px. */
const SLIDE_PX = 40;

/** Calls `down(x, y)` for a finger that lands on `area`, and `up()` when one
 *  is lifted or slides away. The page counts the time between. */
export function onHold(area, down, up) {
  const landed = new Map();
  area.addEventListener("pointerdown", (e) => {
    area.setPointerCapture(e.pointerId);
    landed.set(e.pointerId, e);
    down(e.clientX, e.clientY);
  });
  area.addEventListener("pointermove", (e) => {
    const from = landed.get(e.pointerId);
    if (!from || Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) <= SLIDE_PX) return;
    landed.delete(e.pointerId);
    up();
  });
  for (const type of ["pointerup", "pointercancel"]) area.addEventListener(type, up);
  area.addEventListener("contextmenu", (e) => e.preventDefault());
}
