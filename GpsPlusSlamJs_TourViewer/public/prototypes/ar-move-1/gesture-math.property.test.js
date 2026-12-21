// Property specs for the AR gesture prototype's picking and height drag: the
// rules hold for all inputs, where gesture-math.test.js checks single cases.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { liftForScreenY, pickItem } from "./gesture-math.js";

const coord = fc.double({ min: 0, max: 1000, noNaN: true });
const candidate = (id) =>
  fc.record({
    id: fc.constant(id),
    x: coord,
    y: coord,
    rayHit: fc.boolean(),
    behind: fc.boolean(),
    hidden: fc.boolean(),
  });

describe("pickItem properties", () => {
  it("gives the same item whatever order the candidates come in", () => {
    // Why this test matters: the page lists the items in a fixed order; a
    // rule that depends on it would favour whichever item comes last.
    fc.assert(
      fc.property(
        fc.tuple(candidate("model"), candidate("pin"), candidate("picture")),
        fc.record({ x: coord, y: coord }),
        (items, tap) => {
          const forward = pickItem(items, tap, 32);
          const backward = pickItem([...items].reverse(), tap, 32);
          expect(backward).toBe(forward);
        },
      ),
    );
  });
});

describe("liftForScreenY properties", () => {
  it("finds the lift that draws the centre at the target, unless it ends within 10 cm", () => {
    // Why this test matters: every lift the handle applies must put the item
    // under the finger, and never at, behind or just in front of the lens.
    // The case starts from the lifted point, so lifts ending a few
    // centimetres in front are as common as far ones.
    fc.assert(
      fc.property(
        fc.double({ min: -2, max: 2, noNaN: true }),
        fc.double({ min: 0.5, max: 30, noNaN: true }),
        fc.double({ min: -1.5, max: 1.5, noNaN: true }),
        fc.double({ min: 1, max: 3, noNaN: true }),
        fc.double({ min: 0.01, max: 5, noNaN: true }),
        (y, depth, tilt, projY, movedDepth) => {
          const up = { y: Math.cos(tilt), z: Math.sin(tilt) };
          fc.pre(Math.abs(up.z) > 0.05 && Math.abs(movedDepth - 0.1) > 1e-3);
          const centre = { y, z: -depth };
          const lift = (-movedDepth - centre.z) / up.z;
          const target = (projY * (centre.y + lift * up.y)) / movedDepth;
          fc.pre(Math.abs(projY * up.y + target * up.z) > 1e-3);
          const solved = liftForScreenY(centre, up, projY, target);
          const expected = movedDepth < 0.1 ? null : lift;
          const matches =
            solved === expected ||
            (solved !== null && expected !== null && Math.abs(solved - expected) < 1e-6 * (1 + Math.abs(expected)));
          expect(matches, `lift ${solved}, expected ${expected}`).toBe(true);
        },
      ),
    );
  });
});
