/**
 * Why these tests matter: the person taps anywhere on the strip and also
 * watches the scene through. Both must show the same, and no joint between
 * acting, standing about and the next take may be seen as a jump.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createActorPath, type PathTake } from "./actor-path";
import type { PlacedFigure } from "./figure-place";
import { JUMP_S } from "./pins";
import type { QuietStretch } from "./quiet-stretches";

const HEAD_M = 1.36;
const FRAME_S = 1 / 30;
/** How fast the actor walks in these takes, metres a second. */
const WALK = 1.2;

const quiet: fc.Arbitrary<QuietStretch> = fc
  .record({ lengthS: fc.double({ min: 3, max: 8, noNaN: true }) })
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
      pauseS: fc.double({ min: 1, max: 6, noNaN: true }),
      lengthS: fc.double({ min: 0.5, max: 6, noNaN: true }),
      x: fc.double({ min: -3, max: 3, noNaN: true }),
      yaw: fc.double({ min: -3, max: 3, noNaN: true }),
      stretches: fc.array(quiet, { maxLength: 2 }),
    }),
    { minLength: 1, maxLength: 4 },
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
      const media = { placedAt, mouthAt, quiet: stretches };
      const takeId = `take-${startS}`;
      return { takeId, startS, lengthS, media, isDraft: false };
    });
  });

describe("an actor's way through the scene", () => {
  it("is the same whether one plays it through or taps at a moment", () => {
    fc.assert(
      fc.property(
        takes,
        fc.array(fc.double({ min: 0, max: 60, noNaN: true })),
        (some, taps) => {
          const played = createActorPath(some, HEAD_M);
          const tapped = createActorPath([...some].reverse(), HEAD_M);
          for (const t of taps) tapped.at(t);
          for (let t = 0; t < 60; t += 0.7) {
            expect(tapped.at(t)).toEqual(played.at(t));
          }
        },
      ),
      { numRuns: 30 },
    );
  });

  it("holds no jump", () => {
    fc.assert(
      fc.property(takes, (some) => {
        const path = createActorPath(some, HEAD_M);
        const farthest = Math.hypot(6, 6 * WALK);
        // As quick as a jump, and the walk that it leaves.
        const mostM = (farthest / JUMP_S + 2 * WALK) * FRAME_S;
        const frames = Array.from(
          { length: 45 / FRAME_S },
          (_, i) => path.at(i * FRAME_S)?.placed,
        );
        // Once it is there it stays.
        const there = frames.slice(frames.findIndex((one) => one));
        expect(there).not.toContain(undefined);
        const steps = there.slice(1).map((now, i) => {
          const last = there[i]!;
          return {
            goes: Math.hypot(
              now!.feet[0] - last.feet[0],
              now!.feet[2] - last.feet[2],
            ),
            rises: Math.abs(now!.head.position[1] - last.head.position[1]),
          };
        });
        expect(Math.max(...steps.map((one) => one.goes))).toBeLessThan(mostM);
        expect(Math.max(...steps.map((one) => one.rises))).toBeLessThan(0.003);
      }),
      { numRuns: 30 },
    );
  });
});
