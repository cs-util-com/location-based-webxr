/**
 * Why these tests matter: a take can be cropped, gone on from and stretched at
 * any moment, also while its figure is in the middle of a jump. A figure that
 * stays hanging there, or goes on a step below the chair it stood on, is seen
 * by everybody.
 */
import { describe, expect, it } from "vitest";
import {
  FRAMES,
  HEIGHTS,
  LED_S,
  ledRecording,
  ledStart,
  SQUIRREL,
  type LedRecording,
} from "../test-support/led-takes";
import type { ActorBase, Pin } from "../theater-document";
import { createActorPath, type PathTake } from "./actor-path";
import type { PlacedFigure } from "./figure-place";
import { jointOf } from "./joint";
import { loadTake } from "./take-media";

const mute = () => Promise.reject(new Error("no sound"));
async function mediaOf({ led, track }: LedRecording) {
  const recording = await loadTake(
    {
      ...{ start: ledStart(), isWhole: true, recordedS: LED_S },
      ...{ voiceChunks: LED_S, poseChunks: LED_S, voice: new Blob() },
      ...{ track, led: { track: led, isShort: false } },
    },
    mute,
  );
  return recording.playedBy(SQUIRREL);
}
type Media = Awaited<ReturnType<typeof mediaOf>>;
const takeOf = (media: Media, over: Partial<PathTake> = {}): PathTake => ({
  ...{ takeId: "a", startS: 0, lengthS: LED_S, isDraft: false, media },
  ...over,
});
const pathOf = (takes: readonly PathTake[], base: ActorBase | null = null) =>
  createActorPath(takes, SQUIRREL.headM, base);
const PIN: Pin = {
  ...{ atS: 0, shift: [0, 0, 0], turn: 0, size: 1, nod: 0, roll: 0 },
  lookAt: null,
};
const heightOf = ({ feet, led }: PlacedFigure): number =>
  feet[1] - led!.groundY;
const distance = (a: PlacedFigure, b: PlacedFigure): number =>
  Math.hypot(...a.feet.map((v, i) => v - b.feet[i]!));

/** The fastest anything goes, metres a second: a jump leaves with 4.4 and
 *  moves across with the hand meanwhile. */
const FASTEST = 9;
const STEP_S = 1 / 240;
/** Looks at every picture from `fromS` to `toS`: none is far from the last. */
function expectNoJump(
  at: (s: number) => PlacedFigure,
  fromS: number,
  toS: number,
  what: string,
): void {
  let last = at(fromS);
  for (let s = fromS + STEP_S; s <= toS; s += STEP_S) {
    const now = at(s);
    expect(distance(now, last), `${what} at ${s}`).toBeLessThan(
      FASTEST * STEP_S,
    );
    last = now;
  }
}
/** The seconds at which the figure flies, over the chair and to nowhere. */
function flightsOf({ led }: LedRecording): readonly [number, number][] {
  const flights: [number, number][] = [];
  led.frames.forEach(({ doing }, i) => {
    if (doing !== "flying") return;
    if (led.frames[i - 1]?.doing !== "flying")
      flights.push([led.times[i]!, led.times[i]!]);
    flights.at(-1)![1] = led.times[i]!;
  });
  return flights;
}
const CASES = HEIGHTS.flatMap((h) => FRAMES.map((f) => [h, f] as const));

