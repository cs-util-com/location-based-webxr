import { configureStore } from "@reduxjs/toolkit";
import fc from "fast-check";
import { expect, it } from "vitest";

import { controlOf } from "./live-control.js";
import {
  canSave,
  liveActions as A,
  liveReducer,
  type LiveState,
  progressOf,
} from "./live-slice.js";
import type { RunResult } from "./live-trainer.js";

/** What may follow a phase from which there is no way back. */
const AFTER: Partial<Record<LiveState["phase"], LiveState["phase"][]>> = {
  finishing: ["finishing", "ended", "failed"],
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
  ),
);

// Why this test matters: messages of the worker and taps cross on their way.
// Whatever order they come in, an ended run must never train again, the splat
// to save must never become an older one, and the page always has one thing to
// do or a ring that waits.
it("ends for good, keeps the newest splat, and offers at most one main action", () => {
  fc.assert(
    fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
      const store = configureStore({ reducer: liveReducer });
      store.dispatch(A.opening());
      store.dispatch(A.opened({ pieces: 1 }));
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
        expect(control?.second?.does).toBe(
          s.phase === "paused" ? "enough" : undefined,
        );
      }
    }),
  );
});
