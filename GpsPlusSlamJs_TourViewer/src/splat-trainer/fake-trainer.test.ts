/**
 * Why these tests matter: the practice trainer stands in for the real one
 * until it lands, so it must keep the adapter's promises exactly: an abort
 * resolves `cancelled` and stops all timers (a leaked timer would keep
 * "training" a stopped stretch), progress only grows, a retry takes the
 * longer time it was given, and a query value that is not a number never
 * turns into NaN timings.
 */
import { describe, expect, it } from "vitest";

import { manualTimer } from "../test-support/manual-timer.js";
import {
  createPracticeTrainer,
  DEFAULT_PRACTICE_SCRIPT,
  parsePace,
  POOR_PRACTICE_SCRIPT,
  PRACTICE_STRETCH_MS,
  sharpnessAt,
} from "./fake-trainer.js";
import type { TrainProgress, TrainRequest } from "./trainer-adapter.js";
import { TRAINER_DEFAULTS } from "./trainer-defaults.js";

const request = (index: number, attempt = 1, timeScale = 1): TrainRequest => ({
  window: {
    id: `w${index}`,
    index,
    fromM: 0,
    toM: 30,
    frames: 5,
    window: {
      segment: 0,
      core: [0, 1, 2, 3, 4],
      train: [0, 1, 2, 3],
      holdouts: [4],
      tooFewHoldouts: true,
      tooFewFrames: true,
    },
  },
  attempt,
  version: "first",
  stepGain: 1,
  timeScale,
  inputs: {} as TrainRequest["inputs"],
  recording: new Blob(),
});

function harness(pace = 1) {
  const timer = manualTimer();
  const pictures: number[] = [];
  const trainer = createPracticeTrainer({
    timer,
    pace,
    picture: (_i, sharpness) => {
      pictures.push(sharpness);
      return {} as CanvasImageSource;
    },
  });
  const progress: TrainProgress[] = [];
  const events = {
    onProgress: (p: TrainProgress) => progress.push(p),
    onPreview: () => {},
  };
  return { timer, trainer, pictures, progress, events };
}

