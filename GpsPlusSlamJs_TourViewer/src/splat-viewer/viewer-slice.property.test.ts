/**
 * Why these properties matter: hands, a slider, a walk by itself and a loader
 * that lets stretches come and go all act on one place at once. In whatever
 * order, a person must stand where somebody walked and where something can
 * be shown, and must get over a gap by a leap only.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { splatViewActions as V } from "../splat-view/splat-view-slice.js";
import {
  FILE,
  viewerStore,
  walkStretch,
} from "../test-support/splat-viewer-fixtures.js";
import {
  goesByItself,
  heldAt,
  hereOf,
  isAtEnd,
  phaseOf,
  runsOf,
  viewerActions as A,
  type ViewerState,
} from "./viewer-slice.js";

const metres = fc.double({ min: -60, max: 60, noNaN: true });
const place = fc.double({ min: -10, max: 160, noNaN: true });
const number = fc.integer({ min: 1, max: 5 });
const viewAt = (x: number) => ({
  ...{ position: [x, 1.5, -x] as const, yaw: x, pitch: 0 },
});
const stepArb = fc.oneof(
  metres.map((m) => A.walkedBy(Math.abs(m))),
  metres.map((m) => A.steppedOn(Math.abs(m))),
  place.map((m) => A.slidTo(m)),
  metres.map((x) => A.freed({ view: viewAt(x), pivotM: 2 })),
  metres.map((x) => A.movedFreely({ view: viewAt(x) })),
  place.map((m) => A.strayedTo(m)),
  fc
    .constantFrom(...(["glide", "turn"] as const))
    .map((way) => A.wayChosen({ way, pivotM: 2 })),
  fc.constantFrom(
    ...[A.playPressed(), A.seen(), A.wentBack()],
    ...[A.leapCovered(), A.leapEnded(), A.resumed()],
    A.stopped({ file: FILE, kind: "lost" }),
  ),
  number.map((n) => V.stretchLoading({ file: FILE, number: n })),
  number.map((n) => V.stretchLoaded({ file: FILE, number: n })),
  number.map((n) => V.stretchLetGo({ file: FILE, number: n })),
  number.map((n) =>
    V.stretchRefused({ file: FILE, number: n, sentence: "No." }),
  ),
);

const setupArb = fc.record({
  stretches: fc
    .uniqueArray(number, { minLength: 1 })
    .map((numbers) =>
      numbers.map((n) => walkStretch(n, n === 4 ? { splat: null } : {})),
    )
    .filter((all) => all.some((s) => s.splat !== null)),
  pieces: fc.constantFrom(
    null,
    [{ fromM: 0, toM: 150 }],
    [
      { fromM: 0, toM: 12 },
      { fromM: 20, toM: 61 },
      { fromM: 64, toM: 64 },
      { fromM: 70, toM: 150 },
    ],
    [
      { fromM: 0, toM: 12 },
      { fromM: 12, toM: 60 },
      { fromM: 60, toM: 60 },
      { fromM: 60, toM: 150 },
    ],
  ),
  keep: fc.integer({ min: 1, max: 5 }),
});

const runOf = (s: ViewerState) =>
  runsOf(s).find((r) => r.fromM <= s.atM && s.atM <= r.toM);

/** What no step may do, in words; none for a right one. */
function wrongAfter(
  before: ViewerState,
  step: { readonly type: string },
  now: ViewerState,
): string[] {
  const run = runOf(before);
  const usable = runsOf(now).length > 0;
  const mayLeave =
    A.leapCovered.match(step) ||
    V.stretchRefused.match(step) ||
    // Behind the first cover nobody sees the way there.
    (A.slidTo.match(step) && !before.seen) ||
    // Off the walk one goes past a gap, not over it.
    (A.strayedTo.match(step) && before.free !== null) ||
    now.atM === before.atM;
  const stayed =
    run !== undefined && now.atM >= run.fromM && now.atM <= run.toM;
  const rules: [string, boolean][] = [
    ["stands off the walk", !usable || runOf(now) !== undefined],
    ["stands in no stretch", !usable || hereOf(now) !== undefined],
    ["crossed a gap without a leap", mayLeave || stayed],
    // Both at once would fight over the place.
    ["walks during a leap", !(now.walking && now.leap !== null)],
    ["walks without a line", !(now.walking && now.pieces === null)],
    [
      "moves on the walk while off it",
      now.free === null || (!now.walking && now.leap === null),
    ],
  ];
  return rules.flatMap(([what, right]) => (right ? [] : [what]));
}

describe("the viewer's state, for any order of steps", () => {
  it("keeps the person on the walk, and crosses gaps by leaps only", () => {
    fc.assert(
      fc.property(
        setupArb,
        fc.array(stepArb, { maxLength: 60, size: "max" }),
        (setup, steps) => {
          const store = viewerStore(setup);
          for (const step of steps) {
            const before = store.getState();
            store.dispatch(step);
            expect(wrongAfter(before, step, store.getState())).toEqual([]);
          }
        },
      ),
    );
  });

  // Why: a place where the walk stands still, though it goes on there and
  // nothing more is on its way, holds the person for ever.
  it("walks on from any place, wherever the walk goes on", () => {
    fc.assert(
      fc.property(
        setupArb,
        fc.array(stepArb, { maxLength: 40, size: "max" }),
        (setup, steps) => {
          const store = viewerStore(setup);
          for (const step of steps) store.dispatch(step);
          store.dispatch(A.wentBack());
          store.dispatch(A.leapCovered());
          store.dispatch(A.leapEnded());
          const s = store.getState();
          const more = runsOf(s).some((r) => r.toM > s.atM + 0.02);
          // A stretch that is on its way is waited for.
          const loads = heldAt(s).some(
            (n) =>
              s.view.stretches.find((x) => x.number === n)?.status !== "loaded",
          );
          fc.pre(phaseOf(s) === "view" && s.pieces !== null && more && !loads);
          if (!goesByItself(s)) store.dispatch(A.playPressed());
          store.dispatch(A.walkedBy(1));
          store.dispatch(A.leapCovered());
          const { atM } = store.getState();
          // At its end the walk begins again.
          expect(atM > s.atM || isAtEnd(s)).toBe(true);
        },
      ),
    );
  });

  // Why: the page opens once the stretch the person stands in is drawn. One
  // that is not among those held, or waits behind another, never comes or
  // comes late. A walk that was paused has stretches of no length, several
  // at one metre.
  it("loads the stretch at the person's place first, whatever the lengths", () => {
    const length = fc.oneof(
      fc.constant(0),
      fc.integer({ min: 0, max: 3000 }).map((cm) => cm / 100),
    );
    fc.assert(
      fc.property(
        fc.array(length, { minLength: 1, maxLength: 8, size: "max" }),
        fc.integer({ min: 1, max: 5 }),
        fc.boolean(),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (lengths, keep, hasLine, share) => {
          let end = 0;
          const stretches = lengths.map((l, i) => {
            const fromM = end;
            end = (Math.round(fromM * 100) + Math.round(l * 100)) / 100;
            return walkStretch(i + 1, { fromM, toM: end });
          });
          const store = viewerStore({
            ...{ stretches, keep },
            loaded: [],
            ...(hasLine ? {} : { pieces: null }),
          });
          const isFirst = (): void => {
            const s = store.getState();
            expect(hereOf(s)).toBeDefined();
            expect(heldAt(s)[0]).toBe(hereOf(s)?.number);
          };
          isFirst();
          store.dispatch(A.slidTo(share * end));
          store.dispatch(A.leapCovered());
          isFirst();
        },
      ),
    );
  });
});
