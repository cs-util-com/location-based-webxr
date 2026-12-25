/**
 * Why these tests matter: whoever puts a figure somewhere sees it there from
 * now on, and comes back to that pin to change it. A figure beside its place,
 * or a second pin a moment beside the first, breaks both.
 */
import fc from "fast-check";
import { Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  NEW_SCENE,
  theaterDocumentActions,
  theaterDocumentReducer,
  type TheaterDocumentState,
  type TheaterScene,
} from "../theater-document";
import { createActorPath, type Edit, type PathTake } from "./actor-path";
import type { PlacedFigure } from "./figure-place";
import {
  knobOf,
  lookingAt,
  movedTo,
  pinAt,
  pinsOf,
  SIZE_MOST,
  sized,
  TILT_MOST,
  tilted,
  tiltOf as tiltBy,
  turnedBy,
  type PinValues,
} from "./pin-edit";
import { JUMP_S } from "./pins";

const HEAD_M = 1.36;
const n = (min: number, max: number) =>
  fc.integer({ min: 0, max: 1e6 }).map((i) => min + ((max - min) * i) / 1e6);

/** Up to three takes of the king, walking and turning, with pauses that
 *  leave no time to go over to the next one. */
const takes = fc
  .array(
    fc.record({
      pauseS: n(1.5, 6),
      lengthS: n(0.5, 6),
      cutS: fc.constantFrom(0, 0, 1),
      x: n(-3, 3),
      yaw: n(-3, 3),
    }),
    { minLength: 1, maxLength: 3, size: "max" },
  )
  .map((some) => {
    let endS = 0;
    return some.map(({ pauseS, lengthS, cutS, x, yaw }, i) => {
      const startS = endS + pauseS;
      endS = startS + lengthS;
      const placedAt = (t: number): PlacedFigure => {
        const q = new Quaternion().setFromEuler(
          new Euler(0.1, yaw + 0.3 * t, 0, "YXZ"),
        );
        return {
          feet: [x + Math.sin(t), 0, t],
          head: { position: [0, HEAD_M, 0], rotation: [q.x, q.y, q.z, q.w] },
        };
      };
      const mouthAt = () => "idle" as const;
      const recordedS = lengthS + cutS;
      return {
        ...{ takeId: `take-${i}`, startS, lengthS, isDraft: false },
        media: { placedAt, mouthAt, quiet: [], recordedS },
      };
    });
  });

/** What the page does: pins at a moment of the scene, on its document. */
function scenePage(made: readonly PathTake[]) {
  const scene: TheaterScene = {
    ...NEW_SCENE,
    takes: made.map(({ takeId, startS, lengthS }) => ({
      ...{ takeId, startS, lengthS, actorId: "king", againId: null },
      status: "kept" as const,
    })),
  };
  let document: TheaterDocumentState = theaterDocumentReducer(
    undefined,
    theaterDocumentActions.sceneOpened(scene),
  );
  const path = () => {
    const known = document.scene.takes.map((take, i) => ({
      ...made[i]!,
      ...(take.pins && { pins: take.pins }),
    }));
    const { base = null } = document.scene.actors.find(
      (actor) => actor.actorId === "king",
    )!;
    return createActorPath(known, HEAD_M, base);
  };
  const other = { feet: [40, 0, 7] as const, sinceS: 99 };
  return {
    scene: () => document.scene,
    at: (sceneS: number) => path().at(sceneS, () => other, true)!.placed,
    edit: (sceneS: number) => path().editAt(sceneS, () => other),
    set(at: Edit, values: PinValues): void {
      const { takeId, atS, standing } = at;
      document = theaterDocumentReducer(
        document,
        theaterDocumentActions.pinSet({
          ...{ takeId, pin: { ...values, atS } },
          around: standing.around,
        }),
      );
    },
    remove({ takeId, atS }: Edit): void {
      document = theaterDocumentReducer(
        document,
        theaterDocumentActions.pinRemoved({ takeId, atS }),
      );
    },
  };
}
const lookOf = ({ head }: PlacedFigure): Vector3 =>
  new Vector3(0, 0, -1).applyQuaternion(new Quaternion(...head.rotation));
const yawOf = (figure: PlacedFigure): number => {
  const { x, z } = lookOf(figure);
  return Math.atan2(-x, -z);
};
const tiltOf = (by: number): number => Math.min(Math.abs(by), TILT_MOST);
/** Between two angles, the short way. */
const between = (a: number, b: number): number =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
/** Metres and radians between two figures. */
const apart = (a: PlacedFigure, b: PlacedFigure): number =>
  Math.hypot(...a.feet.map((v, i) => v - b.feet[i]!)) +
  between(yawOf(a), yawOf(b));

/** The direction before a cut still counts so long behind it, seconds. */
const AT_CUT_S = 0.75;

