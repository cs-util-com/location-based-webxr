/**
 * Why these tests matter: the person taps anywhere on the strip and also
 * watches the scene through. Both must show the same, and no joint between
 * acting, standing about and the next take may be seen as a jump.
 */
import fc from "fast-check";
import { Euler, Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { createActorPath, JUMP_S, type PathTake } from "./actor-path";
import type { Pin } from "../theater-document";
import type { PlacedFigure } from "./figure-place";
import type { QuietStretch } from "./quiet-stretches";

const HEAD_M = 1.36;
const FRAME_S = 1 / 30;
/** How fast the actor walks in these takes, metres a second. */
const WALK = 1.2;
/** Farthest from one pin to the next, metres, and the least time for it,
 *  seconds. */
const [PINS_M, PINS_S] = [2 * Math.hypot(2, 2), 1.1];
/** The walk, the way from pin to pin, a turn about a place that is up to two
 *  steps away, the last steps to a next take that begins near, and the sway of
 *  standing about; metres a second. All of the way from pin to pin in one
 *  frame would be ten times as much. */
const MOST_ON_GROUND =
  2 * WALK + PINS_M / PINS_S + (2 * Math.PI) / PINS_S + 0.15 + 0.35;
/** Radians a second. Half a circle to one who is looked at takes half a
 *  second, and at its quickest one and a half times that pace; one who comes
 *  on just then and the turn of a jump can fall together with it. */
const MOST_TURN = 2 * ((1.5 * Math.PI) / 0.5) + Math.PI / JUMP_S;

/** Evenly between the two: `fc.double` gives mostly numbers next to 0. */
const n = (min: number, max: number) =>
  fc.integer({ min: 0, max: 1e6 }).map((i) => min + ((max - min) * i) / 1e6);

const byTime = (pins: readonly Pin[]): Pin[] =>
  [...pins].sort((a, b) => a.atS - b.atS);

const quiet: fc.Arbitrary<QuietStretch> = fc
  .record({ lengthS: n(3, 8) })
  .map(({ lengthS }) => ({
    fromS: 0,
    lengthS,
    at: (t) => ({
      x: 0.05 * Math.sin(t),
      y: 0.01 * Math.cos(t),
      z: 0,
      yaw: 0.1 * Math.sin(t),
      pitch: -0.1,
      roll: 0,
    }),
  }));

/** Takes one after the other, each anywhere within three metres. */
const takes: fc.Arbitrary<PathTake[]> = fc
  .array(
    fc.record({
      pauseS: n(1, 6),
      lengthS: n(0.5, 6),
      x: n(-3, 3),
      yaw: n(-3, 3),
      stretches: fc.array(quiet, { maxLength: 2 }),
    }),
    { minLength: 1, maxLength: 4, size: "max" },
  )
  .map((some) => {
    let endS = 0;
    return some.map(({ pauseS, lengthS, x, yaw, stretches }) => {
      const startS = endS + pauseS;
      endS = startS + lengthS;
      const placedAt = (t: number): PlacedFigure => ({
        feet: [x, 0, WALK * t],
        head: {
          position: [0, HEAD_M, 0],
          rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
        },
      });
      const mouthAt = () => "talk-a" as const;
      const media = {
        ...{ placedAt, mouthAt, quiet: stretches },
        recordedS: lengthS,
      };
      const takeId = `take-${startS}`;
      return { takeId, startS, lengthS, media, isDraft: false };
    });
  });

describe("a take that goes on from another", () => {
  // Why this test matters: the two were acted at different places, facing
  // anywhere, and either may be pinned. One frame of the figure elsewhere is
  // what everybody would see.
  it("lets no one see where the one ends and the other begins", () => {
    const pin = (untilS: number) =>
      fc.record({
        atS: n(-0.5, untilS),
        shift: fc.tuple(n(-2, 2), fc.constantFrom(0, 0, 0.5), n(-2, 2)),
        turn: n(-3, 3),
        size: n(0.5, 2),
        nod: n(-0.5, 0.5),
        roll: n(-0.5, 0.5),
        lookAt: fc.constantFrom(null, "jester"),
      });
    const pinsTo = (untilS: number) =>
      fc.uniqueArray(pin(untilS), {
        ...{ maxLength: 3, size: "max" as const },
        comparator: (a, b) => Math.abs(a.atS - b.atS) < 0.05,
      });
    const base = pin(3).map((one) => ({
      ...{ ...one, takeId: "another" },
      around: [0, 0, 0] as const,
    }));
    const acted = fc.record({
      x: n(-3, 3),
      z: n(-3, 3),
      yaw: n(-3, 3),
      nod: n(-1, 1),
      speed: n(0, WALK),
    });
    fc.assert(
      fc.property(
        fc.tuple(acted, acted),
        fc.tuple(pinsTo(6), pinsTo(3)),
        fc.option(base, { nil: null }),
        n(0.3, 4),
        ([first, second], [pins, ownPins], actorsBase, cutS) => {
          const media = (
            { x, z, yaw, nod, speed }: typeof first,
            recordedS: number,
          ) => {
            const q = new Quaternion().setFromEuler(
              new Euler(nod, yaw, 0, "YXZ"),
            );
            const rotation = [q.x, q.y, q.z, q.w] as const;
            const placedAt = (t: number): PlacedFigure => ({
              feet: [
                x - Math.sin(yaw) * speed * t,
                0,
                z - Math.cos(yaw) * speed * t,
              ],
              head: { position: [0, HEAD_M + nod / 10, 0], rotation },
            });
            const mouthAt = () => "idle" as const;
            return { placedAt, mouthAt, quiet: [], recordedS };
          };
          const older: PathTake = {
            ...{ takeId: "a", startS: 1, lengthS: 6, isDraft: false },
            ...{ media: media(first, 6), pins: byTime(pins) },
          };
          const startS = 1 + cutS;
          const on: PathTake = {
            ...{ takeId: "b", startS, lengthS: 3, isDraft: false },
            ...{ media: media(second, 3), older },
            // A pin of its own at the start puts it elsewhere.
            pins: byTime(ownPins.filter(({ atS }) => atS > 0.05)),
          };
          const path = createActorPath(
            [{ ...older, lengthS: cutS }, on],
            HEAD_M,
            actorsBase,
          );
          const jester = { feet: [0, 0, 50] as const, sinceS: 99 };
          const at = (t: number) => path.at(t, () => jester)!.placed;
          // Two pins may be 0.05 s apart: within so short a time even such a
          // way is less than the bound, and only a break is more.
          const [a, b] = [at(startS - 1e-5), at(startS + 1e-5)];
          const farM = Math.hypot(...a.feet.map((v, i) => v - b.feet[i]!));
          expect(farM).toBeLessThan(0.01);
          const [headA, headB] = [a, b].map(
            ({ head }) => new Quaternion(...head.rotation),
          );
          expect(headA!.angleTo(headB!)).toBeLessThan(0.01);
          const rises = a.head.position[1] - b.head.position[1];
          expect(Math.abs(rises)).toBeLessThan(0.001);
        },
      ),
      { numRuns: 300 },
    );
  }, 30_000);
});

describe("an actor's way through the scene", () => {
  it("is the same whether one plays it through or taps at a moment", () => {
    fc.assert(
      fc.property(takes, fc.array(n(0, 60)), (some, taps) => {
        const played = createActorPath(some, HEAD_M);
        const tapped = createActorPath([...some].reverse(), HEAD_M);
        for (const t of taps) tapped.at(t);
        for (let t = 0; t < 60; t += 0.7) {
          expect(tapped.at(t)).toEqual(played.at(t));
        }
      }),
      { numRuns: 30 },
    );
  });

  it("holds no jump, whatever is pinned and whoever is looked at", () => {
    const pin = fc.record({
      atS: n(0, 0.5),
      shift: fc.tuple(n(-2, 2), fc.constant(0), n(-2, 2)),
      turn: n(-3, 3),
      size: fc.constant(1),
      nod: fc.constant(0),
      roll: fc.constant(0),
      lookAt: fc.constantFrom(null, "far away"),
    });
    /** Pins a second and more apart: a jump has its time between them. */
    const pinned = fc
      .tuple(
        takes,
        fc.array(fc.array(pin, { maxLength: 4, size: "max" }), {
          minLength: 4,
          maxLength: 4,
        }),
      )
      .map(([some, all]) =>
        some.map((take, i): PathTake => {
          const pins = (all[i] ?? [])
            .map((one, j) => ({ ...one, atS: one.atS + 1.6 * j }))
            .filter((one) => one.atS < take.lengthS);
          return pins.length > 0 ? { ...take, pins } : take;
        }),
      );
    fc.assert(
      fc.property(pinned, n(0, 20), (some, comesS) => {
        const path = createActorPath(some, HEAD_M);
        // So far that the way to it does not change while the figure goes.
        const feet = [1e7, 0, 0] as const;
        const placed = Array.from({ length: 45 / FRAME_S }, (_, i) => {
          const nowS = i * FRAME_S;
          return path.at(nowS, (_, agoS) => {
            const sinceS = nowS - agoS - comesS;
            return sinceS < 0 ? null : { feet, sinceS };
          })?.placed;
        });
        // Once it is there it stays.
        const there = placed.slice(placed.findIndex((one) => one));
        expect(there).not.toContain(undefined);
        const frames = there as PlacedFigure[];
        const far = (a: PlacedFigure, b: PlacedFigure): number =>
          Math.hypot(b.feet[0] - a.feet[0], b.feet[2] - a.feet[2]);
        const isInAir = ({ feet: [, y] }: PlacedFigure) => y > 1e-9;
        let tookOff = 0;
        frames.slice(1).forEach((now, i) => {
          const last = frames[i]!;
          if (!isInAir(last)) tookOff = i;
          let mostM = MOST_ON_GROUND * FRAME_S;
          if (isInAir(last) || isInAir(now)) {
            // As quick as the jump is far, on top of its own steps.
            const landing = frames.findIndex((f, j) => j > i && !isInAir(f));
            const jumpM = far(frames[tookOff]!, frames[landing]!);
            mostM += (jumpM * FRAME_S) / (JUMP_S - FRAME_S);
          }
          expect(far(last, now)).toBeLessThan(mostM);
          const rises = now.head.position[1] - last.head.position[1];
          expect(Math.abs(rises)).toBeLessThan(0.003);
          const [a, b] = [last, now].map(
            (one) => new Quaternion(...one.head.rotation),
          );
          expect(a!.angleTo(b!)).toBeLessThan(MOST_TURN * FRAME_S);
        });
      }),
      { numRuns: 25 },
    );
  }, 30_000);
});