describe("createPracticeTrainer", () => {
  it("trains a stretch for its scripted time and ends with the script's numbers", async () => {
    const h = harness();
    const done = h.trainer.trainWindow(
      request(0),
      h.events,
      new AbortController().signal,
    );
    h.timer.advance(PRACTICE_STRETCH_MS);
    const result = await done;
    expect(result.outcome).toBe("finished");
    expect(result.metrics?.photosUsed).toBe(5);
    expect(result.trainingS).toBeCloseTo(PRACTICE_STRETCH_MS / 1000);
    const fractions = h.progress.map((p) => p.fraction);
    expect(fractions.at(-1)).toBe(1);
    expect([...fractions].sort((a, b) => a - b)).toEqual(fractions);
    expect(h.pictures.length).toBeGreaterThan(2);
    expect(h.timer.pending()).toBe(0);
  });

  it("reports no time estimate before it has measured", () => {
    const h = harness();
    void h.trainer.trainWindow(
      request(0),
      h.events,
      new AbortController().signal,
    );
    h.timer.advance(1000);
    expect(h.progress.every((p) => p.secondsLeft === null)).toBe(true);
    h.timer.advance(4000);
    expect(h.progress.at(-1)?.secondsLeft).toBeCloseTo(15);
  });

  it("resolves cancelled on abort and leaves no timer behind", async () => {
    const h = harness();
    const ctrl = new AbortController();
    const done = h.trainer.trainWindow(request(0), h.events, ctrl.signal);
    h.timer.advance(5000);
    ctrl.abort();
    expect((await done).outcome).toBe("cancelled");
    expect(h.timer.pending()).toBe(0);
    const before = h.progress.length;
    h.timer.advance(PRACTICE_STRETCH_MS);
    expect(h.progress.length).toBe(before);
  });

  it("resolves cancelled at once for an already aborted signal", async () => {
    const h = harness();
    const ctrl = new AbortController();
    ctrl.abort();
    const result = await h.trainer.trainWindow(
      request(0),
      h.events,
      ctrl.signal,
    );
    expect(result.outcome).toBe("cancelled");
    expect(h.timer.pending()).toBe(0);
  });

  it("gives a retry its longer time", async () => {
    const h = harness();
    const done = h.trainer.trainWindow(
      request(4, 2, 2),
      h.events,
      new AbortController().signal,
    );
    h.timer.advance(PRACTICE_STRETCH_MS);
    expect(h.timer.pending()).toBe(1);
    h.timer.advance(PRACTICE_STRETCH_MS);
    expect((await done).outcome).toBe("finished");
  });

  it("runs faster at a higher pace", async () => {
    const h = harness(10);
    const done = h.trainer.trainWindow(
      request(0),
      h.events,
      new AbortController().signal,
    );
    h.timer.advance(PRACTICE_STRETCH_MS / 10);
    expect((await done).outcome).toBe("finished");
  });

  it("judges by the script, and a lost graphics card as not good enough", () => {
    const h = harness();
    const r = request(4);
    const result = {
      outcome: "finished" as const,
      metrics: null,
      trainingS: 1,
      ply: null,
    };
    expect(h.trainer.judge(r, result).verdict).toBe("poor");
    expect(h.trainer.judge(request(4, 2), result).verdict).toBe("weak");
    expect(
      h.trainer.judge(request(0), { ...result, outcome: "gpu-lost" }).verdict,
    ).toBe("poor");
  });

  it("loses the graphics card on the first try of the stretch it is told to", async () => {
    // Why: the page's lost-device path (a stretch judged not good enough,
    // the run going on, a retry that works) needs a trainer that loses
    // the device on purpose.
    const timer = manualTimer();
    const trainer = createPracticeTrainer({ timer, lostStretch: 2 });
    const events = { onProgress: () => {}, onPreview: () => {} };
    const signal = new AbortController().signal;
    const lost = trainer.trainWindow(request(1), events, signal);
    timer.advance(PRACTICE_STRETCH_MS);
    expect((await lost).outcome).toBe("gpu-lost");
    expect(timer.pending()).toBe(0);
    const retry = trainer.trainWindow(request(1, 2, 2), events, signal);
    timer.advance(2 * PRACTICE_STRETCH_MS);
    expect((await retry).outcome).toBe("finished");
    const other = trainer.trainWindow(request(0), events, signal);
    timer.advance(PRACTICE_STRETCH_MS);
    expect((await other).outcome).toBe("finished");
  });

  // Why: the page's whole flow is tried on the practice trainer, minutes
  // and comparison included, so its sharper version takes the longer time
  // the page foretells and comes out at least as good.
  it("takes a sharper version's longer time and makes it better, card lost or not", async () => {
    const h = harness();
    const ended = async (over: Partial<TrainRequest>, ms: number) => {
      const run = h.trainer.trainWindow(
        { ...request(1), ...over },
        h.events,
        new AbortController().signal,
      );
      h.timer.advance(ms);
      return run;
    };
    const first = await ended({}, PRACTICE_STRETCH_MS);
    const sharper = await ended(
      { version: "sharper", stepGain: 2.5 },
      2.5 * PRACTICE_STRETCH_MS,
    );
    expect(first.timing?.stepsS).toBeCloseTo(20);
    expect(sharper.trainingS).toBeCloseTo(50);
    expect(sharper.metrics?.heldOutDb ?? 0).toBeGreaterThan(
      first.metrics?.heldOutDb ?? 99,
    );
    expect(h.timer.pending()).toBe(0);
  });

  it("probes as told", async () => {
    const timer = manualTimer();
    expect(
      (await createPracticeTrainer({ timer, gpu: "integrated" }).probe()).kind,
    ).toBe("integrated");
    expect((await createPracticeTrainer({ timer }).probe()).kind).toBe("ready");
  });
});

describe("the default script", () => {
  it("makes stretch 3 weak, 5 poor and 8 run out of time, each better again", () => {
    const script = (index: number, attempt: number) =>
      DEFAULT_PRACTICE_SCRIPT(index, attempt, "first");
    expect(script(2, 1).verdict).toBe("weak");
    expect(script(4, 1).verdict).toBe("poor");
    expect(script(7, 1).outcome).toBe("deadline");
    expect(script(2, 2).verdict).toBe("good");
    expect(script(4, 2).verdict).toBe("weak");
    expect(script(4, 3).verdict).toBe("good");
    expect(script(0, 1).verdict).toBe("good");
  });
});

describe("parsePace", () => {
  it("keeps a positive number and turns everything else into 1", () => {
    expect(parsePace("4")).toBe(4);
    for (const bad of [
      null,
      undefined,
      "",
      " ",
      "fast",
      "NaN",
      "-2",
      "0",
      "Infinity",
    ]) {
      expect(parsePace(bad)).toBe(1);
    }
    expect(parsePace("1e9")).toBe(1000);
  });
});

