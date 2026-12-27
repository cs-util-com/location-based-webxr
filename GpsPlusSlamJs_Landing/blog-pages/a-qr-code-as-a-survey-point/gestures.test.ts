import { describe, expect, it } from "vitest";

import {
  demo,
  DEMO_SECONDS,
  firstWishes,
  goal,
  hang,
  letGo,
  pull,
} from "./gestures";
import { HOME, START, WALK } from "./place";
import { outcome } from "./words";

const by = { dx: 0, dy: 0, scale: 50, az: 0.6, el: 0.66 };

describe("the demonstrations", () => {
  // Why this test matters: movement that never ends drains the phone and gives
  // a reader no quiet page. The last picture is also the one that stays.
  it("end where the scene says most", () => {
    const end = <T extends "lost" | "walk" | "move">(scene: T) =>
      demo(scene, DEMO_SECONDS[scene] + 100);
    expect(end("lost")).toEqual({ on: false, sheet: [...HOME] });
    expect(end("walk").walked).toBeCloseTo(1);
    expect(end("move").moved).toEqual([1.25, -0.95]);
  });

  // Why this test matters: the first scene explains the page by putting the
  // code up. It has to arrive there, and only count once it does.
  it("put the code on the wall and take it off again", () => {
    expect(demo("lost", 1).on).toBe(false);
    expect(demo("lost", 2.5).on).toBe(false);
    expect(demo("lost", 4)).toEqual({ on: true, sheet: [0, 0] });
    expect(demo("lost", 7).on).toBe(false);
  });
});

describe("the handle", () => {
  // Why this test matters: a print let go near the wall should stick, and one
  // let go elsewhere should come back to where the reader found it.
  it("hangs the code up near its place and sends it home otherwise", () => {
    const near = { ...firstWishes(), sheet: [0.6, -0.7] as const };
    expect(letGo("lost", near)).toMatchObject({ on: true, sheet: [0, 0] });
    const off = { ...firstWishes(), sheet: [2, -2] as const };
    expect(letGo("lost", off)).toMatchObject({ on: false, sheet: HOME });
  });

  // Why this test matters: a wall that is almost back would keep every block a
  // little beside its base and look like a mistake.
  it("snaps the wall back to its measured place", () => {
    const almost = { ...firstWishes(), moved: [0.1, -0.1] as const };
    expect(letGo("move", almost).moved).toEqual([0, 0]);
    const away = { ...firstWishes(), moved: [0.5, 0] as const };
    expect(letGo("move", away).moved).toEqual([0.5, 0]);
  });

  // Why this test matters: the phone must follow the finger along the path.
  it("walks the phone as far as the finger goes", () => {
    const from = { ...firstWishes(), walked: 0 };
    const dx = Math.cos(by.az) * by.scale * 3;
    const dy = -Math.sin(by.az) * Math.sin(by.el) * by.scale * 3;
    const { walked } = pull("walk", from, { ...by, dx, dy });
    expect(walked).toBeCloseTo(3 / WALK);
  });
});

describe("goal", () => {
  // Why this test matters: only the first scene can be without a code, and only
  // one scene moves the wall. A leftover from another would contradict the text.
  it("keeps what one scene set out of the others", () => {
    const wishes = { ...hang(firstWishes(), false), walked: 0.5 };
    expect(goal("look", wishes).on).toBe(true);
    expect(goal("walk", wishes)).toMatchObject({
      moved: [0, 0],
      phone: [START[0] + 0.5 * WALK, START[1]],
    });
    expect(goal("lost", wishes)).toMatchObject({ on: false, sheet: HOME });
  });
});

describe("the sentences for a screen reader", () => {
  // Why this test matters: without the picture they are all there is, and they
  // must say what the reader just did.
  it("follow the state", () => {
    const w = firstWishes();
    expect(outcome("lost", hang(w, true))).toMatch(/on the wall/);
    expect(outcome("lost", hang(w, false))).toMatch(/possible places/);
    expect(outcome("move", { ...w, moved: [0, 0] })).toMatch(/measured place/);
    expect(outcome("move", { ...w, moved: [0, 1] })).toMatch(/was moved/);
  });
});
