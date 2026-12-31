import { configureStore } from "@reduxjs/toolkit";
import fc from "fast-check";
import { expect, it } from "vitest";

import { controlOf } from "./live-control.js";
import {
  canSave,
  isOver,
  liveActions as A,
  liveReducer,
  type LiveState,
  nextPiece,
  preparedOf,
  progressOf,
} from "./live-slice.js";
import type { RunResult } from "./live-trainer.js";
import { GUESS, leftMs } from "./walk-time.js";

/** What may follow a phase from which there is no way back. */
const AFTER: Partial<Record<LiveState["phase"], LiveState["phase"][]>> = {
  finishing: ["finishing", "ended", "failed"],
  returned: ["returned", "preparing", "ended", "failed"],
  ended: ["ended", "failed"],
  failed: ["failed"],
};
const result = (step: number): RunResult => ({
  ...{ step, splats: 1, heldOutDb: 20, atCameraDb: 25, photosUsed: 9 },
  speed: { steps: 1, s: 1, restedS: 0 },
});
const step = fc.integer({ min: 1, max: 8000 });
const action = fc.oneof(
  step.map((n) => A.stepped({ step: n, from: 0, until: 8000 })),
  step.map((n) => A.stepped({ step: n + 9, from: n, until: n + 300 })),
  step.map((n) => A.splatShown(n)),
  step.map((n) => A.ended(result(n))),
  fc.boolean().map((on) => A.turned(on)),
  fc.constantFrom(
    ...[A.paused(), A.continued(), A.goodEnough(), A.failed("why")],
    ...[A.saveChanged("saving"), A.saveChanged("saved"), A.splatShown(0)],
    A.saveChanged("unproven"),
    ...[A.exportOpened(), A.exportOffered({ spz: 2e6, ply: 2e7 })],
    ...[A.exportOffered({ spz: null, ply: 2e7 }), A.exportClosed()],
    ...[A.exportChosen("spz"), A.exportChosen("ply"), A.exportEnded("done")],
    ...[A.exportEnded("dismissed"), A.exportEnded("failed"), A.wentOn()],
  ),
);

/** A new recording, or a run that came back after one stop or two. */
const begin = fc.constantFrom(
  [A.opening(), A.opened({ pieces: 1 })],
  ...[1, 2].map((stopped) => [
    A.earlierRun("opening"),
    A.cameBack({
      ...{ step: 3000, until: 8000, over: null, result: null, stopped },
    }),
  ]),
);

/** What the two buttons must do in `s`: a save never stands beside a running
 *  export, and a file is offered only where it is there. */
function offersOf(s: LiveState, any: boolean): (string | undefined)[] {
  if (s.phase === "training") return ["pause", undefined];
  if (s.phase === "paused") return ["continue", "enough"];
  if (s.phase === "returned")
    return s.stopped > 1 ? ["enough", "go-on"] : ["go-on", "enough"];
  if (!any || s.phase === "finishing" || s.phase === "preparing")
    return [undefined, undefined];
  if (s.save === "saving") return ["save", undefined];
  switch (s.export.status) {
    case "preparing":
      return ["export", undefined];
    case "writing":
      return [s.export.kind, undefined];
    case "choosing":
      return s.export.sizes.spz === null ? ["ply", undefined] : ["spz", "ply"];
    default:
      return ["save", "export"];
  }
}

// Why this test matters: messages of the worker and taps cross on their way.
// Whatever order they come in, an ended run must never train again, the splat
// to save must never become an older one, and the page always has one thing to
// do or a ring that waits.
it("ends for good, keeps the newest splat, and offers at most one main action", () => {
  fc.assert(
    fc.property(fc.array(action, { maxLength: 40 }), begin, (actions, how) => {
      const store = configureStore({ reducer: liveReducer });
      for (const a of how) store.dispatch(a);
      for (const a of actions) {
        const was = store.getState();
        store.dispatch(a);
        const s = store.getState();
        expect(AFTER[was.phase] ?? [s.phase]).toContain(s.phase);
        const before = A.ended.match(a) ? 0 : (was.kept?.step ?? 0);
        expect(s.kept?.step ?? 0).toBeGreaterThanOrEqual(before);
        expect(progressOf(s)).toBeGreaterThanOrEqual(0);
        expect(progressOf(s)).toBeLessThanOrEqual(1);
        const control = controlOf(s);
        expect(control === null).toBe(s.phase === "failed" && !canSave(s));
        expect([control?.main?.does, control?.second?.does]).toEqual(
          offersOf(s, control !== null),
        );
        const busy = ["preparing", "choosing", "writing"];
        expect(s.save === "saving" && busy.includes(s.export.status)).toBe(
          false,
        );
      }
    }),
  );
});

// Why this test matters: of a walk of several pieces each word of a worker, a
// failure or a tap may come at any time. No piece may be made twice or
// forgotten, one that is finished must stay so, and what is offered to save must
// be there.
it("makes each piece once, and never forgets one that is finished", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 2, max: 4 }),
      fc.array(fc.oneof(action, fc.constant(A.leftOut("why"))), {
        maxLength: 60,
      }),
      (pieces, actions) => {
        const store = configureStore({ reducer: liveReducer });
        for (const a of [
          A.opening(),
          A.opened({ pieces }),
          A.asked({ minutes: 9, first: 3, measured: false }),
          A.chosen("all"),
        ])
          store.dispatch(a);
        for (const a of actions) {
          const was = store.getState();
          store.dispatch(a);
          const s = store.getState();
          expect(s.finished.slice(0, was.finished.length)).toEqual(
            was.finished,
          );
          const over = [...s.finished, ...s.leftOut];
          expect(new Set(over).size).toBe(over.length);
          expect(s.piece).toBeGreaterThanOrEqual(was.piece);
          expect(s.phase === "ended" && nextPiece(s) !== null).toBe(false);
          const works = !isOver(s) && !s.between;
          expect(works && over.includes(s.piece)).toBe(false);
          const early = canSave(s) && !isOver(s);
          expect(early && s.finished.length === 0).toBe(false);
          expect(s.save === "saving" && !canSave(s)).toBe(false);
          expect(progressOf(s)).toBeGreaterThanOrEqual(0);
          expect(progressOf(s)).toBeLessThanOrEqual(1);
        }
      },
    ),
  );
});

