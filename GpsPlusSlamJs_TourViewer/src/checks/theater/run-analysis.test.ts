import { describe, expect, it } from "vitest";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { Segment, SegmentKind } from "./ar-script";
import type { SegmentTime } from "./ar-session";
import type { Sound } from "../../theater/mic-recorder";
import type { PoseSample } from "./pose-measures";
import { POSE_BOUNDS } from "./pose-rate-sweep";
import {
  analyseLatency,
  analyseMotion,
  analyseRecording,
  analyseTakes,
  analyseVoice,
  bestShift,
  CLICKS_AT_MS,
  measuredFrom,
} from "./run-analysis";
import { summarizeShifts } from "./timing-measures";

const RATE = 8000;

const time = (
  kind: SegmentKind,
  characters: number,
  fromMs: number,
  toMs: number,
): SegmentTime => ({
  segment: {
    id: `${kind}-${characters}`,
    kind,
    characters,
    seconds: (toMs - fromMs) / 1000,
    title: "",
  } satisfies Segment,
  fromMs,
  toMs,
});

const at = (x: number): Pose => ({
  position: [x, 1.6, 0],
  rotation: [0, 0, 0, 1],
});

/** A nod of 15 degrees, four times a second, with a pose every `everyMs`. */
function moving(
  fromMs: number,
  toMs: number,
  everyMs: number,
  degrees = 15,
  nodHz = 4,
): PoseSample[] {
  const samples: PoseSample[] = [];
  for (let t = fromMs; t < toMs; t += everyMs) {
    const angle = degrees * Math.sin((2 * Math.PI * nodHz * t) / 1000);
    const half = (angle * Math.PI) / 360;
    samples.push({
      t,
      pose: {
        position: [t / 1000, 1.6, 0],
        rotation: [Math.sin(half), 0, 0, Math.cos(half)],
      },
    });
  }
  return samples;
}

/** Quiet noise with `events`, each a short burst at its second. */
function knocks(seconds: number, events: readonly number[]): Sound {
  const samples = Float32Array.from(
    { length: seconds * RATE },
    (_, i) => 0.001 * Math.sin(i * 1.7),
  );
  for (const s of events) {
    const from = Math.round(s * RATE);
    for (let i = 0; i < 40; i++) {
      samples[from + i] = 0.8 * Math.exp(-i / 10) * (i % 2 ? -1 : 1);
    }
  }
  return { samples, rate: RATE };
}

