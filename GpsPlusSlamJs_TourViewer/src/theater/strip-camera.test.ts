/**
 * Why these tests matter: the person listens and corrects in the same place.
 * Lanes that run off under a finger, or stay where the head no longer is,
 * lose it.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createStripCamera, type StripCamera } from "./strip-camera";

let isCalm = false;
let camera: StripCamera;
/** Frames for so long, with the head at `headS` or going on from there. */
function run(seconds: number, headS = 0, isPlaying = false, isHeld = false) {
  for (let i = 1; i <= Math.round(seconds * 50); i++) {
    camera.frame(0.02, isPlaying ? headS + i / 50 : headS, isPlaying, isHeld);
  }
}
const seenS = () => camera.room().wide / camera.view().perS;

beforeEach(() => {
  isCalm = false;
  camera = createStripCamera(() => isCalm);
  camera.fit(60, 300);
});

it("begins with about 10 s, and shows as many on another width", () => {
  expect(seenS()).toBeCloseTo(10, 9);
  camera.fit(60, 500);
  expect(seenS()).toBeCloseTo(10, 9);
  // Not shown yet: there is no width.
  camera.fit(60, 0);
  expect(camera.room().wide).toBe(500);
});

it("shows all of a play that is shorter than that", () => {
  camera = createStripCamera(() => false);
  camera.fit(0, 300);
  expect(camera.room().totalS).toBe(2);
  expect(camera.x(2)).toBeLessThanOrEqual(300);
});

it("counts from the left end to a second and back, within the play", () => {
  camera.look({ start: 20, perS: 30 });
  expect(camera.x(25)).toBeCloseTo(150, 9);
  expect(camera.s(150)).toBeCloseTo(25, 9);
  expect(camera.s(-9999)).toBe(0);
  expect(camera.s(9999)).toBe(60);
});

describe("another width", () => {
  // Why these tests matter: a phone that is turned must not show other
  // seconds than the ones that were looked at.
  it("leaves the way back to the same seconds", () => {
    isCalm = true;
    camera.look({ start: 20, perS: 30 });
    camera.toggleWhole();
    camera.fit(60, 600);
    camera.toggleWhole();
    expect(camera.view()).toEqual({ start: 20, perS: 60 });
  });

  it("changes nothing about where the lanes are going", () => {
    camera.look({ start: 20, perS: 30 });
    camera.toggleWhole();
    run(1);
    camera.toggleWhole();
    run(0.1);
    const before = seenS();
    camera.fit(60, 600);
    expect(seenS()).toBeCloseTo(before, 9);
    camera.frame(0, 0, false, false);
    expect(seenS()).toBeCloseTo(before, 9);
    run(1);
    expect(camera.view()).toEqual({ start: 20, perS: 60 });
  });
});

describe("while it plays", () => {
  it("goes along once the head is behind the middle", () => {
    run(5, 0, true);
    expect(camera.view().start).toBe(0);
    run(5, 5, true);
    expect(camera.x(10)).toBeCloseTo(180, 6);
  });

  it("comes back to a head that is out of sight", () => {
    run(1, 40, true);
    expect(camera.x(41)).toBeGreaterThan(0);
    expect(camera.x(41)).toBeLessThan(300);
  });

  it("stays where a hand has put it, until it is asked to follow", () => {
    camera.look({ start: 30, perS: 30 });
    run(3, 0, true);
    expect(camera.view().start).toBe(30);
    camera.follow();
    run(1, 3, true);
    expect(camera.view().start).toBeLessThan(5);
  });
});

describe("a finger that lets go", () => {
  it("lets the lanes slide on, and catches them again", () => {
    camera.look({ start: 20, perS: 30 });
    camera.slide(600);
    run(0.1);
    const { start } = camera.view();
    expect(start).toBeGreaterThan(20);
    expect(camera.stop()).toBe(true);
    run(1);
    expect(camera.view().start).toBe(start);
    expect(camera.stop()).toBe(false);
  });

  it("comes to rest by itself, also at the end of the play", () => {
    for (const speed of [600, 90_000]) {
      camera.slide(speed);
      run(4);
      expect(camera.stop()).toBe(false);
    }
  });

  it("does not slide after a slow finger, or where nothing may move", () => {
    camera.slide(40);
    expect(camera.stop()).toBe(false);
    isCalm = true;
    camera.slide(900);
    expect(camera.stop()).toBe(false);
  });
});

describe("the whole play", () => {
  it("is shown, and then what was seen before", () => {
    camera.look({ start: 20, perS: 30 });
    camera.toggleWhole();
    expect(camera.isWhole()).toBe(true);
    run(0.1);
    // On its way, not there yet.
    expect(seenS()).toBeGreaterThan(10);
    expect(seenS()).toBeLessThan(60);
    run(1);
    expect(camera.x(60)).toBeLessThanOrEqual(300);
    camera.toggleWhole();
    run(1);
    expect(camera.view()).toEqual({ start: 20, perS: 30 });
    expect(camera.isWhole()).toBe(false);
  });

  it("is left by a hand, which has nothing to go back to", () => {
    isCalm = true;
    camera.toggleWhole();
    expect(camera.view().start).toBe(0);
    camera.look({ start: 5, perS: 30 });
    expect(camera.isWhole()).toBe(false);
  });
});

it("moves to a gap that is out of sight, and not from one that is there", () => {
  camera.show(30, 33);
  run(1);
  expect(camera.x(30)).toBeGreaterThanOrEqual(0);
  expect(camera.x(33)).toBeLessThanOrEqual(300);
  const view = camera.view();
  camera.show(30.5, 32);
  run(1);
  expect(camera.view()).toEqual(view);
});
