/**
 * Why these tests matter: the visitor sees one verdict for the whole walk and
 * decides by it whether to keep an hour's work. A mean that counts a short
 * piece like a long one, or that hides a blurred place, would mislead them
 * with nothing on the page to tell.
 */
import { describe, expect, it } from "vitest";

import type { Verdict } from "./trainer-adapter.js";
import {
  bestPiece,
  walkResult,
  weakerSpans,
  type WalkPiece,
} from "./walk-verdict.js";

const piece = (
  n: number,
  heldOutDb: number | null,
  holdouts = 10,
  over: Partial<WalkPiece> = {},
): WalkPiece => {
  const verdict: Verdict =
    heldOutDb === null || (heldOutDb >= 16 && heldOutDb < 20)
      ? "weak"
      : heldOutDb >= 20
        ? "good"
        : "poor";
  return {
    status: "done",
    outcome: "finished",
    fromM: n * 90,
    toM: (n + 1) * 90,
    holdouts,
    metrics: { atCameraDb: 25, heldOutDb, photosUsed: 100 },
    judgement: {
      verdict,
      reasons:
        verdict === "good"
          ? []
          : [verdict === "weak" ? "a little blurry" : "blurry"],
      say: `Piece ${String(n)}.`,
    },
    trainingS: 60,
    timing: null,
    stepGain: 2.5,
    sharper: null,
    ...over,
  };
};
const verdict = (pieces: readonly WalkPiece[]) =>
  walkResult(pieces)?.judgement?.verdict;

describe("the walk's verdict", () => {
  it("counts every held-out photo the same, whichever piece it lies in", () => {
    // 21 dB over 30 photos and 15 dB over 10 are 19.5 dB, not 18.
    const r = walkResult([piece(0, 21, 30), piece(1, 15, 10)]);
    expect(r?.metrics?.heldOutDb).toBeCloseTo(19.5);
    expect(r?.judgement?.verdict).toBe("weak");
    expect(verdict([piece(0, 21, 10), piece(1, 15, 90)])).toBe("poor");
  });

  it("goes by the same two bars as one piece", () => {
    const both = (db: number) => verdict([piece(0, db), piece(1, db)]);
    expect([20, 19.99, 16, 15.99].map(both)).toEqual([
      "good",
      "weak",
      "weak",
      "poor",
    ]);
  });

  it("is a single piece's own, word for word", () => {
    const one = piece(0, 18);
    expect(walkResult([one])).toEqual({
      metrics: one.metrics,
      judgement: one.judgement,
      trainingS: 60,
    });
  });

  it("leaves out a piece that has no splat, and is none without any", () => {
    const failed = piece(1, 5, 500, { outcome: "failed" });
    const running = piece(2, 5, 500, { status: "training" });
    expect(
      walkResult([piece(0, 22), failed, running])?.metrics?.heldOutDb,
    ).toBe(22);
    expect(walkResult([failed, running])).toBeNull();
  });

  it("gives the reasons of what is not good, each once, and none for a good walk", () => {
    const reasons = (pieces: readonly WalkPiece[]) =>
      walkResult(pieces)?.judgement?.reasons;
    expect(reasons([piece(0, 18), piece(1, 17), piece(2, 12)])).toEqual([
      "a little blurry",
      "blurry",
    ]);
    expect(reasons([piece(0, 25), piece(1, 18)])).toEqual([]);
  });

  // Why: a walk nobody could check must not pass for good, nor for lost.
  it("is weak where no photo was held out", () => {
    expect(verdict([piece(0, null), piece(1, null)])).toBe("weak");
    expect(verdict([piece(0, null), piece(1, 22)])).toBe("good");
  });

  // Why: a short piece between two jumps may have no photo to check it on;
  // calling it soft would be a guess.
  it("never calls a piece softer that no photo checked", () => {
    expect(weakerSpans([piece(0, 25), piece(1, null)])).toEqual([]);
  });

  it("reads the version that is kept", () => {
    const p = piece(0, 18);
    const sharper = {
      status: "ready",
      metrics: { atCameraDb: 30, heldOutDb: 24, photosUsed: 100 },
      judgement: { verdict: "good", reasons: [], say: "" },
      trainingS: 100,
      choice: "sharper",
    } as unknown as NonNullable<WalkPiece["sharper"]>;
    expect(verdict([{ ...p, sharper }, piece(1, 21)])).toBe("good");
    expect(
      verdict([{ ...p, sharper: { ...sharper, choice: null } }, piece(1, 21)]),
    ).toBe("weak");
  });
});

// Why: a piece cut off by its time limit is weak at any sharpness. A mean alone
// called such a walk good, and softer over its whole length.
it("calls no walk better than its best piece", () => {
  const late = (n: number) =>
    piece(n, 21, 10, {
      outcome: "deadline",
      judgement: { verdict: "weak", reasons: ["ran out of time"], say: "" },
    });
  const pieces = [late(0), late(1)];
  expect(walkResult(pieces)?.judgement).toMatchObject({
    verdict: "weak",
    reasons: ["ran out of time"],
  });
  expect(weakerSpans(pieces)).toEqual([]);
  expect(verdict([late(0), piece(1, 21)])).toBe("good");
});

describe("where the walk is weaker", () => {
  it("names the parts a class below, those that touch as one", () => {
    const pieces = [
      piece(0, 25, 50),
      piece(1, 18),
      piece(2, 12),
      piece(3, 25, 50),
      piece(4, 18),
    ];
    expect(verdict(pieces)).toBe("good");
    expect(weakerSpans(pieces)).toEqual([
      { fromM: 90, toM: 270 },
      { fromM: 360, toM: 450 },
    ]);
  });

  it("names nothing where every piece is as good as the walk, or better", () => {
    expect(weakerSpans([piece(0, 18), piece(1, 21, 1)])).toEqual([]);
    expect(weakerSpans([piece(0, 12)])).toEqual([]);
    // A piece that has no splat is missing, not weaker.
    expect(
      weakerSpans([piece(0, 25), piece(1, 5, 1, { outcome: "failed" })]),
    ).toEqual([]);
  });
});

it("shows the piece that came out best", () => {
  const pieces = [
    piece(0, 21),
    piece(1, 30, 1, { outcome: "failed" }),
    piece(2, 24),
    piece(3, 24),
    piece(4, null),
  ];
  expect(bestPiece(pieces)).toBe(pieces[2]);
  expect(bestPiece([piece(0, null)])).toBeDefined();
  expect(bestPiece([])).toBeUndefined();
});
