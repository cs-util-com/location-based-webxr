import { it, expect } from "vitest";
import { measurePart } from "./ar-numbers.js";

const pose = (x: number, emulatedPosition = false) => ({
  x,
  y: 0,
  z: 0,
  emulatedPosition,
});

// Why this test matters: a single long stall can hide behind a good median.
it("counts picture gaps with nearest ranks and a strict 50 ms limit", () => {
  const times = [
    5000,
    ...Array.from({ length: 18 }, (_, i) => 5010 + 10 * i),
    5230,
    5330,
  ];
  const frames = times.map((ms) => ({ ms, pose: pose(0) }));
  expect(measurePart(frames, 6000)).toMatchObject({
    pictures: 21,
    fps: 21,
    medianMs: 10,
    p95Ms: 50,
    longestMs: 100,
    over50: 1,
  });
});

// Why this test matters: a missing pose followed by emulation is one loss.
it("counts loss runs and jumps only between consecutive tracked pictures", () => {
  const frames = [
    pose(0),
    pose(0.3),
    pose(0.61),
    null,
    pose(3, true),
    pose(5),
    null,
  ].map((p, i) => ({ ms: 5000 + i, pose: p }));
  expect(measurePart(frames, 7000)).toMatchObject({
    untracked: 3,
    losses: 2,
    jumps: 1,
  });
});

// Why this test matters: changes in load must not count towards either rate.
it("drops warmup frames, steps and resets and uses the partial duration", () => {
  expect(
    measurePart(
      [
        { ms: 4999, pose: null, steps: 90, reset: true },
        { ms: 5000, pose: pose(2) },
        { ms: 5200, steps: 8 },
        { ms: 5300, reset: true },
      ],
      7000,
    ),
  ).toMatchObject({
    pictures: 1,
    fps: 0.5,
    steps: 8,
    stepsPerS: 4,
    resets: 1,
    losses: 0,
    medianMs: null,
  });
  expect(measurePart([], 3000)).toMatchObject({ fps: 0, stepsPerS: 0 });
});