describe("analyseMotion", () => {
  const needed = [60, 25, 20].map((hz, i) => ({ bound: POSE_BOUNDS[i]!, hz }));

  // Why this test matters: the page's main answer. 30 poses a second pass
  // the deciding rate of 25 and fail the strict one of 60, and the largest
  // cast that still passes is the cast a scene may have.
  it("judges each segment at every rate and finds the largest cast", () => {
    const result = analyseMotion(
      {
        segments: [
          time("fast", 0, 0, 5000),
          time("fast", 2, 5000, 10000),
          time("fast", 5, 10000, 15000),
        ],
        samples: [
          ...moving(0, 5000, 33),
          ...moving(5000, 10000, 33),
          ...moving(10000, 15000, 100),
        ],
      },
      needed,
    );
    expect(result.segments[0]!.outcomes.map((o) => o.outcome)).toEqual([
      "fail",
      "pass",
      "pass",
    ]);
    expect(result.outcome).toBe("pass");
    expect(result.mostCharacters).toBe(2);
  });

  // Why this test matters: 95 good poses of 100 hide one gap of three
  // seconds, in which a whole movement of the character is missing.
  it("does not pass a fast part in which tracking was lost", () => {
    const { outcome, segments } = analyseMotion(
      {
        segments: [time("fast", 0, 0, 9500)],
        samples: moving(0, 9500, 33).map((s) =>
          s.t > 5000 && s.t < 8000 ? { t: s.t, pose: null } : s,
        ),
      },
      needed,
    );
    expect(outcome).toBe("lost");
    expect(segments[0]!.outcome).toBe("lost");
  });

  // Why this test matters: a slow nod is caught at any rate; a pass on it
  // would say nothing about a wild puppet. The needed rates cover nods of 15
  // degrees at 2 to 4 Hz, so the slowest of those must still be judged.
  it.each([
    [15, 4, "pass"],
    [15, 2, "pass"],
    [10, 2, "too-gentle"],
    [5, 4, "too-gentle"],
  ])("a nod of %i degrees at %i Hz: %s", (degrees, nodHz, expected) => {
    const { outcome } = analyseMotion(
      {
        segments: [time("fast", 0, 0, 5000)],
        samples: moving(0, 5000, 33, degrees, nodHz),
      },
      needed,
    );
    expect(outcome).toBe(expected);
  });

  // Why this test matters: five characters that pass by luck after two
  // failed do not mean that five work.
  it("counts characters only up to the first cast that does not pass", () => {
    const { mostCharacters } = analyseMotion(
      {
        segments: [
          time("fast", 0, 0, 5000),
          time("fast", 2, 5000, 10000),
          time("fast", 5, 10000, 15000),
        ],
        samples: [
          ...moving(0, 5000, 33),
          ...moving(5000, 10000, 100),
          ...moving(10000, 15000, 33),
        ],
      },
      needed,
    );
    expect(mostCharacters).toBe(0);
  });

  // Why this test matters: while a person still reads the next instruction
  // the phone does something else; that part must not count.
  it("leaves out the beginning of a segment", () => {
    const { segments } = analyseMotion(
      {
        segments: [time("fast", 0, 0, 5000)],
        samples: [...moving(0, 1400, 200), ...moving(1500, 5000, 33)],
      },
      needed,
    );
    expect(segments[0]!.rate.poseIntervals.maxMs).toBe(33);
  });

  // Why this test matters: the frame after a pause belongs to the next part,
  // so the part that the phone really missed the end of looks whole.
  it("sees a pause that ends with the next part", () => {
    const { segments } = analyseMotion(
      {
        segments: [time("fast", 0, 0, 4600), time("fast", 2, 5000, 10000)],
        samples: [...moving(0, 4601, 33), ...moving(5000, 10000, 33)],
      },
      needed,
    );
    expect(segments.map((s) => s.outcome)).toEqual(["paused", "pass"]);
  });

  it("has no answer for a run that ended before the fast move", () => {
    // Why this test matters: nothing measured must not read as a pass.
    const result = analyseMotion({ segments: [], samples: [] }, needed);
    expect(result).toMatchObject({ outcome: "no-data", mostCharacters: null });
  });
});

describe("analyseRecording", () => {
  const input = {
    timesliceMs: 250,
    format: "audio/webm",
    startedMs: 0,
    error: null,
    chunkTimes: [250, 500, 760],
    marks: [
      { wallMs: 250, decodedMs: 200 },
      { wallMs: 1000, decodedMs: 910 },
    ],
    sound: knocks(1, []),
  };

  // Why this test matters: 40 ms of sound lost over the recording holds at
  // the loose limits and not at the strict one; one verdict would hide that.
  it("gives the chunk gaps and the loss at three limits", () => {
    const result = analyseRecording(input);
    expect(result.chunks).toBe(3);
    expect(result.chunkGaps.maxMs).toBe(260);
    expect(result.deficit.growthMs).toBe(40);
    expect(result.steady.map((s) => s.holds)).toEqual([false, true, true]);
  });

  it("finds no silence in, and no steadiness of, an unreadable one", () => {
    // Why this test matters: 0 silences would read as a flawless recording.
    const result = analyseRecording({ ...input, marks: [], sound: null });
    expect(result.silences).toBeNull();
    expect(result.steady.every((s) => !s.holds)).toBe(true);
    // Its first parts could still be decoded.
    const damaged = analyseRecording({ ...input, sound: null });
    expect(damaged.deficit.growthMs).toBeNull();
    expect(damaged.steady.every((s) => !s.holds)).toBe(true);
  });
});

