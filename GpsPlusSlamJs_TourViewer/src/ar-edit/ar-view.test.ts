/**
 * Why these tests matter: every gesture goes from the world to the screen and
 * back. A sign or a scale off here makes an item run away from the finger, or
 * lets it fly behind the viewer once the finger is over the horizon.
 */
import fc from "fast-check";
import { uniformIn } from "gps-plus-slam-app-framework/test-utils/uniform-arbitrary";
import { describe, expect, it } from "vitest";

import type { ScreenPoint } from "../editor3d/gizmo-maths.js";
import { phoneView } from "./ar-test-view.js";
import {
  beside,
  groundUnder,
  liftToReach,
  metresPerPxAt,
  projectToScreen,
  pushedOver,
  upOnScreen,
  wayThrough,
} from "./ar-view.js";

const anyView = fc
  .record({
    x: uniformIn(-3, 3),
    z: uniformIn(-3, 3),
    eyeM: uniformIn(1, 2),
    pitchDeg: uniformIn(0, 80),
    headingDeg: uniformIn(-180, 180),
    rollDeg: uniformIn(-30, 30),
  })
  .map(phoneView);

describe("projectToScreen", () => {
  it("draws what lies straight ahead in the middle, north up and east right", () => {
    const view = phoneView({ pitchDeg: 0 });
    const ahead = projectToScreen(view, { x: 0, y: 1.6, z: -5 })!;
    expect(ahead.x).toBeCloseTo(206);
    expect(ahead.y).toBeCloseTo(457.5);
    const east = projectToScreen(view, { x: 1, y: 1.6, z: -5 })!;
    expect(east.x).toBeGreaterThan(206);
    const low = projectToScreen(view, { x: 0, y: 0, z: -5 })!;
    expect(low.y).toBeGreaterThan(457.5);
  });

  it("gives nothing for a point behind the viewer or at the lens", () => {
    expect(projectToScreen(phoneView(), { x: 0, y: 1.6, z: 3 })).toBeNull();
    const level = phoneView({ pitchDeg: 0 });
    expect(projectToScreen(level, { x: 0, y: 1.6, z: -0.05 })).toBeNull();
  });
});

describe("wayThrough", () => {
  // Why: whoever is too near to be drawn whole is found along this way. With
  // the wrong sign it leads to those behind the person.
  it("leads from the eye to what is drawn there, never backwards", () => {
    fc.assert(
      fc.property(
        anyView,
        uniformIn(0, 412),
        uniformIn(0, 915),
        uniformIn(0.5, 20),
        (view, x, y, far) => {
          const way = wayThrough(view, { x, y });
          expect(Math.hypot(way.x, way.y, way.z)).toBeCloseTo(1, 9);
          const { eye } = view;
          const drawn = projectToScreen(view, {
            x: eye.x + way.x * far,
            y: eye.y + way.y * far,
            z: eye.z + way.z * far,
          })!;
          expect(drawn.x).toBeCloseTo(x, 4);
          expect(drawn.y).toBeCloseTo(y, 4);
        },
      ),
    );
  });
});

describe("groundUnder", () => {
  it("finds the spot again that was drawn at a point, from any side", () => {
    fc.assert(
      fc.property(
        anyView,
        uniformIn(0, 412),
        uniformIn(0, 915),
        (view, x, y) => {
          const spot = groundUnder(view, { x, y }, 0, 30);
          fc.pre(spot !== null);
          const drawn = projectToScreen(view, { ...spot, y: 0 })!;
          expect(drawn.x).toBeCloseTo(x, 5);
          expect(drawn.y).toBeCloseTo(y, 5);
        },
      ),
    );
  });

  it("has nothing at and above the horizon, nor beyond the farthest distance", () => {
    const view = phoneView({ pitchDeg: 0 });
    expect(groundUnder(view, { x: 206, y: 457.5 }, 0, 1e9)).toBeNull();
    expect(groundUnder(view, { x: 206, y: 300 }, 0, 1e9)).toBeNull();
    const at29 = projectToScreen(view, { x: 0, y: 0, z: -29 })!;
    const at31 = projectToScreen(view, { x: 0, y: 0, z: -31 })!;
    expect(groundUnder(view, at29, 0, 30)?.z).toBeCloseTo(-29);
    expect(groundUnder(view, at31, 0, 30)).toBeNull();
  });
});