describe("a led take that is cropped", () => {
  it.each(CASES)(
    "comes down wherever it ends, for %o at %s frames",
    async (heights, frames) => {
      const recording = ledRecording(frames, heights);
      const media = await mediaOf(recording);
      let inAir = 0;
      for (let lengthS = 0.3; lengthS <= LED_S; lengthS += 0.1) {
        const path = pathOf([takeOf(media, { lengthS })]);
        const at = (s: number) => path.at(s)!.placed;
        const cut = media.placedAt(lengthS)!;
        const surfaceY = Math.min(cut.led!.groundY, cut.feet[1]);
        if (heightOf(cut) > 0.05) inAir += 1;
        expect(distance(at(lengthS), cut)).toBeLessThan(1e-9);
        for (const s of [1, 2, 60]) {
          expect(at(lengthS + s).feet[1]).toBeCloseTo(surfaceY, 9);
        }
        expectNoJump(at, lengthS - 0.05, lengthS + 1, `cut at ${lengthS}`);
      }
      // Carried, falling and flying ones were among them.
      expect(inAir).toBeGreaterThan(10);
    },
  );

  it("does not stay in the squash of a landing", async () => {
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const landedS = flightsOf(recording)[0]![1] + 0.1;
    expect(media.placedAt(landedS)!.led!.squash).toBeGreaterThan(0.1);
    const path = pathOf([takeOf(media, { lengthS: landedS })]);
    expect(path.at(landedS + 1)!.placed.led!.squash).toBe(0);
  });

  it("begins as it was led there, in the middle of a flight too", async () => {
    for (const frames of FRAMES) {
      const recording = ledRecording(frames);
      const media = await mediaOf(recording);
      for (const [a, b] of [[0.7, 0.7], ...flightsOf(recording)]) {
        const fromS = (a! + b!) / 2;
        const path = pathOf([
          takeOf(media, { startS: 5, fromS, lengthS: LED_S - fromS }),
        ]);
        for (let s = 0; s < 1.5; s += 0.01) {
          const { feet, led } = path.at(5 + s)!.placed;
          const was = media.placedAt(fromS + s)!;
          expect(distance({ ...was, feet }, was)).toBeLessThan(1e-9);
          expect(led!.squash).toBeCloseTo(was.led!.squash, 9);
          expect(led!.groundY).toBe(was.led!.groundY);
        }
      }
    }
  });

  it("goes over to its next take from where it came down", async () => {
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const [[a, b]] = flightsOf(recording) as [[number, number]];
    const lengthS = (a + b) / 2;
    for (const pauseS of [0.05, 0.3, 0.7, 3]) {
      const next = takeOf(media, { takeId: "b", startS: lengthS + pauseS });
      const path = pathOf([takeOf(media, { lengthS }), next]);
      const at = (s: number) => path.at(s)!.placed;
      const start = media.placedAt(0)!;
      expect(distance(at(next.startS), start)).toBeLessThan(1e-9);
      // Its shadow is on the way there as well, and never above its feet.
      for (let s = lengthS; s < next.startS; s += 0.01) {
        expect(heightOf(at(s))).toBeGreaterThan(-1e-9);
      }
    }
  });

  it("is found on the ground by a pin behind the cut", async () => {
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const [[a, b]] = flightsOf(recording) as [[number, number]];
    const lengthS = (a + b) / 2;
    const cut = media.placedAt(lengthS)!;
    const pins = [{ ...PIN, atS: lengthS + 3, shift: [1, 0.2, 0] as const }];
    const path = pathOf([takeOf(media, { lengthS, pins })]);
    const { feet, led } = path.at(lengthS + 3)!.placed;
    expect(feet[1]).toBeCloseTo(cut.led!.groundY + 0.2, 6);
    expect(led!.groundY).toBeCloseTo(feet[1], 6);
    expect(path.editAt(lengthS + 3)!.standing.around[1]).toBeCloseTo(
      cut.led!.groundY,
      6,
    );
  });
});