describe("analyseVoice", () => {
  const TONE = 620;
  const segments = [
    time("room", 0, 1000, 5000),
    time("speak", 0, 5000, 9000),
    time("listen", 2, 9000, 13000),
  ];
  /** The file starts at 1000 ms on the page's clock. */
  const recording = (speech: number, tone: number): Sound => ({
    rate: RATE,
    samples: Float32Array.from({ length: 12 * RATE }, (_, i) => {
      const s = i / RATE;
      const room = 0.002 * Math.sin(2 * Math.PI * 1000 * s);
      if (s < 4) return room;
      if (s < 8) return room + speech * Math.sin(2 * Math.PI * 200 * s);
      return room + tone * Math.sin(2 * Math.PI * TONE * s);
    }),
  });

  // Why this test matters: it must read each part of the recording at its
  // own place. One second off, and the voice is compared with itself.
  it("hears the voice and the speaker's tones over the room", () => {
    const voice = analyseVoice(
      { sound: recording(0.02, 0.01), startedMs: 1000 },
      segments,
      [TONE],
    );
    expect(voice.marginDb).toBeCloseTo(20, 0);
    expect(voice.live.map((l) => l.holds)).toEqual([true, true, true]);
    expect(voice.leak!.overRoomDb).toBeCloseTo(14, 0);
    expect(voice.speakerHeard!.every((l) => l.holds)).toBe(true);
  });

  // Why this test matters: a muted microphone records the same level all
  // the way through, and that must fail at every limit.
  it("hears no voice where none is, and a covered speaker", () => {
    const voice = analyseVoice(
      { sound: recording(0, 0), startedMs: 1000 },
      segments,
      [TONE],
    );
    expect(voice.live.some((l) => l.holds)).toBe(false);
    expect(voice.speakerHeard!.some((l) => l.holds)).toBe(false);
  });

  // Why this test matters: a room hums and rumbles at other pitches than the
  // tones. Against all of its noise a clear tone looks covered, and the page
  // would let the speaker play into every recording.
  it("hears a tone that is quieter than a room of another pitch", () => {
    const voice = analyseVoice(
      { sound: recording(0.02, 0.001), startedMs: 1000 },
      segments,
      [TONE],
    );
    expect(voice.leak!.overRoomDb).toBeLessThan(-3);
    expect(voice.speakerHeard!.every((l) => l.holds)).toBe(true);
  });

  // Why this test matters: one limit hides how close a verdict was. Each of
  // the three must turn at its own place.
  it.each([
    [2.8, [false, false, false]],
    [3.2, [true, false, false]],
    [5.8, [true, false, false]],
    [6.2, [true, true, false]],
    [9.8, [true, true, false]],
    [10.2, [true, true, true]],
  ])("a tone %d dB over the room at its pitch: %j", (db, holds) => {
    const room = 0.01;
    const loud = room * 10 ** (db / 20);
    const sound: Sound = {
      rate: RATE,
      samples: Float32Array.from({ length: 12 * RATE }, (_, i) => {
        const s = i / RATE;
        return (s < 8 ? room : loud) * Math.sin(2 * Math.PI * TONE * s);
      }),
    };
    const { speakerHeard } = analyseVoice(
      { sound, startedMs: 1000 },
      segments,
      [TONE],
    );
    expect(speakerHeard).toEqual(
      [3, 6, 10].map((limit, i) => ({ limit, holds: holds[i] })),
    );
  });

  it("has no answer without a recording or without the segments", () => {
    // Why this test matters: a run stopped early must not read as covered.
    for (const voice of [
      analyseVoice({ sound: null, startedMs: 0 }, segments, [TONE]),
      analyseVoice({ sound: recording(1, 1), startedMs: 0 }, [], [TONE]),
    ]) {
      expect(voice).toMatchObject({ marginDb: null, speakerHeard: null });
    }
  });
});

/** A swing from `fromMs` on that stops dead after 400 ms. */
const swingAt = (fromMs: number): PoseSample[] =>
  Array.from({ length: 120 }, (_, i) => {
    const t = fromMs - 1000 + i * 33;
    const moved = Math.min(Math.max(t - fromMs, 0), 400);
    return { t, pose: at(moved * 0.002) };
  });

