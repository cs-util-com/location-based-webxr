import { describe, expect, it } from "vitest";
import {
  describeResult,
  knownInputShiftMs,
  asksForRepeat,
  isComplete,
  loadResults,
  resultsFileName,
  resultsText,
  type CheckRun,
  type LatencyRunResult,
  type MicResult,
  type SwingsResult,
} from "./check-results";
import {
  latencyResult,
  micResult,
  run,
  swingsResult,
} from "../../test-support/theater-check-results";

describe("loadResults", () => {
  // Why this test matters: what is stored may be damaged or of another
  // shape; the page must start anyway.
  it.each([
    ["no JSON", "{"],
    ["no list", "{}"],
    ["lists of something else", '{"runs":1,"failures":"x"}'],
    [
      "an unknown step",
      '{"runs":[{"step":"x","at":"","result":{},"answer":null}]}',
    ],
    [
      "a result of another step",
      '{"runs":[{"step":"swings","at":"","result":{"kind":"mic"},"answer":null}]}',
    ],
    [
      "a result with parts missing",
      '{"runs":[{"step":"swings","at":"","result":{"kind":"swings"},"answer":null}]}',
    ],
    [
      "a result whose outcome has no words",
      JSON.stringify({
        runs: [
          run("mic-on", {
            ...micResult(),
            motion: { ...micResult().motion, outcome: undefined as never },
          }),
        ],
      }),
    ],
    ["nothing in it", '{"runs":[null],"failures":[null,{"step":"swings"}]}'],
  ])("drops %s", (_name, text) => {
    const storage = { getItem: () => text, setItem: () => undefined };
    expect(loadResults(storage)).toEqual({ runs: [], failures: [] });
  });

  // Why this test matters: one damaged record must not cost the good ones.
  it("keeps the whole runs beside a damaged one", () => {
    const good = run("swings", swingsResult([1]));
    const text = JSON.stringify({
      runs: [{ ...good, result: { kind: "swings" } }, good],
    });
    const storage = { getItem: () => text, setItem: () => undefined };
    expect(loadResults(storage).runs).toEqual([good]);
  });
});

describe("the results file", () => {
  const now = new Date(2030, 4, 6, 7, 8);

  // Why this test matters: the page promises numbers only. A field that
  // carried samples or poses would be a long list of numbers.
  it("holds no sound and no positions", () => {
    const text = resultsText(
      { model: "Phone" },
      { runs: [run("mic-on", micResult())], failures: [] },
      now,
    );
    const lists: number[] = [];
    JSON.parse(text, (_key, value: unknown) => {
      if (Array.isArray(value)) lists.push(value.length);
      return value;
    });
    expect(Math.max(...lists)).toBeLessThan(20);
    expect(JSON.parse(text)).toMatchObject({
      format: "theater-check",
      version: 3,
      device: { model: "Phone" },
    });
  });

  // Why this test matters: rounding that also hit the limits of "silent"
  // would turn 0.00001 into 0 and make the counts unreadable.
  it("rounds to a thousandth but keeps very small values", () => {
    const swings = swingsResult([1.23456, 0.00001, 1, 1, 1]);
    const text = resultsText(
      {},
      { runs: [run("swings", swings)], failures: [] },
      now,
    );
    expect(text).toContain('"byPoseMs": 1.235');
    expect(text).toContain('"byPoseMs": 0.00001');
  });

  it("has a name that sorts by its time", () => {
    // Why this test matters: two files of one afternoon must not collide.
    expect(resultsFileName(now)).toBe("2030-05-06-0708-theater-check.json");
  });
});