describe("a take that goes on from a led one", () => {
  it.each(CASES)(
    "begins on the surface at the cut, for %o at %s frames",
    async (heights, frames) => {
      const recording = ledRecording(frames, heights);
      const media = await mediaOf(recording);
      const own = media.placedAt(0)!;
      for (let leftAtS = 0.4; leftAtS < LED_S; leftAtS += 0.13) {
        const older = takeOf(media, { lengthS: leftAtS });
        const next = takeOf(media, {
          ...{ takeId: "b", startS: leftAtS, leftAtS, older },
        });
        const cut = media.placedAt(leftAtS)!;
        const { shift } = jointOf(next)!;
        // Both stand on the surface below them, whatever is above it.
        expect(shift[1] + own.led!.groundY).toBeCloseTo(cut.led!.groundY, 9);
        const at = (s: number) => path.at(s)!.placed;
        const path = pathOf([older, next]);
        expect(distance(at(leftAtS), cut)).toBeLessThan(1e-9);
        expectNoJump(at, leftAtS - 0.05, leftAtS + 0.4, `on from ${leftAtS}`);
        const s = 0.5;
        const { feet, led } = at(leftAtS + s);
        const was = media.placedAt(s)!;
        const floorY = Math.min(0, was.feet[1]);
        expect(feet[1]).toBeCloseTo(
          Math.max(floorY, was.feet[1] + shift[1]),
          9,
        );
        expect(led!.groundY).toBeLessThan(feet[1] + 1e-9);
      }
    },
  );

  it("is a chair high on the chair, and so is one after that", async () => {
    // Why this test matters: by the surface at second 0 the figure would sink
    // into the seat as soon as somebody else's sentence is over.
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const first = takeOf(media, { lengthS: 3.8 });
    const second = takeOf(media, {
      ...{ takeId: "b", startS: 3.8, leftAtS: 3.8, lengthS: 1, older: first },
    });
    const third = takeOf(media, {
      ...{ takeId: "c", startS: 4.8, leftAtS: 1, older: second },
    });
    const path = pathOf([first, second, third]);
    for (const s of [3.7, 4.3, 5.3]) {
      expect(path.at(s)!.placed.led!.groundY).toBeCloseTo(0.45, 5);
    }
  });

  it("begins there as well when the way of the older one was lost before", async () => {
    const recording = ledRecording();
    const { led, track } = recording;
    const n = led.times.findIndex((t) => t > 3.5);
    const short = await loadTake(
      {
        ...{ start: ledStart(), isWhole: true, recordedS: LED_S },
        ...{ voiceChunks: 1, poseChunks: 1, voice: new Blob(), track },
        led: {
          track: {
            times: led.times.slice(0, n),
            frames: led.frames.slice(0, n),
          },
          isShort: true,
        },
      },
      mute,
    );
    const older = takeOf(short.playedBy(SQUIRREL), { lengthS: 6 });
    const media = await mediaOf(recording);
    const next = takeOf(media, {
      ...{ takeId: "b", startS: 6, leftAtS: 6, older },
    });
    expect(jointOf(next)!.shift[1]).toBeCloseTo(0.45, 5);
  });
});

describe("a rest of a led take that is made longer", () => {
  /** The rest from `fromS` to `toS`, so many times as long. */
  const rested = (media: Media, fromS: number, toS: number, times: number) => {
    const lengthS = times * (toS - fromS);
    const take = takeOf(media, {
      pauses: [{ fromS, toS, lengthS }],
      lengthS: LED_S + lengthS - (toS - fromS),
    });
    return { take, untilS: fromS + lengthS };
  };

  it("holds it at the nearest moment on the ground, never within a flight", async () => {
    for (const heights of HEIGHTS) {
      for (const frames of FRAMES) {
        const recording = ledRecording(frames, heights);
        const media = await mediaOf(recording);
        for (const [a, b] of flightsOf(recording)) {
          const mid = (a + b) / 2;
          for (const [before, after] of [
            [0.9, 0.9],
            [0.6, 1.2],
            // Hardly any ground, or none, in the rest itself.
            [mid - a + 0.05, b - mid + 0.05],
            [0.1, 0.1],
          ] as const) {
            const [fromS, toS] = [mid - before, mid + after];
            for (const times of [5, 12]) {
              const { take, untilS } = rested(media, fromS, toS, times);
              const path = pathOf([take]);
              const at = (s: number) => path.at(s)!.placed;
              // Most of the time it stands: the longest stretch without a way.
              const held: PlacedFigure[] = [];
              for (let s = fromS; s < untilS; s += 0.02) {
                const [now, next] = [at(s), at(s + 0.02)];
                const isStill = Math.abs(next.feet[1] - now.feet[1]) < 1e-7;
                if (isStill) held.push(now);
              }
              expect(held.length * 0.02).toBeGreaterThan(
                (untilS - fromS) * 0.1,
              );
              for (const one of held) {
                expect(heightOf(one)).toBeLessThan(2e-3);
              }
              expectNoJump(at, fromS - 0.1, untilS + 0.1, `rest at ${fromS}`);
              // Nothing outside of the rest is changed.
              expect(distance(at(untilS), media.placedAt(toS)!)).toBeLessThan(
                1e-6,
              );
            }
          }
        }
      }
    }
  });

  it("holds the moment before a jump when that is nearer", async () => {
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const [a, b] = flightsOf(recording)[0]!;
    // The middle of the rest is in the first part of the flight.
    const mid = a + 0.1 * (b - a);
    const { take, untilS } = rested(media, mid - 1, mid + 1, 6);
    const { placed } = pathOf([take]).at((mid - 1 + untilS) / 2)!;
    expect(placed.feet[1]).toBeCloseTo(0, 2);
    expect(placed.feet[2]).toBeCloseTo(0.1, 1);
  });

  it("leaves one that is carried where the hand holds it", async () => {
    // Why this test matters: that is no flight. The hand meant it.
    const recording = ledRecording();
    const { led } = recording;
    const frames = led.frames.map((one) => ({
      ...one,
      feet: [one.feet[0], 0.8, one.feet[2]] as [number, number, number],
      doing: "carried" as const,
    }));
    const media = await mediaOf({ ...recording, led: { ...led, frames } });
    const { take, untilS } = rested(media, 2, 4, 5);
    expect(pathOf([take]).at((2 + untilS) / 2)!.placed.feet[1]).toBe(0.8);
  });

  it("still meets its pins", async () => {
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const [a, b] = flightsOf(recording)[0]!;
    const atS = (a + b) / 2;
    const pins = [{ ...PIN, atS, shift: [0, 0.3, 0] as const }];
    const { take } = rested(media, atS - 1, atS + 1, 6);
    const path = pathOf([{ ...take, pins }]);
    const { feet } = path.at(path.editAt(atS - 1 + 6)!.sceneS)!.placed;
    expect(feet[1]).toBeCloseTo(media.placedAt(atS)!.feet[1] + 0.3, 2);
  });
});

