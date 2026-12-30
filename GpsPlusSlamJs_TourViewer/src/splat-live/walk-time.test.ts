import { describe, expect, it } from "vitest";

import { RUN_STEPS } from "./run-plan.js";
import {
  GUESS,
  leftMs,
  measured,
  minutesOf,
  paceStore,
  pieceMs,
} from "./walk-time.js";

/** A page's storage that holds `text`, or refuses. */
const storage = (text: string | null) => {
  const held = { text };
  return {
    held,
    getItem: () => held.text,
    setItem: (_: string, value: string) => void (held.text = value),
  } as unknown as Storage & { held: { text: string | null } };
};

describe("the times of a device", () => {
  // Why this test matters: the start page says 12 minutes for a new phone. The
  // guess for a long walk must not say something else.
  it("begin with the guess that the start page names", () => {
    expect(minutesOf(pieceMs({ frames: 300 }, RUN_STEPS, GUESS))).toBe(12);
  });

  // Why this test matters: a piece ended after a moment, or one whose photos
  // had their places already, says nothing about how long the next one takes.
  it("take over only what was measured", () => {
    const took = { frames: 100, preparingMs: 50_000, steps: 1000 };
    expect(measured(GUESS, { ...took, trainingMs: 40_000 })).toEqual({
      ...{ photoMs: 500, stepMs: 40 },
    });
    expect(
      measured(GUESS, { ...took, preparingMs: null, trainingMs: 40_000 }),
    ).toEqual({ ...GUESS, stepMs: 40 });
    expect(
      measured(GUESS, {
        ...{ frames: 100, preparingMs: null, steps: 20, trainingMs: 9000 },
      }),
    ).toBe(GUESS);
  });

  // Why this test matters: what lies in the storage is untrusted, and a page
  // that broke at it would not open at all.
  it("come back from the storage, or not at all", () => {
    const place = storage(null);
    const store = paceStore(place);
    expect(store.read()).toBeNull();
    store.write({ photoMs: 900, stepMs: 30 });
    expect(store.read()).toEqual({ photoMs: 900, stepMs: 30 });
    for (const text of [
      "{",
      "3",
      "null",
      '{"photoMs":1}',
      '{"photoMs":-1,"stepMs":2}',
    ])
      expect(paceStore(storage(text)).read()).toBeNull();
    const none = paceStore(null);
    none.write(GUESS);
    expect(none.read()).toBeNull();
    const refuses = {
      getItem: () => {
        throw new Error("forbidden");
      },
      setItem: () => {
        throw new Error("full");
      },
    } as unknown as Storage;
    paceStore(refuses).write(GUESS);
    expect(paceStore(refuses).read()).toBeNull();
  });
});

// Why this test matters: a finish is short whatever the plan had left; counted
// to the plan's end it would promise minutes that nobody waits.
it("counts the finish to its own end", () => {
  const at = { frames: 100, prepared: 0, step: 3000, until: 3300 };
  expect(leftMs(at, RUN_STEPS, GUESS)).toBe(300 * GUESS.stepMs);
  expect(leftMs({ ...at, until: 0 }, RUN_STEPS, GUESS)).toBe(
    12_000 * GUESS.stepMs,
  );
});