describe("sharpnessAt", () => {
  it("starts blank, ends at the ending's sharpness, and survives non-numbers", () => {
    expect(sharpnessAt(0.9, 0)).toBe(0);
    expect(sharpnessAt(0.9, 1)).toBeCloseTo(0.9);
    expect(Number.isFinite(sharpnessAt(Number.NaN, Number.NaN))).toBe(true);
  });
});

// Why: only the practice run shows what the page does when memory runs out:
// two times, so that the place is missing, and a third try that works.
describe("a practice piece that runs out of memory", () => {
  const run = async (r: TrainRequest, option: object) => {
    const timer = manualTimer();
    const trainer = createPracticeTrainer({ timer, ...option });
    const done = trainer.trainWindow(
      r,
      { onProgress: () => {}, onPreview: () => {} },
      new AbortController().signal,
    );
    timer.advance(PRACTICE_STRETCH_MS);
    const result = await done;
    return [result.outcome, result.memoryRanOut, trainer.judge(r, result).say];
  };
  const OUT = ["failed", true, expect.stringContaining("out of memory")];

  it("does so on its first two tries, and no other piece does", async () => {
    const option = { memoryStretch: 2 };
    expect(await run(request(1), option)).toEqual(OUT);
    expect(await run(request(1, 2), option)).toEqual(OUT);
    expect((await run(request(1, 3), option))[0]).toBe("finished");
    expect((await run(request(0), option))[0]).toBe("finished");
  });

  it("does so in its sharper version alone when that is asked for", async () => {
    const option = { sharperMemoryStretch: 1 };
    const sharper = { ...request(0), version: "sharper" as const };
    expect(await run(sharper, option)).toEqual(OUT);
    expect((await run(request(0), option))[0]).toBe("finished");
  });
});

it("can make every first try not good enough", () => {
  // Why: the page's words for a walk that did not turn out need a run to
  // be looked at.
  expect(
    [0, 1, 4].map((i) => POOR_PRACTICE_SCRIPT(i, 1, "first").verdict),
  ).toEqual(["poor", "poor", "poor"]);
  expect(POOR_PRACTICE_SCRIPT(0, 2, "first").verdict).toBe("weak");
});

it("measures on the same side of the judge's bars as it judges", () => {
  // Why: the page judges the whole walk by the numbers; a poor piece with a
  // weak one's number would show a verdict nobody meets with the real trainer.
  for (const attempt of [1, 2, 3]) {
    for (let i = 0; i < 8; i++) {
      const e = DEFAULT_PRACTICE_SCRIPT(i, attempt, "first");
      if (e.outcome !== "finished") continue;
      const { goodHeldOutDb: good, weakHeldOutDb: weak } = TRAINER_DEFAULTS;
      expect(
        e.heldOutDb >= good ? "good" : e.heldOutDb >= weak ? "weak" : "poor",
      ).toBe(e.verdict);
    }
  }
});

// Why: the stage is tried in a browser without a graphics card, and only a
// sharper version has it.
describe("the practice run with corrected positions", () => {
  const run = async (version: "first" | "sharper", linesUp: boolean) => {
    const timer = manualTimer();
    const progress: TrainProgress[] = [];
    const trainer = createPracticeTrainer({ timer, linesUp });
    const done = trainer.trainWindow(
      { ...request(0), version },
      { onProgress: (p) => progress.push(p), onPreview: () => {} },
      new AbortController().signal,
    );
    timer.advance(PRACTICE_STRETCH_MS * 2);
    expect((await done).outcome).toBe("finished");
    return progress;
  };

  it("lines up the photos first, with a bar that only grows", async () => {
    const progress = await run("sharper", true);
    const stages = progress.map((p) => p.stage);
    expect([...new Set(stages)]).toEqual(["lining-up", "training"]);
    const lining = progress.filter((p) => p.stage === "lining-up");
    expect(lining.length).toBeGreaterThan(3);
    expect(lining.every((p) => p.secondsLeft === null)).toBe(true);
    const at = progress.map((p) => p.fraction);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at.at(-1)).toBe(1);
  });

  it("has no such stage for a first version or without the switch", async () => {
    for (const p of [await run("first", true), await run("sharper", false)])
      expect(p.map((x) => x.stage)).not.toContain("lining-up");
  });
});
