/**
 * Why these tests matter: the mesh of the room is gone when a take is played.
 * What is not in these files, or cannot be read out of them, nobody can lead
 * again the same way.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  FRAMES,
  HEIGHTS,
  LED_S,
  ledBy,
  ledRecording,
} from "../test-support/led-takes";
import {
  decodeLedTrack,
  encodeLedTrack,
  interpolateLed,
  ledFrameOf,
  recordLed,
} from "./led-track";
import type { PuppetState } from "./puppet-walk";
import { EMPTY_ROOM } from "./room-mesh";

const STATE: PuppetState = {
  ...{ feet: [1, 0.5, 2], groundY: 0.25, isKnown: true, doing: "carried" },
  ...{ yaw: 0.5, squash: 0.25, strayM: 0 },
};
const NUMBERS = 8;
const rowsOf = (file: ArrayBuffer): number[] => [...new Float32Array(file)];

describe("a way that is recorded", () => {
  it("has the surface that is really below in a flight", () => {
    // Why this test matters: the walk itself says where a jump began. By that
    // the shadow would stay on the floor while the figure is over the chair,
    // and a take that is cut there would let it fall through the seat.
    for (const heights of HEIGHTS) {
      const { led, states } = ledRecording(60, heights);
      const seatY = heights.floorY + heights.seatM;
      const over = led.frames.filter(
        ({ doing, feet }) => doing === "flying" && feet[2] < -0.2,
      );
      expect(over.length).toBeGreaterThan(3);
      for (const { groundY } of over) expect(groundY).toBeCloseTo(seatY, 5);
      expect(
        states.some((s) => s.doing === "flying" && s.groundY! < seatY - 0.1),
      ).toBe(true);
      // The hands do what they are here for.
      const jumps = led.frames.filter(
        (one, i) =>
          one.doing !== "flying" && led.frames[i - 1]?.doing === "flying",
      );
      expect(jumps.map(({ feet }) => feet[1])).toEqual([
        expect.closeTo(seatY, 1),
        expect.closeTo(heights.floorY, 1),
      ]);
    }
  });

  it("stands where it is while no surface is known", () => {
    const { frames } = ledBy([{ ...STATE, groundY: null }]).from(0);
    expect(frames[0]!.groundY).toBe(0.5);
  });

  it("knows the surface in its very first frame", () => {
    // Why this test matters: the walk knows none there. Where its hand is
    // would pass for the surface that a take began on, and one that goes on
    // from another would be joined that much too low.
    for (const heights of HEIGHTS) {
      const { states, led } = ledRecording(30, heights);
      expect(states[0]!.groundY).toBeNull();
      expect(led.frames[0]!.groundY).toBeCloseTo(heights.floorY, 6);
    }
  });

  it("leaves out what could not be read back", () => {
    // Why this test matters: one frame that is no number would end the way
    // there for whoever reads it.
    const recorder = recordLed();
    const add = (ms: number, over: Partial<PuppetState>) =>
      recorder.add(ms, ledFrameOf({ ...STATE, ...over }, EMPTY_ROOM));
    recorder.add(0, null);
    add(100, {});
    add(200, { feet: [NaN, 0, 0] });
    add(300, { yaw: Infinity });
    add(400, { feet: [1e300, 0, 0] });
    add(NaN, {});
    add(100, {});
    add(500, {});
    expect(recorder.from(100).times).toEqual([0, 0.4]);
  });
});

describe("a way at any second", () => {
  const way = ledBy([
    { ...STATE, yaw: 3 },
    { ...STATE, feet: [2, 0.5, 2], yaw: -3, squash: 0.75, doing: "ducked" },
  ]).from(0);
  // A second between two frames is a pause; these are nearer.
  const near = { ...way, times: [0, 0.2] };

  it("is between two frames, and turns the short way", () => {
    const half = interpolateLed(near, 0.1)!;
    expect(half.feet).toEqual([1.5, 0.5, 2]);
    expect(Math.abs(half.yaw)).toBeCloseTo(Math.PI, 9);
    expect(half.squash).toBe(0.5);
    // Half a duck is none, and half a surface neither.
    expect(half.doing).toBe("ducked");
  });

  it("stays before a pause, before the first and after the last frame", () => {
    expect(interpolateLed(way, 0.9)).toBe(way.frames[0]);
    expect(interpolateLed(way, -1)).toBe(way.frames[0]);
    expect(interpolateLed(way, 1)).toBe(way.frames[1]);
    expect(interpolateLed(way, 9)).toBe(way.frames[1]);
    expect(interpolateLed({ times: [], frames: [] }, 0)).toBeNull();
  });
});

describe("the files of a way", () => {
  it("have eight numbers a frame", () => {
    // Why this test matters: files of today are read by every page to come.
    const all = (["carried", "standing", "ducked", "flying"] as const).map(
      (doing) => ({ ...STATE, doing }),
    );
    const file = encodeLedTrack(ledBy(all).from(0));
    expect(rowsOf(file)).toEqual(
      [0, 1, 2, 3].flatMap((n) => [n, 1, 0.5, 2, 0.5, 0.25, 0.25, n]),
    );
  });

  it.each(FRAMES)("give back what was recorded at %s frames", (frames) => {
    const { led, times } = ledRecording(frames);
    const cuts = [0, 40, 41, 100, times.length];
    const files = cuts
      .slice(1)
      .map((to, i) =>
        encodeLedTrack(
          { times: led.times.slice(0, to), frames: led.frames.slice(0, to) },
          cuts[i],
        ),
      );
    const { track, ledChunks } = decodeLedTrack(files);
    expect(ledChunks).toBe(4);
    expect(track.times).toHaveLength(times.length);
    track.frames.forEach((frame, i) => {
      const was = led.frames[i]!;
      expect(Math.abs(track.times[i]! - times[i]!)).toBeLessThan(1e-6 * LED_S);
      expect(frame.doing).toBe(was.doing);
      frame.feet.forEach((v, axis) =>
        expect(Math.abs(v - was.feet[axis]!)).toBeLessThan(1e-6),
      );
      expect(Math.abs(frame.groundY - was.groundY)).toBeLessThan(1e-6);
      expect(Math.abs(frame.squash - was.squash)).toBeLessThan(1e-6);
    });
  });

  // Why this test matters: a page can be gone, and a disk can be bad, at any
  // byte. All that is good before that is the person's.
  it("are read up to the first frame that is none, wherever that is", () => {
    const { led } = ledRecording(30);
    const count = led.times.length;
    const parts = [0, 60, 120, 180, count];
    const good = parts
      .slice(1)
      .map((to, i) =>
        encodeLedTrack(
          { times: led.times.slice(0, to), frames: led.frames.slice(0, to) },
          parts[i],
        ),
      );
    const bad = fc.constantFrom(
      ...[NaN, Infinity, -Infinity].map((v) => ({ v, column: null })),
      { v: 1.5, column: 7 },
      { v: 4, column: 7 },
      { v: -1, column: 7 },
      { v: 1.1, column: 5 },
      { v: -0.1, column: 5 },
      { v: -5, column: 0 },
      { v: null, column: null },
    );
    fc.assert(
      fc.property(
        fc.nat({ max: count - 1 }),
        fc.nat({ max: NUMBERS - 1 }),
        bad,
        (at, any, { v, column }) => {
          const n = parts.filter((first) => first <= at).length - 1;
          const place = (at - parts[n]!) * NUMBERS;
          const files = [...good];
          if (v === null) {
            // Torn within this frame, by bytes and not by numbers.
            files[n] = good[n]!.slice(0, place * 4 + any * 4 + 1);
          } else {
            const numbers = new Float32Array(good[n]!.slice(0));
            numbers[place + (column ?? any)] = v;
            files[n] = numbers.buffer;
          }
          const { track, ledChunks } = decodeLedTrack(files);
          // The very first frame has nothing before it that is later.
          fc.pre(!(at === 0 && column === 0));
          expect(track.times).toHaveLength(at);
          expect(track.frames).toHaveLength(at);
          expect(ledChunks).toBe(n);
        },
      ),
      { numRuns: 300 },
    );
  });
});
