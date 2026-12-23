// What a finger means where a thumb works without being looked at.

/** The second tap of a double tap must not answer the next question, ms. */
export const SETTLE_MS = 350;
/** A finger that slides this far looks around; it does not hold, px. */
const SLIDE_PX = 40;

/** Calls `down(x, y)` for a finger that lands on `area`, and `up()` when one
 *  is lifted or slides away. The page counts the time between. The area keeps
 *  the finger, so the room does not see it: from there on each step of a slide
 *  goes to `look(dx, dy)`. */
export function onHold(area, down, up, look) {
  const landed = new Map();
  area.addEventListener("pointerdown", (e) => {
    area.setPointerCapture(e.pointerId);
    landed.set(e.pointerId, { from: e, last: e, slides: false });
    down(e.clientX, e.clientY);
  });
  area.addEventListener("pointermove", (e) => {
    const finger = landed.get(e.pointerId);
    if (!finger) return;
    const { from, last, slides } = finger;
    finger.last = e;
    finger.slides ||= Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > SLIDE_PX;
    if (!finger.slides) return;
    if (!slides) up();
    look(e.clientX - last.clientX, e.clientY - last.clientY);
  });
  for (const type of ["pointerup", "pointercancel"]) {
    area.addEventListener(type, (e) => {
      landed.delete(e.pointerId);
      up();
    });
  }
  area.addEventListener("contextmenu", (e) => e.preventDefault());
}
