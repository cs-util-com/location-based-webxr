import { describe, expect, it } from "vitest";
import {
  createRunStore,
  describeResult,
  knownInputShiftMs,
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

function memory(fails = false) {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem(key: string, value: string) {
      if (fails) throw new Error("QuotaExceededError");
      kept.set(key, value);
    },
  };
}

describe("createRunStore", () => {
  // Why this test matters: AR can make the browser drop the page. The steps
  // already done must survive that, every attempt with its answer.
  it("keeps every attempt over a reload, the answer with the newest", () => {
    const storage = memory();
    const store = createRunStore(storage);
    expect(store.add(run("mic-on", micResult()))).toBe(true);
    store.add(run("mic-on", micResult()));
    store.add(run("speaker", latencyResult()));
    expect(store.answer("mic-on", "Quieter")).toBe(true);
    expect(createRunStore(storage).runs.map((r) => [r.step, r.answer])).toEqual(
      [
        ["mic-on", null],
        ["mic-on", "Quieter"],
        ["speaker", null],
      ],
    );
  });

  // Why this test matters: a full or blocked storage must be said on the
  // page, and must not lose the result of a step that just took minutes.
  it("says when the browser keeps nothing, and goes on", () => {
    const store = createRunStore(memory(true));
    expect(store.add(run("speaker", latencyResult()))).toBe(false);
    expect(store.runs).toHaveLength(1);
  });

  // Why this test matters: what is stored may be damaged or of another
  // shape; the page must start anyway.
  it.each([
    ["no JSON", "{"],
    ["no list", "{}"],
    ["an unknown step", '[{"step":"x","at":"","result":{},"answer":null}]'],
    [
      "a result of another step",
      '[{"step":"swings","at":"","result":{"kind":"mic"},"answer":null}]',
    ],
    ["nothing in it", "[null]"],
  ])("drops %s", (_name, text) => {
    const storage = { ...memory(), getItem: () => text };
    expect(createRunStore(storage).runs).toEqual([]);
  });
});

describe("the results file", () => {
  const now = new Date(2030, 4, 6, 7, 8);

  // Why this test matters: the page promises numbers only. A field that
  // carried samples or poses would be a long list of numbers.
  it("holds no sound and no positions", () => {
    const text = resultsText(
      { model: "Phone" },
      [run("mic-on", micResult())],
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
      version: 1,
      device: { model: "Phone" },
    });
  });

  // Why this test matters: rounding that also hit the limits of "silent"
  // would turn 0.00001 into 0 and make the counts unreadable.
  it("rounds to a thousandth but keeps very small values", () => {
    const swings = swingsResult([1.23456, 0.00001, 1, 1, 1]);
    const text = resultsText({}, [run("swings", swings)], now);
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
      "The run ended early. You can repeat it.",
      "Motion: not measured, the fast part was not reached.",
      "Voice: not measured.",
      "The microphone stopped during the run.",
      "Recording: too short or unreadable, so gaps are not known.",
    ]);
  });

  it("asks for a repeat with too few swings", () => {
    const text = (r: SwingsResult) => describeResult(r).join(" ");
    expect(text(swingsResult([5, 5, 5, 5, 15]))).toBe(
      "5 of 5 swings could be read. Sound and motion are 7 ms apart, varying by 10 ms.",
    );
    expect(text(swingsResult([5, null, null]))).toContain("Please repeat");
    expect(text(swingsResult([null]))).toBe("None of 1 swings could be read.");
  });

  it("gives the heard and the reported delay", () => {
    const good = latencyResult();
    expect(describeResult(good)).toEqual([
      "The microphone heard 2 of 8 clicks.",
      "Measured delay: 180 ms.",
      "The browser reports 50 ms.",
    ]);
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
  it("is the newest one that could be read", () => {
    const runs: CheckRun[] = [
      run("swings", swingsResult([1])),
      run("swings", swingsResult([-60])),
      run("swings", swingsResult([null])),
      run("speaker", latencyResult()),
    ];
    expect(knownInputShiftMs(runs)).toBe(-60);
    expect(knownInputShiftMs([])).toBeNull();
  });
});
