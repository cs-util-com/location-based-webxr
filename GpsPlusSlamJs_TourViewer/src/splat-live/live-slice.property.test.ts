import { configureStore } from "@reduxjs/toolkit";
import fc from "fast-check";
import { expect, it } from "vitest";

import { liveActions as A, liveReducer } from "./live-slice.js";

const score = fc.double({ min: 5, max: 45, noNaN: true });

// Why this test matters: the kept round is what is shown and saved, and nobody
// is asked to compare. Whatever the rounds score, more training may never
// leave a worse splat than there was.
it("never lets the kept round's score fall, and ends with the best", () => {
  fc.assert(
    fc.property(
      fc.array(fc.option(score), { minLength: 1, maxLength: 12 }),
      (scores) => {
        const store = configureStore({ reducer: liveReducer });
        store.dispatch(A.opening());
        store.dispatch(A.opened({ pieces: 1 }));
        store.dispatch(A.stepped({ step: 1, from: 0, until: 3000 }));
        let before = -Infinity;
        scores.forEach((heldOutDb, i) => {
          store.dispatch(
            A.roundEnded({
              ...{ round: i + 1, step: i, splats: 1, heldOutDb },
              ...{ atCameraDb: 25, photosUsed: 9 },
              speed: { rest: { steps: 1, s: 1 }, moving: { steps: 0, s: 0 } },
            }),
          );
          const now = store.getState().kept?.heldOutDb ?? -Infinity;
          expect(now).toBeGreaterThanOrEqual(before);
          before = now;
          store.dispatch(A.continued());
        });
        const real = scores.filter((s) => s !== null);
        expect(before).toBe(Math.max(-Infinity, ...real));
      },
    ),
  );
});
