/**
 * Why this property matters: a slow phone draws a frame every quarter of a
 * second, and a step that overshoots there swings the view back and forth.
 */
import fc from "fast-check";
import { expect, it } from "vitest";

import { eased } from "./camera-ease.js";

it("never overshoots, however long a frame takes, and gets there", () => {
  // Adding 0 turns -0 into 0: a place has no signed zero.
  const metre = fc
    .double({ min: -300, max: 300, noNaN: true })
    .map((m) => m + 0);
  fc.assert(
    fc.property(
      metre,
      metre,
      fc.double({ min: 0.001, max: 5, noNaN: true }),
      fc.boolean(),
      (from, to, dt, dragged) => {
        const how = { calm: false, dragged };
        const at = eased(from, to, dt, how);
        expect(at).toBeGreaterThanOrEqual(Math.min(from, to));
        expect(at).toBeLessThanOrEqual(Math.max(from, to));
        let last = from;
        // At most 600 m at 5 m/s, then the last of it.
        for (let s = 0; s < 130 && last !== to; s += 0.25)
          last = eased(last, to, 0.25, how);
        expect(last).toBe(to);
      },
    ),
  );
});