describe("liftToReach", () => {
  it("raises a point to where it is drawn, however the phone is held", () => {
    fc.assert(
      fc.property(
        anyView,
        uniformIn(-4, 4),
        uniformIn(-4, 4),
        uniformIn(0, 3),
        (view, x, z, lift) => {
          const from = { x, y: 0, z };
          const at = projectToScreen(view, { x, y: lift, z });
          // Straight below or above the eye a lift hardly shows.
          fc.pre(
            at !== null &&
              projectToScreen(view, from) !== null &&
              Math.hypot(x - view.eye.x, z - view.eye.z) > 0.5,
          );
          expect(liftToReach(view, from, at)).toBeCloseTo(lift, 4);
        },
      ),
    );
  });

  it("does not count what the finger does to the side", () => {
    const view = phoneView();
    const from = { x: 0, y: 0, z: -3 };
    const up = projectToScreen(view, { ...from, y: 1 })!;
    const lift = liftToReach(view, from, { x: up.x + 150, y: up.y });
    expect(lift).toBeCloseTo(1, 6);
  });

  it("never brings a point within 10 cm of the lens", () => {
    // Looking steeply down, the item rises toward the viewer.
    const view = phoneView({ pitchDeg: 85 });
    const from = { x: 0, y: 0, z: -0.2 };
    fc.assert(
      fc.property(uniformIn(-3000, 3000), (y) => {
        const lift = liftToReach(view, from, { x: 206, y });
        if (lift === null) return;
        const p = { ...from, y: lift };
        expect(projectToScreen(view, p)).not.toBeNull();
      }),
    );
  });

  it("gives nothing when the phone looks straight along the vertical", () => {
    const view = phoneView({ pitchDeg: 90 });
    const below = { x: 0, y: 0, z: 0 };
    expect(upOnScreen(view, below)).toBeNull();
    expect(liftToReach(view, below, { x: 206, y: 300 })).toBeNull();
  });
});

describe("metresPerPxAt", () => {
  it("is the length one pixel covers at the point", () => {
    const view = phoneView({ pitchDeg: 0 });
    const p = { x: 0, y: 1.6, z: -6 };
    const m = metresPerPxAt(view, p)!;
    const beside = projectToScreen(view, { ...p, x: m })!;
    expect(beside.x - 206).toBeCloseTo(1, 6);
    expect(metresPerPxAt(view, { ...p, z: 6 })).toBeNull();
  });
});

describe("pushedOver", () => {
  const UP: ScreenPoint = { x: 0, y: -100 };
  const RIGHT: ScreenPoint = { x: 100, y: 0 };
  it.each([-80, 0, 45, 90])(
    "goes away from the person upwards and to their right, %d degrees down",
    (pitchDeg) => {
      // They look east: away is east, and their right is south.
      const view = phoneView({ headingDeg: 90, pitchDeg });
      const p = { x: -2, y: 0, z: 0 };
      const away = pushedOver(view, p, UP)!;
      expect(away.x).toBeGreaterThan(p.x + 0.2);
      expect(away.z).toBeCloseTo(0, 6);
      const aside = pushedOver(view, p, RIGHT)!;
      expect(aside.z).toBeGreaterThan(0.1);
      expect(aside.x).toBeCloseTo(p.x, 6);
    },
  );

  // Why: the ring of a figure on a high shelf is seen from below. Pushed the
  // other way it would sink while the finger goes up.
  it("comes nearer upwards on a plane above the eye", () => {
    const p = { x: 0, y: 2.6, z: -3 };
    const to = pushedOver(phoneView(), p, UP)!;
    expect(to.z).toBeGreaterThan(p.z + 0.2);
    expect(to.z).toBeLessThan(0);
  });

  it("goes sideways as far as it is drawn, where it lies ahead", () => {
    const view = phoneView({ pitchDeg: 0 });
    const p = { x: 0, y: 0, z: -0.4 };
    const to = pushedOver(view, p, RIGHT)!;
    const [a, b] = [p, { ...to, y: 0 }].map((at) => projectToScreen(view, at)!);
    expect(b!.x - a!.x).toBeCloseTo(100, 6);
  });

  it("goes nowhere while the phone lies on its side", () => {
    const view = phoneView({ pitchDeg: 0, rollDeg: 90 });
    expect(pushedOver(view, { x: 0, y: 0, z: 2 }, UP)).toBeNull();
  });
});

describe("beside", () => {
  it("is drawn that many pixels away, however the phone is held", () => {
    fc.assert(
      fc.property(
        anyView,
        uniformIn(-4, 4),
        uniformIn(-4, 4),
        uniformIn(-200, 200),
        uniformIn(-200, 200),
        (view, x, z, dx, dy) => {
          const p = { x, y: 0.5, z };
          const from = projectToScreen(view, p);
          fc.pre(from !== null);
          const to = projectToScreen(view, beside(view, p, { x: dx, y: dy })!)!;
          expect(to.x - from.x).toBeCloseTo(dx, 5);
          expect(to.y - from.y).toBeCloseTo(dy, 5);
        },
      ),
    );
  });
});