describe("a rest of a led take that is made shorter", () => {
  it("goes over without a jump of the figure, its shadow or its squash", async () => {
    const recording = ledRecording();
    const media = await mediaOf(recording);
    for (const [fromS, toS] of [
      [1.9, 4.2],
      [2.55, 3.3],
      [5.6, 6.2],
    ] as const) {
      const lengthS = 0.4 * (toS - fromS);
      const path = pathOf([
        takeOf(media, { pauses: [{ fromS, toS, lengthS }], lengthS: 6 }),
      ]);
      let last = path.at(fromS)!.placed;
      for (let s = fromS + STEP_S; s < fromS + 1.3; s += STEP_S) {
        const now = path.at(s)!.placed;
        expect(distance(now, last)).toBeLessThan(FASTEST * STEP_S);
        last = now;
      }
      // Right at the cut nothing of what was left out is seen at once.
      const [before, after] = [fromS, fromS + 1e-6].map(
        (s) => path.at(s)!.placed.led!,
      );
      expect(after!.groundY).toBeCloseTo(before!.groundY, 3);
      expect(after!.squash).toBeCloseTo(before!.squash, 3);
    }
  });
});

describe("a led take that is put elsewhere", () => {
  it("goes its way from there, larger and in the air, with its shadow below", async () => {
    // Why this test matters: a jump of 30 cm stays one of 30 cm when the
    // figure is made twice as large. It must not fly off the more, the larger
    // it is.
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const base: ActorBase = {
      ...{ ...PIN, shift: [1, 0.5, -1], size: 2.5, takeId: "a" },
      around: [0, 0, 0.8],
    };
    const path = pathOf([takeOf(media)], base);
    for (const t of [0, 1, 2.2, 2.6, 2.9, 4, 6.2]) {
      const { feet, led, size } = path.at(t)!.placed;
      const was = media.placedAt(t)!;
      expect(size).toBe(2.5);
      expect(feet).toEqual([
        expect.closeTo(was.feet[0] + 1, 9),
        expect.closeTo(was.feet[1] + 0.5, 9),
        expect.closeTo(was.feet[2] - 1, 9),
      ]);
      expect(led!.groundY).toBeCloseTo(was.led!.groundY + 0.5, 9);
      expect(led!.squash).toBe(was.led!.squash);
    }
  });

  it("is put right by three pins around a jump that failed", async () => {
    const recording = ledRecording();
    const media = await mediaOf(recording);
    const pins = [
      { ...PIN, atS: 5.9 },
      { ...PIN, atS: 6.3, shift: [0.3, 0.5, 0] as const },
      { ...PIN, atS: 6.6, shift: [0.6, 0.45, 0] as const },
    ];
    const path = pathOf([takeOf(media, { pins })]);
    for (const { atS, shift } of pins) {
      const { feet } = path.at(atS)!.placed;
      const was = media.placedAt(atS)!.feet;
      feet.forEach((v, i) => expect(v).toBeCloseTo(was[i]! + shift[i]!, 9));
    }
    // Between two of them evenly, as between any two keyframes.
    const { feet } = path.at(6.1)!.placed;
    expect(feet[0]).toBeCloseTo(media.placedAt(6.1)!.feet[0] + 0.15, 9);
    expect(path.at(7.9)!.placed.feet[1]).toBeCloseTo(0.45, 6);
  });
});
