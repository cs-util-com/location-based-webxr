import { describe, expect, it } from "vitest";

import { beside, CODE, SOUTH, WALK_START, walkPose } from "./places";
import {
  aimAtCode,
  isSculptureInView,
  lookFrom,
  marksOf,
  project,
  type Pose,
} from "./view";

// Why these tests matter: the page says that an object is corrected only while
// it is out of view, and that a walk makes the fit better but not perfect. The
// drawing has to keep both promises on every size of screen.

const PHONE = { w: 390, h: 456, wide: false, text: 390 };
const DESKTOP = { w: 1440, h: 900, wide: true, text: 554 };
const SCREENS: [string, typeof PHONE][] = [
  ["a phone", PHONE],
  ["a desktop", DESKTOP],
];

const pose = (changes: Partial<Pose> = {}): Pose => ({
  az: SOUTH,
  rho: 4.1,
  aim: 0,
  slipX: 0,
  slipY: 0,
  fitX: 0,
  fitY: 0,
  fitR: 0,
  size: 1,
  red: 0,
  blue: 0,
  blur: 0,
  turn: 0,
  bob: 0,
  scan: 0,
  ...changes,
});

describe.each(SCREENS)("the view on %s", (_name, stage) => {
  it("shows the plinth in the middle of the resting phone", () => {
    const view = lookFrom(stage, pose());

    expect(project(view, [0, 0, 1.4])?.x).toBeCloseTo(view.cx);
    expect(view.x).toBe(0);
    expect(view.cx - view.pw / 2).toBeGreaterThan(stage.wide ? stage.text : 0);
    expect(view.cx + view.pw / 2).toBeLessThan(stage.w);
  });

  it("keeps the phone on the stage, however far it is turned", () => {
    for (const aim of [-1.25, 1.25]) {
      const view = lookFrom(stage, pose({ aim }));

      expect(view.cx + view.x - view.pw / 2).toBeGreaterThan(0);
      expect(view.cx + view.x + view.pw / 2).toBeLessThan(stage.w);
    }
  });

  it("has the code in the middle of the screen after turning to it", () => {
    const from = pose({ az: SOUTH - 0.05 });
    const aim = aimAtCode(lookFrom(stage, from));
    const view = lookFrom(stage, { ...from, aim });
    const code = project(view, CODE);

    expect(Math.abs((code?.x ?? 0) - view.cx - view.x)).toBeLessThan(
      view.pw / 2,
    );
  });

  it("loses sight of the sculpture and of its place only when turned away", () => {
    const [fitX, fitY] = beside(SOUTH - 0.3, 1.9, 3.5);
    const waiting = pose({ az: SOUTH - 0.3, fitX, fitY });
    const seenAt = (aim: number) => {
      const turned = { ...waiting, aim };
      return isSculptureInView(lookFrom(stage, turned), turned);
    };

    expect(seenAt(0)).toBe(true);
    // Where the button "Look away" turns the phone.
    expect(seenAt(-0.92)).toBe(false);
  });

  it("counts the empty place as seen, not only the sculpture", () => {
    const far = pose({ fitX: 40, fitY: 0 });

    expect(isSculptureInView(lookFrom(stage, far), far)).toBe(true);
  });
});

describe("project", () => {
  it("gives nothing for a point behind the reader", () => {
    expect(project(lookFrom(PHONE, pose()), [0, -9, 1])).toBeNull();
  });
});

describe("marksOf", () => {
  it("draws the same line at every thing after a jump of the tracking", () => {
    const marks = marksOf(pose({ slipX: 0.5, slipY: -0.25, red: 1 }));

    expect(marks).toHaveLength(9);
    for (const { from, to } of marks) {
      expect(to[0] - from[0]).toBeCloseTo(0.5);
      expect(to[1] - from[1]).toBeCloseTo(-0.25);
    }
  });

  it("draws one line, at the plinth, when the fit is off", () => {
    const marks = marksOf(pose({ fitX: 1, fitY: 2, blue: 1 }));

    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ from: [0, 0], to: [1, 2], ring: 1 });
  });

  it("draws nothing while all is well", () => {
    expect(marksOf(pose())).toEqual([]);
  });
});

describe("walkPose", () => {
  const error = (walked: number) => {
    const { fitX, fitY } = walkPose(walked);
    return Math.hypot(fitX, fitY);
  };

  it("starts where the sculpture was placed", () => {
    const { fitX, fitY, fitR, az } = walkPose(0);

    expect([fitX, fitY, fitR]).toEqual([...WALK_START]);
    expect(az).toBe(SOUTH);
  });

  it("gets better all the way and leaves a rest", () => {
    for (let i = 1; i <= 50; i++) {
      expect(error(i / 50)).toBeLessThanOrEqual(error((i - 1) / 50) + 1e-9);
    }
    expect(error(1) / error(0)).toBeCloseTo(0.35);
  });
});
