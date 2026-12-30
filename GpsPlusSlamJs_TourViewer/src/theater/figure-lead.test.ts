/**
 * Why these tests matter: this runs in every frame while somebody speaks lines
 * that cannot be spoken again the same way. It must have a figure at once,
 * whatever is known of the room, and must not let it jump when more is known.
 */
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { wayThrough } from "../test-support/puppet-hands";
import {
  createFigureLead,
  handOf,
  overHand,
  type MeshNow,
} from "./figure-lead";
import type { LedFrame } from "./led-track";
import { DEFAULT_SETTINGS } from "./lead-settings";
import { boxesOf } from "./made-room";
import { createRoomMesh, type Point } from "./room-mesh";

const phoneAt = (x: number, y: number, z: number, turn = new Quaternion()) => ({
  position: [x, y, z] as [number, number, number],
  rotation: turn.toArray(),
});
/** A level phone whose hand is there. */
const holding = ([x, y, z]: Point) =>
  phoneAt(x, y, z + DEFAULT_SETTINGS.aheadM);

it("has the hand in the middle of what the phone sees", () => {
  const down = new Quaternion().setFromAxisAngle(
    new Vector3(1, 0, 0),
    -Math.PI / 6,
  );
  const { at, yaw } = handOf(phoneAt(1, 1.2, 2, down), 0.6);
  expect(at[0]).toBeCloseTo(1);
  expect(at[1]).toBeCloseTo(1.2 - 0.3);
  expect(at[2]).toBeCloseTo(2 - 0.6 * Math.cos(Math.PI / 6));
  expect(yaw).toBeCloseTo(0);
});

it("turns with the phone to the left", () => {
  const left = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    Math.PI / 2,
  );
  const { at, yaw } = handOf(phoneAt(0, 0, 0, left), 1);
  expect(at[0]).toBeCloseTo(-1);
  expect(yaw).toBeCloseTo(Math.PI / 2);
});

it("looks for the surface from over a hand that is pressed down", () => {
  // Why this test matters: a hand that ducks the figure on a chair is within
  // the seat. Looked down from there, the chair is gone and the figure falls.
  const down = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -1);
  const [x, y, z] = overHand(phoneAt(1, 0.9, 2, down));
  expect(y).toBe(0.9);
  const { at } = handOf(phoneAt(1, 0.9, 2, down), DEFAULT_SETTINGS.aheadM);
  expect([x, z]).toEqual([at[0], at[2]]);
  // A phone that looks up is below its hand.
  expect(overHand(phoneAt(0, 0.9, 0, down.invert()))[1]).toBeGreaterThan(1.3);
});

const SEAT_M = 0.45;
const inChair = ([x, , z]: Point): boolean =>
  x > 0.25 && x < 0.7 && z > -0.6 && z < -0.15;
/** The floor lies a bit beside that of the stage, as it always does. */
const ROOM = createRoomMesh(
  boxesOf([
    { from: [-2, -0.1, -2], to: [2, 0.02, 2] },
    { from: [0.25, 0.02, -0.6], to: [0.7, SEAT_M, -0.15] },
  ]),
);
const FPS = 60;
/** From the free floor before the chair, down and up onto it. */
const LEAP = wayThrough([
  [0, [0.47, 0.2, 0.8]],
  [1.5, [0.47, 0.1, 0.1]],
  [2, [0.47, -0.12, 0.1]],
  [2.3, [0.47, -0.12, 0.1]],
  [2.7, [0.47, 0.7, -0.37]],
  [5, [0.47, 0.55, -0.37]],
]);

interface Led {
  readonly timeS: number;
  readonly frame: LedFrame;
}
/** Leads for 5 s; the mesh and the hit test are there from these seconds
 *  on. */