describe("measuredFrom", () => {
  // Why this test matters: a swing is judged from its first moment. A
  // microphone that was muted then must not pass as a healthy one.
  it("leaves the start out of the room, but not out of a swing", () => {
    expect(measuredFrom([time("room", 0, 2000, 8000)], "room")).toBe(3500);
    const swings = [time("swing", 2, 2000, 8000), time("swing", 4, 8000, 9000)];
    expect(measuredFrom(swings, "swing")).toBe(2000);
    expect(measuredFrom(swings, "room")).toBeNull();
  });
});

describe("analyseTakes", () => {
  // Why this test matters: this one number shifts every recorded voice
  // against its motion. Its sign and the file's own start must be right:
  // added to a time in the file it gives the time of the motion.
  it("gives what to add to the file's time, from both clocks", () => {
    // The stop is at 5400; the file began at 4000 and is 60 ms late.
    const { takes } = analyseTakes(
      { samples: swingAt(5000) },
      [0, 16, 32].map((ms) => ({
        t: 5384 + ms,
        x: ms === 0 ? 0 : 30,
        y: 9.8,
        z: 0,
      })),
      [
        {
          time: time("swing", 0, 4000, 8000),
          startedMs: 4000,
          sound: knocks(4, [1.46]),
          error: null,
        },
      ],
    );
    expect(takes[0]!.byPoseMs).toBeGreaterThan(-60 - 20);
    expect(takes[0]!.byPoseMs).toBeLessThan(-60 + 20);
    expect(takes[0]!.byAccelerationMs).toBeCloseTo(-60, 0);
    // How clear each event was, to judge a take that does not fit.
    expect(takes[0]!.knockDb).toBeGreaterThan(30);
    expect(takes[0]!.swingMPerS).toBeCloseTo(2, 1);
    expect(takes[0]!.hitMPerS2).toBeCloseTo(30, 0);
  });

  // Why this test matters: a cough long after the swing is not its knock;
  // one such pair would spoil the mean of all takes.
  it("drops a take without a knock or with one far off", () => {
    const take = {
      time: time("swing", 0, 4000, 8000),
      startedMs: 4000,
      error: null,
    };
    const result = analyseTakes(
      { samples: swingAt(5000) },
      [],
      [
        { ...take, sound: knocks(4, [3.5]) },
        { ...take, sound: knocks(4, []) },
        { ...take, sound: null },
      ],
    );
    expect(result.takes.map((t) => t.byPoseMs)).toEqual([null, null, null]);
    expect(result.byPose).toBeNull();
    expect(bestShift(result)).toBeNull();
  });
});

describe("a recorder that broke off", () => {
  // Why this test matters: what it had kept until then may be cut or
  // damaged. The file must name the error, and a correction for every
  // recording must not rest on it.
  it("keeps its numbers but uses none of them", () => {
    const { takes, byPose } = analyseTakes(
      { samples: swingAt(5000) },
      [],
      [
        {
          time: time("swing", 0, 4000, 8000),
          startedMs: 4000,
          sound: knocks(4, [1.46]),
          error: "NoSpace",
        },
      ],
    );
    expect(takes[0]).toMatchObject({ error: "NoSpace" });
    expect(takes[0]!.byPoseMs).not.toBeNull();
    expect(byPose).toBeNull();

    const clicks = {
      startedMs: 1000,
      playedMs: [2000, 3000],
      baseMs: 10,
      outputMs: 40,
      sound: knocks(5, [1.18, 2.18]),
      inputShiftMs: 0,
    };
    expect(analyseLatency({ ...clicks, error: null })).toMatchObject({
      source: "measured",
      verified: true,
    });
    const broken = analyseLatency({ ...clicks, error: "NoSpace" });
    expect(broken).toMatchObject({
      error: "NoSpace",
      source: "reported",
      verified: false,
    });
    expect(broken.heardMs).toHaveLength(2);
  });
});

