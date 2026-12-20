import { describe, expect, it } from "vitest";
import {
  describeRun,
  IN_EARPHONES,
  knownInputShiftMs,
  isComplete,
  loadResults,
  resultsFileName,
  resultsText,
  type CheckRun,
  type LatencyRunResult,
  type MeasuredStep,
  type MicResult,
  type StepResult,
  type SwingsResult,
} from "./check-results";
import {
  latencyResult,
  micResult,
  run,
  swingsResult,
} from "../../test-support/theater-check-results";
import type { AtLimit } from "./run-analysis";

const atLimits = (holds: readonly boolean[]): readonly AtLimit[] =>
  holds.map((h, i) => ({ limit: i, holds: h }));
const some = atLimits([true, false, false]);
const none = atLimits([false, false, false]);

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
      version: 5,
      contents: expect.stringContaining("model and browser"),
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

/** The step of the kind that a result has by default. */
const STEP_OF = {
  mic: "mic-on",
  swings: "swings",
  latency: "speaker",
} as const;
const words = (result: StepResult, step: MeasuredStep = STEP_OF[result.kind]) =>
  describeRun(run(step, result));
const complete = (
  result: StepResult,
  step: MeasuredStep = STEP_OF[result.kind],
) => isComplete(run(step, result));

describe("describeRun", () => {
  // Why this test matters: these lines tell the person whether to repeat a
  // step, so every poor result must read differently from a good one.
  it("says what a good run of the microphone showed", () => {
    expect(words(micResult())).toEqual([
      "Motion: fast moves are caught well enough.",
      "Other characters playing at the same time: 5 work.",
      "Voice: the microphone heard you, 30 dB over the room.",
      "Speaker: its tones can be heard in the recording, 40 dB over the room.",
      "Recording: no sound went missing over time (0 ms).",
    ]);
    expect(complete(micResult())).toBe(true);
  });

  it("says what went wrong in a poor one", () => {
    const good = micResult();
    const poor: MicResult = {
      ...good,
      ar: { ...good.ar, complete: false },
      mic: { ...good.mic, endedEarly: true },
      motion: { ...good.motion, outcome: "no-data", mostCharacters: null },
    };
    expect(words(poor)).toEqual([
      "The run was interrupted or ended early. Please repeat this step.",
      "The microphone stopped during the run. Please repeat this step.",
      "Motion: not measured, the fast part was not reached.",
      "Voice, speaker and recording: not judged, because the sound broke off.",
    ]);
  });

  // Why this test matters: a step that is marked done is not repeated. A
  // recording that cannot be read measured nothing and must not be done.
  it("asks for a repeat of a voice step whose recording is unreadable", () => {
    const good = micResult();
    const unmeasured = { ...good.voice, marginDb: null, speakerHeard: null };
    const unread = good.recordings.map((r) => ({
      ...r,
      silences: null,
      deficit: { marks: [], growthMs: null },
    }));
    for (const part of [
      { voice: unmeasured },
      { recordings: unread },
      { voice: unmeasured, recordings: unread },
    ]) {
      const poor = { ...good, ...part };
      expect(complete(poor)).toBe(false);
      expect(words(poor).join(" ")).toContain("Please repeat this step");
    }
    expect(words({ ...good, voice: unmeasured })).toContain(
      "Voice and speaker: not measured. Please repeat this step.",
    );
    expect(words({ ...good, recordings: unread })).toContain(
      "Recording: too short or unreadable. Please repeat this step.",
    );
  });

  // Why this test matters: an empty list satisfies "every recording is
  // whole", and the page would call a run without any sound a good one.
  it("says that there is no recording, and why", () => {
    const good = micResult();
    const empty: MicResult = {
      ...good,
      ar: { ...good.ar, frameErrors: 3, firstError: "no recorder" },
      recordings: [],
    };
    const text = words(empty).join(" ");
    expect(text).toContain("No recording was made. Please repeat this step.");
    expect(text).toContain("no recorder");
    expect(text).not.toContain("no sound went missing");
    expect(complete(empty)).toBe(false);
  });

  // Why this test matters: a microphone or a recorder that stopped or was
  // muted halfway leaves numbers from a part of the step, and they look like
  // whole ones.
  it.each([
    ["ended", { endedEarly: true }, "The microphone stopped"],
    ["muted for a moment", { timesMuted: 1 }, "The microphone was muted"],
    ["muted to the end", { mutedAtEnd: true }, "The microphone was muted"],
  ])("asks for a repeat after the microphone was %s", (_n, change, said) => {
    for (const good of [
      micResult(),
      swingsResult([1, 1, 1, 1, 1]),
      latencyResult(),
    ]) {
      const cut = { ...good, mic: { ...good.mic, ...change } };
      expect([good, cut].map((r) => complete(r))).toEqual([true, false]);
      expect(words(cut).join(" ")).toMatch(
        new RegExp(`${said}.*Please repeat this step`),
      );
    }
    const mic = micResult();
    const cut = words({ ...mic, mic: { ...mic.mic, ...change } }).join(" ");
    expect(cut).not.toContain("can be heard");
    expect(cut).not.toContain("heard you");
  });

  // Why this test matters: a phone whose microphone is switched off for all
  // apps gives silence and no event. Silence is neither a voice nor proof
  // about the speaker.
  it("asks for a repeat of a recording that holds only silence", () => {
    const good = micResult();
    const silent = {
      ...good,
      voice: {
        roomDb: -120,
        speechDb: -120,
        marginDb: 0,
        live: none,
        leak: { toneDb: -120, overRoomDb: 0, overRoomAtPitchDb: 0 },
        speakerHeard: none,
      },
    };
    expect(words(silent)).toContain(
      "Voice and speaker: the recording is silent. Is the microphone switched off for all apps? Please repeat this step.",
    );
    expect(words(silent).join(" ")).not.toContain("Speaker: its tones");
    expect(complete(silent)).toBe(false);
  });

  it("asks for a repeat after the recorder broke off", () => {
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
      expect(words(result)).toContain(
        "The recording broke off: NoSpace. Please repeat this step.",
      );
      expect(complete(result)).toBe(false);
    }
  });

  // Why this test matters: a value that holds only at the loosest of three
  // limits must not read like one that holds at all of them.
  it("tells a weak value from a good and from a missing one", () => {
    const good = micResult();
    const lines = (holds: readonly AtLimit[], db: number, growthMs: number) =>
      words({
        ...good,
        voice: {
          ...good.voice,
          marginDb: db,
          live: holds,
          leak: { toneDb: -40, overRoomDb: -9, overRoomAtPitchDb: db },
          speakerHeard: holds,
        },
        recordings: good.recordings.map((r) => ({
          ...r,
          deficit: { ...r.deficit, growthMs },
          steady: holds,
        })),
      }).slice(2);
    expect(lines(some, 5, 90)).toEqual([
      "Voice: the microphone heard you only weakly, 5 dB over the room.",
      "Speaker: its tones can be heard only weakly in the recording, 5 dB over the room.",
      "Recording: a little sound went missing over time (90 ms).",
    ]);
    expect(lines(none, 1, -300)).toEqual([
      "Voice: the microphone hardly heard you, 1 dB over the room.",
      "Speaker: its tones cannot be told from the room, 1 dB over it.",
      "Recording: sound went missing over time (300 ms).",
    ]);
  });

  // Why this test matters: a hole in the sound that does not grow leaves the
  // line above happy; the holes are counted and must be told too.
  it("tells of silent holes in the recording", () => {
    const good = micResult();
    const holed = {
      ...good,
      recordings: good.recordings.map((r) => ({
        ...r,
        silences: [0, 1e-5, 1e-4].map((limit, i) => ({
          limit,
          count: i + 1,
          longestMs: 100 * (i + 1),
        })),
      })),
    };
    expect(words(holed)).toContain(
      "Recording: 2 silent holes (below -100 dB), the longest 200 ms.",
    );
    expect(words(good).join(" ")).not.toContain("holes");
  });

  // Why this test matters: both need another try, and each a different one.
  it("asks for a repeat after lost tracking and after gentle nods", () => {
    const good = micResult();
    const text = (
      outcomes: readonly ("pass" | "lost" | "paused" | "too-gentle")[],
    ) =>
      words({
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
    // Why this test matters: the click steps are corrected by the swings.
    const text = (r: SwingsResult) => words(r).join(" ");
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
    // Why this test matters: the two numbers are the step's whole result.
    const good = latencyResult();
    expect(words(good)).toEqual([
      "The microphone heard 8 of 8 clicks.",
      "Measured delay: 180 ms.",
      "The browser reports 50 ms.",
    ]);
    const text = (change: Partial<LatencyRunResult["latency"]>) =>
      words({ ...good, latency: { ...good.latency, ...change } }).join(" ");
    expect(text({ corrected: false })).toContain("not corrected");
    expect(text({ plausible: false })).toContain("cannot be trusted");
  });

  // Why this test matters: the phone's own clicks are easy to hear. Fewer
  // than six mean too little volume, and the step must not pass for done.
  // An earphone is often not heard at all, and the report then has to do.
  it.each([
    ["speaker", 8, true],
    ["speaker", 6, true],
    ["speaker", 5, false],
    ["speaker", 0, false],
    ["bluetooth", 2, true],
    ["bluetooth", 0, true],
    ["wired", 0, true],
  ] as const)("%s with %i clicks heard is complete: %s", (step, n, done) => {
    const good = latencyResult();
    const result: LatencyRunResult = {
      ...good,
      latency: {
        ...good.latency,
        heardMs: good.latency.heardMs.slice(0, n),
        measuredMs: n === 0 ? null : 180,
      },
    };
    expect(complete(result, step)).toBe(done);
    expect(words(result, step).join(" ").includes("At least 6")).toBe(!done);
  });

  // Why this test matters: "none heard" is an answer only beside the delay
  // the browser reports. Without either the step measured nothing.
  it.each(["bluetooth", "wired"] as const)(
    "asks for a repeat of %s without a click and without a report",
    (step) => {
      const good = latencyResult();
      const of = (n: number, reportedMs: number | null): LatencyRunResult => ({
        ...good,
        latency: {
          ...good.latency,
          heardMs: good.latency.heardMs.slice(0, n),
          measuredMs: n === 0 ? null : 180,
          reportedMs,
        },
      });
      expect(complete(of(0, null), step)).toBe(false);
      expect(words(of(0, null), step).join(" ")).toContain(
        "Nothing was measured.",
      );
      expect(complete(of(0, 50), step)).toBe(true);
      expect(complete(of(3, null), step)).toBe(true);
    },
  );

  // Why this test matters: "none heard" is an answer for earphones, but a
  // file that cannot be read heard nothing because nobody could listen.
  it("does not take an unreadable recording for clicks not heard", () => {
    const good = latencyResult();
    const unread = {
      ...good,
      latency: {
        ...good.latency,
        readable: false,
        heardMs: [],
        measuredMs: null,
        reportedMs: null,
      },
    };
    expect(words(unread, "wired")).toEqual([
      "The recording could not be read. Please repeat this step.",
      "The browser reports no delay.",
    ]);
  });

  // Why this test matters: the browser can move the sound to the phone while
  // it records. The delay is then the phone's, and nobody could tell.
  it.each(["From the phone", "I heard none"])(
    "says that a delay is not the earphones' after the answer: %s",
    (answer) => {
      for (const step of ["bluetooth", "wired"] as const) {
        const text = (given: string | null) =>
          describeRun({ ...run(step, latencyResult()), answer: given }).join(
            " ",
          );
        expect(text(answer)).toContain("does not belong to the earphones");
        expect(text(IN_EARPHONES)).not.toContain("does not belong");
        expect(text(null)).not.toContain("does not belong");
      }
    },
  );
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