describe("describeResult", () => {
  // Why this test matters: these lines tell the person whether to repeat a
  // step, so every poor result must read differently from a good one.
  it("says what a good run of the microphone showed", () => {
    expect(describeResult(micResult())).toEqual([
      "Motion: fast moves are caught well enough.",
      "Other characters playing at the same time: 5 work.",
      "Voice: the microphone heard you.",
      "Speaker: its tones can be heard in the recording.",
      "Recording: no sound went missing over time.",
    ]);
  });

  it("says what went wrong in a poor one", () => {
    const good = micResult();
    const poor: MicResult = {
      ...good,
      ar: { ...good.ar, complete: false },
      mic: { ...good.mic, endedEarly: true },
      motion: { ...good.motion, outcome: "no-data", mostCharacters: null },
      voice: { ...good.voice, marginDb: null, speakerCovered: null },
      recordings: [
        { ...good.recordings[0]!, deficit: { marks: [], growthMs: null } },
      ],
    };
    expect(describeResult(poor)).toEqual([
      "The run was interrupted or ended early. Please repeat this step.",
      "The microphone stopped during the run. Please repeat this step.",
      "Motion: not measured, the fast part was not reached.",
      "Voice: not measured.",
      "Recording: too short or unreadable, so gaps are not known.",
    ]);
  });

  // Why this test matters: an empty list satisfies "every recording is
  // whole", and the page would call a run without any sound a good one.
  it("says that there is no recording, and why", () => {
    const good = micResult();
    const none: MicResult = {
      ...good,
      ar: { ...good.ar, frameErrors: 3, firstError: "no recorder" },
      recordings: [],
    };
    const text = describeResult(none).join(" ");
    expect(text).toContain("No recording was made. Please repeat this step.");
    expect(text).toContain("no recorder");
    expect(text).not.toContain("no sound went missing");
    expect(isComplete(none)).toBe(false);
    expect(isComplete(good)).toBe(true);
    expect([none, good].map(asksForRepeat)).toEqual([true, false]);
  });

  // Why this test matters: a microphone or a recorder that stopped halfway
  // leaves numbers from a part of the step, and they look like whole ones.
  it("asks for a repeat after the sound broke off", () => {
    for (const good of [
      micResult(),
      swingsResult([1, 1, 1, 1, 1]),
      latencyResult(),
    ]) {
      const ended = { ...good, mic: { ...good.mic, endedEarly: true } };
      expect([good, ended].map(isComplete)).toEqual([true, false]);
      expect([good, ended].map(asksForRepeat)).toEqual([false, true]);
    }
    const mic = micResult();
    const swings = swingsResult([1, 1, 1, 1, 1]);
    const latency = latencyResult();
    const broken = [
      {
        ...mic,
        recordings: mic.recordings.map((r) => ({ ...r, error: "NoSpace" })),
      },
      {
        ...swings,
        shifts: {
          ...swings.shifts,
          takes: swings.shifts.takes.map((t) => ({ ...t, error: "NoSpace" })),
        },
      },
      { ...latency, latency: { ...latency.latency, error: "NoSpace" } },
    ];
    for (const result of broken) {
      expect(describeResult(result)).toContain(
        "The recording broke off: NoSpace. Please repeat this step.",
      );
    }
  });

  // Why this test matters: both need another try, and each a different one.
  it("asks for a repeat after lost tracking and after gentle nods", () => {
    const good = micResult();
    const text = (
      outcomes: readonly ("pass" | "lost" | "paused" | "too-gentle")[],
    ) =>
      describeResult({
        ...good,
        motion: {
          ...good.motion,
          outcome: outcomes[0]!,
          segments: good.motion.segments.map((s, i) => ({
            ...s,
            outcome: outcomes[i]!,
          })),
        },
      }).join(" ");
    expect(text(["lost", "pass", "pass"])).toMatch(/lost .* repeat this step/);
    expect(text(["paused", "pass", "pass"])).toMatch(
      /stopped for a moment .* repeat this step/,
    );
    expect(text(["too-gentle", "pass", "pass"])).toMatch(
      /too gentle .* repeat this step/,
    );
    expect(text(["pass", "pass", "lost"])).toMatch(
      /With 5 characters.* lost .* repeat this step/,
    );
  });

  it("asks for a repeat with too few swings", () => {
    const text = (r: SwingsResult) => describeResult(r).join(" ");
    expect(text(swingsResult([5, 5, 5, 5, 15]))).toBe(
      "5 of 5 swings could be read. Sound and motion are 5 ms apart, varying by 10 ms.",
    );
    expect(text(swingsResult([5, null, null]))).toContain("Please repeat");
    expect(text(swingsResult([5, 5, 5, 5, 126]))).toContain("Please repeat");
    expect(text(swingsResult([null]))).toBe(
      "None of 1 swings could be read. Please repeat this step.",
    );
  });

  it("gives the heard and the reported delay", () => {
    const good = latencyResult();
    expect(describeResult(good)).toEqual([
      "The microphone heard 2 of 8 clicks.",
      "Measured delay: 180 ms.",
      "The browser reports 50 ms.",
    ]);
    const text = (change: Partial<LatencyRunResult["latency"]>) =>
      describeResult({
        ...good,
        latency: { ...good.latency, ...change },
      }).join(" ");
    expect(text({ corrected: false })).toContain("not corrected");
    expect(text({ plausible: false })).toContain("cannot be trusted");
    const none: LatencyRunResult = {
      ...good,
      latency: {
        ...good.latency,
        heardMs: [],
        measuredMs: null,
        reportedMs: null,
      },
    };
    expect(describeResult(none)).toEqual([
      "The microphone heard 0 of 8 clicks.",
      "The browser reports no delay.",
    ]);
  });
});

describe("knownInputShiftMs", () => {
  // Why this test matters: the click steps subtract it. A repeat whose
  // swings could not be read must not throw away the good one before it.
  it("is the newest one with five takes close together", () => {
    const runs: CheckRun[] = [
      run("swings", swingsResult([1, 1, 1, 1, 1])),
      run("swings", swingsResult([-60, -60, -60, -60, -50])),
      run("swings", swingsResult([null])),
      run("swings", swingsResult([7, 7, 7, 7])),
      run("swings", swingsResult([7, 7, 7, 7, 900])),
      run("speaker", latencyResult()),
    ];
    expect(knownInputShiftMs(runs)).toBe(-60);
    expect(knownInputShiftMs([])).toBeNull();
  });
});