describe("bestShift", () => {
  const takes = { takes: [] };
  const five = summarizeShifts([10, 10, 10, 10, 10]);
  const two = summarizeShifts([20, 20]);

  // Why this test matters: the acceleration's clock is the finer one, but
  // some phones give a web page none; the poses must then still answer.
  it("prefers a usable acceleration, else the poses", () => {
    const wide = summarizeShifts([10, 10, 10, 10, 500]);
    expect(bestShift({ ...takes, byPose: five, byAcceleration: wide })).toBe(
      five,
    );
    expect(bestShift({ ...takes, byPose: two, byAcceleration: five })).toBe(
      five,
    );
    expect(bestShift({ ...takes, byPose: five, byAcceleration: two })).toBe(
      five,
    );
    expect(bestShift({ ...takes, byPose: null, byAcceleration: two })).toBe(
      two,
    );
  });
});

describe("analyseLatency", () => {
  const playedMs = [2000, 3000, 4000];
  const input = {
    startedMs: 1000,
    playedMs,
    baseMs: 10,
    outputMs: 40,
    // The file began at 1000: clicks played at 2, 3 and 4 s, heard 180 ms on.
    sound: knocks(5, [1.18, 2.18, 3.18]),
    error: null,
    inputShiftMs: null,
  };

  // Why this test matters: Bluetooth adds a delay the browser may not know
  // of. What was heard must win over what is reported.
  it("measures the delay of each click and prefers it to a wrong report", () => {
    const result = analyseLatency(input);
    expect(result.heardMs).toHaveLength(3);
    expect(result.measuredMs).toBeCloseTo(180, 0);
    expect(result).toMatchObject({ source: "measured", clicksPlayed: 3 });
  });

  // Why this test matters: the microphone's own lateness is in what was
  // heard; the swings measured it, and it must come off, not go on top.
  it("takes the microphone's own lateness off", () => {
    const corrected = analyseLatency({ ...input, inputShiftMs: -60 });
    expect(corrected.measuredMs).toBeCloseTo(120, 0);
    expect(corrected).toMatchObject({ corrected: true, verified: true });
    expect(analyseLatency(input)).toMatchObject({
      corrected: false,
      verified: false,
    });
  });

  // Why this test matters: a file that starts 150 ms later than it says
  // puts each click into the window of the one before.
  it("does not confirm clicks paired with the one before", () => {
    const late = { ...input, sound: knocks(5, [0.89, 1.89, 2.89]) };
    expect(analyseLatency({ ...late, inputShiftMs: 0 })).toMatchObject({
      plausible: false,
      verified: false,
      usedMs: 50,
    });
  });

  // Why this test matters: with clicks at equal distances a delay of 1100 ms
  // reads as a believable 100 ms. Every delay too long to measure must
  // leave the step unconfirmed, whichever click it meets.
  it.each([
    ...[0, 400, 800].map((delay) => [delay, true] as const),
    ...[850, 950, 1000, 1069, 1100, 1250, 1600, 2130, 3000].map(
      (delay) => [delay, false] as const,
    ),
  ])("a delay of %d ms is confirmed: %s", (delayMs, confirmed) => {
    const clicks = CLICKS_AT_MS.map((at) => at + 1000);
    const result = analyseLatency({
      ...input,
      startedMs: 0,
      playedMs: clicks,
      sound: knocks(
        15,
        clicks.map((at) => (at + delayMs) / 1000),
      ),
      inputShiftMs: 0,
    });
    const exact = Math.abs((result.measuredMs ?? Infinity) - delayMs) < 0.5;
    expect({
      confirmed: result.verified,
      wrongly: result.verified && !exact,
    }).toEqual({ confirmed, wrongly: false });
  });

  it("falls back to the report when nothing was heard", () => {
    // Why this test matters: an earphone held badly is likely; the step
    // must still say something, marked as unconfirmed.
    for (const sound of [null, knocks(5, [])]) {
      expect(analyseLatency({ ...input, sound })).toMatchObject({
        heardMs: [],
        usedMs: 50,
        source: "reported",
        verified: false,
        readable: sound !== null,
      });
    }
  });
});
