/**
 * Why these tests matter: this text is all that comes back from a phone. A
 * rate counted over the time in which nothing moved would call a fast phone
 * slow, and a file's name in it would tell where somebody walked.
 */
import { describe, expect, it } from "vitest";

import { createRunLog } from "../splat-trainer/run-log.js";
import { walkStretch } from "../test-support/splat-viewer-fixtures.js";
import { createViewerLog, frameRow, VIEWER_LOG_KEY } from "./viewer-log.js";

describe("the frame rate, half minute by half minute", () => {
  /** Frames every `ms` from `from` to `to`, the last one not going on. */
  const draw = (
    row: ReturnType<typeof frameRow>,
    from: number,
    to: number,
    ms: number,
  ): void => {
    for (let at = from; at <= to; at += ms) row.frame(at, at + ms <= to);
  };

  it("counts only while the picture moves", () => {
    const row = frameRow();
    // Two seconds at 50 a second, a rest of 20 s, two seconds at 25.
    draw(row, 0, 2000, 20);
    draw(row, 22_000, 24_000, 40);
    row.frame(30_000, false);
    expect(row.text()).toBe("38 (longest 40 ms)");
  });

  it("has no figure for half a minute in which nothing moved", () => {
    const row = frameRow();
    row.frame(0, false);
    row.frame(31_000, false);
    draw(row, 31_000, 62_000, 100);
    expect(row.text()).toBe("-, 10 (longest 100 ms)");
  });

  it("does not take a hidden page for a slow frame", () => {
    const row = frameRow();
    draw(row, 0, 10_000, 20);
    row.frame(10_020, true);
    row.pause();
    row.frame(29_000, false);
    row.frame(30_000, false);
    expect(row.text()).toBe("50 (longest 20 ms)");
  });
});

function setup() {
  const items = new Map<string, string>();
  const log = createRunLog({
    key: VIEWER_LOG_KEY,
    storage: {
      getItem: (k) => items.get(k) ?? null,
      setItem: (k, v) => void items.set(k, v),
    },
    now: () => 0,
  });
  return { log, items, viewer: createViewerLog(log) };
}

it("tells a visit from the file to what went wrong", () => {
  const { log, viewer, items } = setup();
  viewer.opening(58_000_000);
  viewer.opened(
    {
      format: "splat-package",
      version: 1,
      trainer: "gpu",
      placeholder: false,
      walk: { photos: 80, lengthM: 61.4, photoWidth: 4, photoHeight: 3 },
      line: [[{ atM: 0, position: [0, 0, 0], look: [0, 0, -1] }]],
      stretches: [walkStretch(1), walkStretch(2, { splat: null })],
    },
    false,
    2,
  );
  viewer.stretch({ kind: "started", number: 1 });
  viewer.stretch({
    kind: "loaded",
    number: 1,
    splats: 400_000,
    bytes: 22_400_000,
    readMs: 1200,
    drawMs: 3400,
  });
  viewer.stretch({ kind: "let-go", number: 1 });
  viewer.stretch({ kind: "refused", number: 2, why: "no-memory" });
  viewer.trouble("lost");
  expect(log.text().replaceAll("0:00 ", "").split("\n")).toEqual([
    expect.stringMatching(/^opening a file of 5[58](\.\d)? MB$/),
    "version 1, 1 of 2 stretches in it, 61 m, line of 1 points in 1 pieces; holds 2 at once",
    expect.stringMatching(
      /^stretch 1: 2[12](\.\d)? MB, 400000 splats, read in 1\.2 s, ready after 3\.4 s more$/,
    ),
    "stretch 1 let go",
    "stretch 2 cannot be shown: no-memory",
    "stopped: the graphics context was lost",
  ]);
  // Its own place: the trainer page's log of a long run stays.
  expect([...items.keys()]).toEqual([VIEWER_LOG_KEY]);
});

// Why: a long walk goes over many stretches, and each writes lines. How fast it
// was drawn is what a log from a phone is wanted for most.
it("keeps the rate when the log is cut", () => {
  const { log, viewer } = setup();
  viewer.opening(5);
  viewer.frame(0, true);
  viewer.frame(30_000, true);
  for (let number = 0; number < 250; number++) {
    viewer.stretch({ kind: "let-go", number });
  }
  viewer.frame(60_000, true);
  expect(log.text()).toContain("frames a second each half minute: 0 (");
  expect(log.text().match(/longest/g)).toHaveLength(2);
});

it("keeps the rate on one line, a new one for each file", () => {
  const { log, viewer } = setup();
  viewer.opening(null);
  for (let at = 0; at <= 65_000; at += 100) viewer.frame(at, true);
  expect(log.text().match(/frames a second/g)).toHaveLength(1);
  expect(log.text()).toContain("10 (longest 100 ms), 10 (longest 100 ms)");
  viewer.opening(5);
  expect(log.text()).not.toContain("frames a second");
});