const hand = fc.record({
  // Often at a moment that was changed before.
  sceneS: fc.oneof(n(0, 25), fc.constantFrom(7, 9), fc.constantFrom(7, 9)),
  to: fc.tuple(n(-3, 3), fc.constantFrom(0, 0, 0.45, 1), n(-3, 3)),
  does: fc.constantFrom(
    ...(["move", "turn", "size", "tilt", "look", "look away"] as const),
    ...(["remove", "remove"] as const),
  ),
  by: n(-1, 1),
});

describe("a pin that is set by hand", () => {
  it("shows the figure as it was put, and is found again at its moment", () => {
    fc.assert(
      fc.property(
        takes,
        fc.array(hand, { minLength: 1, maxLength: 12, size: "max" }),
        (made, hands) => {
          const page = scenePage(made);
          /** Pins that were removed and are still found. */
          const stillThere: unknown[] = [];
          for (const { sceneS, to, does, by } of hands) {
            const now = page.edit(sceneS);
            expect(now === null).toBe(sceneS < made[0]!.startS);
            if (now === null) continue;
            if (does === "remove") {
              const spot = pinAt(page.scene(), "king", now.sceneS);
              page.remove(now);
              const left = pinAt(page.scene(), "king", now.sceneS, 1e-6);
              if (spot !== null && left !== null) stillThere.push(left);
              continue;
            }
            const { standing } = now;
            const shown = page.at(now.sceneS);
            const isOnItsWay = pinsOf(page.scene(), "king").some(
              (spot) =>
                spot.sceneS > now.sceneS - 0.5 - 1e-6 &&
                spot.sceneS < now.sceneS + JUMP_S + 1e-6 &&
                spot.atS !== now.atS,
            );
            const { lengthS } = made.find((o) => o.takeId === now.takeId)!;
            const isAtCut = now.atS > lengthS && now.atS < lengthS + AT_CUT_S;
            page.set(now, standing.pin);
            const seen = page.at(now.sceneS);
            // Nothing moves by asking what could be changed. In a jump it
            // lands, a look that has just begun is finished, and so is what a
            // cut left to be made up.
            expect(isOnItsWay || isAtCut ? 0 : apart(shown, seen)).toBeLessThan(
              1e-6,
            );

            const values: PinValues = {
              move: () => movedTo(standing, to),
              turn: () => turnedBy(standing, by),
              size: () => sized(standing, Math.exp(by)),
              tilt: () => tilted(standing, by, 0),
              look: () => lookingAt(standing, "jester"),
              "look away": () => lookingAt(standing, null),
            }[does]();
            page.set(now, values);

            const found = pinAt(page.scene(), "king", now.sceneS)!;
            expect(found).toMatchObject({ takeId: now.takeId, atS: now.atS });
            const again = page.edit(found.sceneS)!;
            expect(again.atS).toBe(now.atS);
            expect(again.takeId).toBe(now.takeId);

            const put = page.at(found.sceneS);
            const wanted = does === "move" ? to : seen.feet;
            put.feet.forEach((v, i) => expect(v).toBeCloseTo(wanted[i]!, 6));
            const turns = between(yawOf(put), yawOf(seen));
            const { nod, size } = values;
            const [x, , z] = put.feet;
            const toOther = Math.atan2(-(40 - x), -(7 - z));
            const { [does]: isDone }: Partial<Record<string, boolean>> = {
              turn: Math.abs(turns - Math.abs(by)) < 1e-6,
              "look away": turns < 1e-6 && values.lookAt === null,
              tilt: Math.abs(Math.abs(nod) - tiltOf(by)) < 1e-9,
              size: size <= SIZE_MOST && size >= 1 / SIZE_MOST,
              // Its own quick turns stay on top of the look.
              look: between(yawOf(put), toOther) < 0.5,
            };
            expect(isDone ?? true).toBe(true);
          }
          expect(stillThere).toEqual([]);
          // Each has its own number, in the order of time.
          const all = pinsOf(page.scene(), "king");
          expect(all.map(({ n: number }) => number)).toEqual(
            all.map((_, i) => i + 1),
          );
          all.slice(1).forEach(({ sceneS }, i) => {
            expect(sceneS).toBeGreaterThan(all[i]!.sceneS);
          });
        },
      ),
      { numRuns: 200 },
    );
  }, 30_000);
});

describe("the knob of the head's tilt", () => {
  // Why this test matters: the pad is opened again on a pin. A knob that is
  // not where it was let go changes the pin at the first touch.
  it("is where it was let go, seen from either side", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.13, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
        fc.boolean(),
        (far, angle, isFacing) => {
          const knob = { x: far * Math.cos(angle), y: far * Math.sin(angle) };
          const again = knobOf(tiltBy(knob, isFacing), isFacing);
          expect(again.x).toBeCloseTo(knob.x, 9);
          expect(again.y).toBeCloseTo(knob.y, 9);
        },
      ),
    );
  });
});