// Why this test matters: taps, late words of a worker and failures cross on
// their way while a splat is made sharper. Whatever comes, the first splat must
// be there to be saved once the run is over, and the ring must not run back.
it("always has the first splat while it is made sharper", () => {
  const first = result(4000);
  const word = fc.oneof(
    action,
    fc.constantFrom(
      ...[A.sharpened({ until: 16_000 }), A.sharpenOffered(5)],
      ...[A.sharperFailed("why"), A.switched(), A.sharpenOffered(null)],
    ),
    fc
      .integer({ min: 4001, max: 16_000 })
      .chain((n) =>
        fc.constantFrom(
          A.stepped({ step: n, from: 0, until: 16_000 }),
          A.splatShown(n),
          A.ended(result(n)),
        ),
      ),
  );
  /** Over in this visit, or in one before and back in the middle. */
  const starts = fc.constantFrom(
    [
      ...[A.opening(), A.opened({ pieces: 1 }), A.keptChanged(true)],
      ...[A.ended(first), A.sharpenOffered(5)],
    ],
    [
      A.earlierRun("opening"),
      A.cameBack({
        ...{ step: 4000, until: 8000, over: "itself", result: first },
        ...{ stopped: 1 },
        sharper: {
          ...{ step: 5000, until: 16_000, over: null, result: null },
          shows: "sharper",
        },
      }),
    ],
  );
  fc.assert(
    fc.property(fc.array(word, { maxLength: 50 }), starts, (words, how) => {
      const store = configureStore({ reducer: liveReducer });
      for (const a of how) store.dispatch(a);
      for (const a of words) {
        const was = store.getState();
        store.dispatch(a);
        const s = store.getState();
        const shows = s.sharper?.shows ?? "first";
        const other = s.sharper?.other.kept ?? null;
        // One of the two is the first one, as it was, and it is said which.
        expect(shows === "first" ? s.kept : other).toEqual({
          ...{ step: 4000, result: first },
        });
        expect([isOver(s), shows]).not.toEqual([false, "first"]);
        expect([isOver(s), canSave(s)]).not.toEqual([true, false]);
        // A trainer never begins before the splat it was given.
        const begins =
          was.phase === "preparing" &&
          s.phase === "training" &&
          s.step >= was.step;
        expect(progressOf(s)).toBeGreaterThanOrEqual(
          begins ? progressOf(was) : 0,
        );
      }
    }),
    { numRuns: 300 },
  );
});

/** One piece from its photos to its end, in the order in which it happens. */
const course = fc.record({
  linesUp: fc.boolean(),
  steps: fc.uniqueArray(step, { minLength: 1, maxLength: 6 }),
  ends: fc.constantFrom("itself", "enough", "fails"),
});

// Why this test matters: a ring or a time that runs backwards looks like lost
// work. Whatever becomes of the pieces, the ring only grows, and within a piece
// the time only falls.
it("never lets the ring fall, nor the time rise within a piece", () => {
  fc.assert(
    fc.property(fc.array(course, { minLength: 2, maxLength: 5 }), (courses) => {
      const store = configureStore({ reducer: liveReducer });
      let ring = 0;
      let left = Infinity;
      let piece = 1;
      const does = (a: Parameters<typeof store.dispatch>[0]): void => {
        store.dispatch(a);
        const s = store.getState();
        expect(progressOf(s)).toBeGreaterThanOrEqual(ring - 1e-9);
        ring = progressOf(s);
        if (s.piece !== piece) left = Infinity;
        piece = s.piece;
        if (isOver(s)) return;
        const now = leftMs(
          {
            ...{ frames: 90, prepared: preparedOf(s) },
            ...{ step: s.step, until: s.until },
          },
          8000,
          GUESS,
        );
        expect(now).toBeLessThanOrEqual(left + 1e-6);
        left = now;
      };
      does(A.opening());
      does(A.opened({ pieces: courses.length }));
      does(A.asked({ minutes: 9, first: 3, measured: false }));
      does(A.chosen("all"));
      for (const { linesUp, steps, ends } of courses) {
        const stages = linesUp ? (["lining-up"] as const) : [];
        for (const stage of [...stages, "photos", "start", "card"] as const)
          for (const done of stage === "photos" ? [0.1, 1] : [0, 0.6, 1])
            does(A.stageReached({ stage, done }));
        const walked = [...steps].sort((a, b) => a - b);
        for (const n of walked)
          does(A.stepped({ step: n, from: 0, until: 8000 }));
        const at = walked.at(-1) ?? 0;
        if (ends === "enough") {
          does(A.paused());
          does(A.goodEnough());
          for (const n of [100, 300]) {
            const until = Math.min(8000, at + 300);
            does(A.stepped({ step: Math.min(until, at + n), from: at, until }));
          }
        }
        does(ends === "fails" ? A.leftOut("why") : A.ended(result(at)));
      }
      const { phase, finished } = store.getState();
      expect(phase).toBe(finished.length > 0 ? "ended" : "failed");
    }),
  );
});