function leap(meshFromS: number, hitFromS: number) {
  let timeS = 0;
  const mesh = (): MeshNow | null =>
    timeS >= meshFromS ? { room: ROOM, builtS: meshFromS } : null;
  const surfaceY = (): number | null => {
    if (timeS < hitFromS) return null;
    return inChair(LEAP(timeS).at) ? SEAT_M : 0.01;
  };
  const lead = createFigureLead({ mesh, surfaceY });
  lead.anew();
  const all: Led[] = [];
  for (let i = 0; i <= 5 * FPS; i++) {
    timeS = i / FPS;
    all.push({
      timeS,
      frame: lead.step(timeS * 1000, holding(LEAP(timeS).at))!,
    });
  }
  return { all, facts: lead.facts() };
}

const NEVER = Infinity;
describe("a figure that is led onto a chair", () => {
  it.each([
    ["a mesh", 0, NEVER, "mesh"],
    ["only what is seen below the hand", NEVER, 0, "hit"],
    ["both", 0, 0, "mesh"],
    ["a mesh that comes before the jump", 1, 0, "mesh"],
    ["a mesh that comes in the jump", 2.55, 0, "mesh"],
    ["a mesh that comes when it is up there", 4, 0, "mesh"],
  ])("gets there with %s", (_, meshFromS, hitFromS, on) => {
    const { all, facts } = leap(meshFromS, hitFromS);
    const { frame } = all.at(-1)!;
    expect(frame.feet[1]).toBeCloseTo(SEAT_M, 2);
    expect(frame.doing).toBe("standing");
    expect(all.some((one) => one.frame.doing === "ducked")).toBe(true);
    expect(all.some((one) => one.frame.doing === "flying")).toBe(true);
    expect(facts.standsOn).toBe(on);
  });

  it("does not jump from place to place, whenever something is known", () => {
    // Why this test matters: what is known of the room changes in the middle
    // of a line. A figure that is elsewhere in the next frame ruins the take.
    for (let meshS = 0; meshS <= 5; meshS += 0.25) {
      for (const hitS of [0, 1.7, 3, NEVER]) {
        const { all } = leap(meshS, hitS);
        for (const [i, { frame }] of all.entries()) {
          const was = all[i - 1]?.frame.feet ?? frame.feet;
          const far = Math.hypot(...frame.feet.map((v, k) => v - was[k]!));
          // 4 m a second across, and as fast upwards or down.
          expect(far, `${meshS} ${hitS} ${i}`).toBeLessThan(6.5 / FPS);
        }
      }
    }
  });

  it("has a figure in the first frame, with nothing known at all", () => {
    const { all, facts } = leap(NEVER, NEVER);
    expect(all.every(({ frame }) => Number.isFinite(frame.groundY))).toBe(true);
    // It comes down to the floor of the stage, and jumps from there.
    expect(all[Math.round(1.8 * FPS)]!.frame.groundY).toBe(0);
    expect(facts).toEqual({
      ...{ standsOn: "floor", meshAgeS: null },
      ...{ surfaceS: null, surfaceFrom: null },
    });
  });
});

describe("what the log is told", () => {
  it("is when a surface was known first, whatever is known later", () => {
    const { facts } = leap(2, 1);
    expect(facts.surfaceS).toBeCloseTo(1, 1);
    expect(facts.surfaceFrom).toBe("hit");
    expect(facts.meshAgeS).toBeCloseTo(3);
  });
});

describe("a new count", () => {
  it("begins the way anew where the phone is by then", () => {
    // Why this test matters: a second take that begins with the end of the
    // first one flies through the room to its hand.
    const lead = createFigureLead({ mesh: () => null, surfaceY: () => 0.3 });
    lead.anew();
    for (let ms = 0; ms < 2000; ms += 20) lead.step(ms, holding([0, 0.4, 0]));
    lead.anew();
    expect(lead.facts().surfaceS).toBeNull();
    expect(lead.step(2020, null)).toBeNull();
    expect(lead.step(2040, holding([1.5, 0.5, 1]))!.feet).toEqual([
      1.5, 0.5, 1,
    ]);
    expect(lead.step(2060, null)!.feet[0]).toBe(1.5);
  });
});
