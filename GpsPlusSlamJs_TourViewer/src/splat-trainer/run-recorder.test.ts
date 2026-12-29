import { describe, expect, it } from "vitest";

import { guardRun } from "gps-plus-slam-app-framework/utils/run-guard";
import { fakeGuardEnv } from "gps-plus-slam-app-framework/test-utils/fake-guard-env";
import { plan } from "../test-support/splat-trainer-fixtures.js";
import type { SplatInputs, SplatInputsRead } from "./recording-reader.js";
import { createRunLog } from "./run-log.js";
import {
  createRunRecorder,
  settingsText,
  withoutNames,
} from "./run-recorder.js";
import { sharperSettings } from "./sharper-settings.js";
import type {
  RunNote,
  TrainerAdapter,
  TrainRequest,
  TrainStage,
  WindowTrainResult,
} from "./trainer-adapter.js";
import {
  PHONE_VALUES,
  phoneSettings,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";

/**
 * Why these tests matter: one trial on a phone has to answer how fast it
 * trained, whether it slowed down, what stopped it and what came out,
 * without a second trial; and the text is sent on to other people, so a
 * file, photo or folder name in it (which can name a place) must not get
 * through on any path, the error messages above all.
 */

const SECRET = "a private walk.zip";
const ENTRY = "a private walk/images/photo 1.jpg";

const inputs = {
  captures: [{ entry: ENTRY }],
  census: {
    frames: 812,
    skippedFrames: 3,
    otherSizeFrames: 2,
    pathM: 234.4,
    frameWidth: 640,
    frameHeight: 1496,
    depthSamples: 900,
  },
} as unknown as SplatInputs;

const PHONE = {
  first: phoneSettings(PHONE_VALUES),
  sharper: sharperSettings("phone", phoneSettings(PHONE_VALUES)),
};
const COMPUTER = {
  first: TRAINER_DEFAULTS,
  sharper: sharperSettings("computer", TRAINER_DEFAULTS),
};

function setup(
  over: { search?: string; noWakeLock?: boolean; refuse?: boolean } = {},
) {
  let t = 0;
  const items = new Map<string, string>();
  const log = createRunLog({
    storage: {
      getItem: (k) => items.get(k) ?? null,
      setItem: (k, v) => void items.set(k, v),
    },
    now: () => t,
  });
  const page = fakeGuardEnv({
    ...(over.noWakeLock === true ? { noApi: true } : {}),
    ...(over.refuse === true ? { refuse: true } : {}),
  });
  const recorder = createRunRecorder({
    date: () => new Date(2026, 0, 2, 13, 4, t / 1000),
    search:
      over.search ??
      "?trainer=phone&steps=500&photos=my%20photo%2Ejpg&positions=exact",
    log,
    now: () => t,
    settings: PHONE,
    battery: () => Promise.resolve("battery 83 %, not charging"),
    guard: (hooks) => guardRun({ ...page.e, ...hooks }),
    hasWakeLock: over.noWakeLock !== true,
  });
  return { log, recorder, page, at: (s: number) => (t = s * 1000) };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

function request(over: Partial<TrainRequest["window"]["window"]> = {}) {
  const w = plan(1)[0];
  if (w === undefined) throw new Error("no window");
  return {
    window: { ...w, window: { ...w.window, ...over } },
    attempt: 1,
    timeScale: 1,
    version: "first" as const,
    stepGain: 1,
    inputs,
    recording: new Blob(),
  } satisfies TrainRequest;
}

const FINISHED: WindowTrainResult = {
  outcome: "finished",
  metrics: { atCameraDb: 24.81, heldOutDb: 19.14, photosUsed: 100 },
  trainingS: 270,
  ply: null,
};

type Script = (
  note: (n: RunNote) => void,
  stage: (s: TrainStage) => void,
) => WindowTrainResult | Promise<WindowTrainResult>;

function train(
  t: ReturnType<typeof setup>,
  script: Script,
  req: TrainRequest = request(),
) {
  const inner = {
    kind: "gpu",
    trainWindow: (_r, events) =>
      Promise.resolve(
        script(
          (n) => events.onNote?.(n),
          (stage) =>
            events.onProgress({
              stage,
              fraction: 0,
              secondsLeft: null,
              previewEveryS: null,
            }),
        ),
      ),
  } as Partial<TrainerAdapter> as TrainerAdapter;
  return t.recorder
    .trainer(inner)
    .trainWindow(
      req,
      { onProgress: () => {}, onPreview: () => {} },
      new AbortController().signal,
    );
}

const steps = (done: number): RunNote => ({
  kind: "steps",
  done,
  planned: 3000,
  splats: 240_000,
});

describe("settingsText", () => {
  it("names the profile, its five values and a sharper version's steps", () => {
    expect(settingsText("phone", PHONE)).toBe(
      "settings: phone; steps 3000, sharper 8000, splats 250000, photomb 400, metres 90, photos 300 (more are thinned), time limit 1200 s",
    );
    expect(settingsText("computer", COMPUTER)).toBe(
      "settings: computer; steps 3000, sharper 150 a photo, 8000 to 30000, splats the library's own limit, photomb 700, metres 90, photos 300 (more are thinned), time limit 1200 s",
    );
  });
});

// Why: which try gave the splat, and with how many photos, is told by the log
// alone.
it("says that a try has less memory, and with how many photos", async () => {
  const t = setup();
  await train(t, () => FINISHED, {
    ...request({ train: Array.from({ length: 300 }, (_, i) => i) }),
    attempt: 2,
    lessMemory: true,
  });
  expect(t.log.text()).toContain(
    "stretch 1, try 2 with less memory: 30 m, 150 photos to train on, 1 held out, 150 left out;",
  );
});

// Why: how far the sharpness can be trusted depends on how many held-out
// photos it was measured on.
it("counts the held-out photos a try with fewer photos really checks on", async () => {
  const t = setup();
  await train(t, () => FINISHED, {
    ...request({
      train: Array.from({ length: 300 }, (_, i) => i),
      holdouts: Array.from({ length: 43 }, (_, i) => 300 + i),
    }),
    attempt: 2,
    lessMemory: true,
  });
  expect(t.log.text()).toContain("150 photos to train on, 21 held out,");
});

describe("a sharper version's lines", () => {
  // Why: both versions of a stretch stand in one log, and only the lines tell
  // which of them ran out of time, and what it was given.
  it("are told from the first one's, with its own time limit", async () => {
    const t = setup();
    await train(t, () => FINISHED, {
      ...request(),
      version: "sharper",
      stepGain: 8000 / 3000,
    });
    expect(t.log.text()).toContain("stretch 1 sharper, try 1:");
    expect(t.log.text()).toContain("time limit 3200 s");
    expect(t.log.text()).toContain("stretch 1 sharper finished:");
  });
});

describe("withoutNames", () => {
  it("takes out the given names and whatever looks like a file or a path", () => {
    expect(withoutNames(`${ENTRY} is damaged`, [ENTRY])).toBe(
      "[file] is damaged",
    );
    expect(withoutNames('no "frame-000012.jpg" (rec/images/x)', [])).toBe(
      'no "[file]" ([file])',
    );
    expect(withoutNames("walk.zip, then frame.JPEG", [])).toBe(
      "[file], then [file]",
    );
    // A folder's name can hold spaces; in quotes, the name is all of it.
    expect(
      withoutNames('Action file "my street 5/actions/1.json" (12 bytes)', []),
    ).toBe('Action file "[file]" (12 bytes)');
  });

  it("keeps the words and the library's address", () => {
    const text =
      "The splat trainer library could not be loaded (Failed to fetch https://cdn.example/x/index.js).";
    expect(withoutNames(text, [""])).toBe(text);
  });
});

describe("the recording's lines", () => {
  // Unrelated query data and invalid switch values can identify a place.
  it("keeps free text and addresses out of the switches", async () => {
    const t = setup({
      search:
        "?place=private&steps=private&photos=https%3A%2F%2Fexample.invalid%2Fa.jpg&metres=50",
    });
    await t.recorder.reader(() =>
      Promise.resolve({ kind: "read", inputs } as SplatInputsRead),
    )(new File(["x"], SECRET), () => {});
    expect(t.log.text().split("\n")[1]).toBe(
      "0:00 switches: ?steps=[redacted]&photos=[file]&metres=50",
    );
  });

  // The header identifies a trial even after the page starts another one.
  it("dates each read in local time and removes encoded photo names from switches", async () => {
    const t = setup();
    t.log.fact("device");
    const read = t.recorder.reader(() =>
      Promise.resolve({ kind: "read", inputs } as SplatInputsRead),
    );
    for (const second of [10, 25]) {
      t.at(second);
      await read(new File(["x"], SECRET), () => {});
      const lines = t.log.text().split("\n");
      expect(lines[0]).toMatch(
        new RegExp(
          `^0:00 started: .*Jan 02 2026 13:04:${String(second)} GMT[+-][0-9]{4}`,
        ),
      );
      expect(lines[1]).toBe(
        "0:00 switches: ?trainer=phone&steps=500&photos=[file]&positions=exact",
      );
      expect(lines[2]).toBe("0:00 device");
    }
  });

  it("say its size, the time it took and its photos, and never its name", async () => {
    const t = setup();
    const file = new File([new Uint8Array(2048)], SECRET);
    const read = t.recorder.reader(() => {
      t.at(12.3);
      return Promise.resolve({ kind: "read", inputs } as SplatInputsRead);
    });
    await expect(read(file, () => {})).resolves.toMatchObject({ kind: "read" });
    // The two run headers precede the complete reading report.
    expect(t.log.text().split("\n").slice(2).join("\n")).toBe(
      "0:00 reading a zip of 2.0 KB\n0:12 zip read in 12.3 s: 812 photos of 640 x 1496 over 234 m (3 missing, 2 of another size), 900 depth readings",
    );
  });

  it("say why it was refused, without the names in it", async () => {
    const t = setup();
    const file = new File(["x"], SECRET);
    const refuse = t.recorder.reader(() =>
      Promise.resolve({
        kind: "refused",
        reason:
          "This zip holds more than one recording (private street/, home/). Give the trainer one recording at a time.",
      }),
    );
    await refuse(file, () => {});
    expect(t.log.text()).toContain(
      "recording refused after 0.0 s: This zip holds more than one recording",
    );
    expect(t.log.text()).not.toContain("home");
    const broken = t.recorder.reader(() =>
      Promise.reject(new Error(`${SECRET} is gone`)),
    );
    await expect(broken(file, () => {})).rejects.toThrow("is gone");
    expect(t.log.text()).toContain("[file] is gone");
    expect(t.log.text()).not.toMatch(/private/);
  });

  // Why: a damaged zip and one too large to unpack in memory end in the same
  // sentence; only what stands in its brackets tells them apart.
  it("keep the reason a zip could not be read, without the names in it", async () => {
    const t = setup();
    const refuse = t.recorder.reader(() =>
      Promise.resolve({
        kind: "refused",
        reason: `The recording could not be read (Array buffer allocation failed at "${ENTRY}" of ${SECRET}).`,
      }),
    );
    await refuse(new File(["x"], SECRET), () => {});
    expect(t.log.text()).toContain(
      'The recording could not be read (Array buffer allocation failed at "[file]" of [file]).',
    );
    expect(t.log.text()).not.toMatch(/private/);
  });

  it("say how many stretches there are and how many photos were left out", () => {
    const t = setup();
    const planned = plan(3).map((p) => ({
      ...p,
      window: { ...p.window, leftOut: 87 },
    }));
    expect(t.recorder.planner(() => planned)({ captures: [] })).toBe(planned);
    expect(t.log.text()).toContain(
      "stretches planned: 3, photos left out of training: 261",
    );
  });

  // Why: the page refuses the recording with the planner's words, so the
  // error must still reach it; without a line the log would end at the read.
  it("say why the stretches could not be planned, and pass the error on", () => {
    const t = setup();
    const broken = t.recorder.planner(() => {
      throw new RangeError("maxFrames must be at least 40");
    });
    expect(() => broken({ captures: [] })).toThrow("at least 40");
    expect(t.log.text()).toContain(
      "planning the stretches failed: maxFrames must be at least 40",
    );
  });
});

describe("a stretch's lines", () => {
  it("hold its photos, its times, its speed and its result", async () => {
    const t = setup();
    const r = await train(
      t,
      (note, stage) => {
        t.at(1);
        note({ kind: "photos-read", seconds: 0.4 });
        note({ kind: "library", seconds: 2.9 });
        note({ kind: "seeds", seconds: 3.1, count: 41_200 });
        stage("preparing");
        t.at(20);
        note({
          kind: "prepared",
          seconds: 10.8,
          photo: { width: 411, height: 960 },
          splats: 123_600,
        });
        stage("training");
        t.at(50);
        note(steps(360));
        t.at(80);
        note(steps(600));
        t.at(90);
        note({
          kind: "trained",
          seconds: 70,
          done: 3000,
          planned: 3000,
          splats: 250_000,
        });
        stage("checking");
        t.at(96);
        return FINISHED;
      },
      request({ leftOut: 87 }),
    );
    expect(r).toBe(FINISHED);
    expect(t.log.text().split("\n")).toEqual([
      "0:00 stretch 1, try 1: 30 m, 4 photos to train on, 1 held out, 87 left out; time limit 1200 s",
      "0:00 stretch 1: photos read 0.4 s, library loaded 2.9 s, 41200 seeds 3.1 s, graphics card prepared 10.8 s, photos trained at 411 x 960",
      "0:50 stretch 1: 3000 of 3000 steps after 70 s, 250000 splats; steps a second each half minute: 12.0 8.0 240.0",
      "1:36 stretch 1 finished: 3000 of 3000 steps in 70.0 s, 123600 splats at the start and 250000 at the end, checked in 6.0 s, held out 19.1 dB, at the camera 24.8 dB",
    ]);
  });

  // Why: a tab killed for memory leaves the log as it is at that moment;
  // the stage it was in and the last step are what tells memory from heat.
  it("say at every moment what is under way and the last step", async () => {
    const t = setup();
    await train(t, (note, stage) => {
      note({ kind: "library", seconds: 2 });
      stage("preparing");
      expect(t.log.text()).toContain(
        "stretch 1: library loaded 2.0 s, now preparing the graphics card",
      );
      note({ kind: "prepared", seconds: 5, photo: null, splats: null });
      stage("training");
      // The line keeps the time it began at, so it says itself how long
      // it had trained when nothing came any more.
      t.at(7);
      note(steps(12));
      expect(t.log.text()).toContain("now training");
      expect(t.log.text()).toContain(
        "12 of 3000 steps after 7 s, 240000 splats",
      );
      return FINISHED;
    });
  });

  it("say how long a figure covers when reports stayed away", async () => {
    const t = setup();
    await train(t, (note) => {
      note({ kind: "prepared", seconds: 1, photo: null, splats: null });
      t.at(300);
      note(steps(600));
      return FINISHED;
    });
    expect(t.log.text()).toContain("each half minute: 2.0 over 300 s");
  });

  it("say why the graphics card was lost, and at which step", async () => {
    const t = setup();
    await train(t, (note) => {
      note(steps(900));
      note({ kind: "gpu-lost", reason: "GPU device lost (unknown): memory" });
      return { outcome: "gpu-lost", metrics: null, trainingS: 9, ply: null };
    });
    expect(t.log.text()).toContain(
      "stretch 1 lost the graphics card: 900 of 3000 steps, ? splats at the start and 240000 at the end, reason: GPU device lost (unknown): memory",
    );
  });

  // Why: a card out of memory often reports it and trains on with broken
  // pictures; without the report the poor result has no reason.
  it("say what the graphics card reported while it went on", async () => {
    const t = setup();
    await train(t, (note) => {
      note({ kind: "gpu-error", reason: "GPUOutOfMemoryError: a/b.wgsl" });
      return FINISHED;
    });
    expect(t.log.text()).toContain(
      "stretch 1: the graphics card reported an error: GPUOutOfMemoryError: [file]\n",
    );
  });

  // Why: the card's first error can be another one than the missing memory
  // behind it, and only the log comes back from somebody's phone: it must
  // name the cause the page names.
  it("say that the memory ran out, next to another reason", async () => {
    const t = setup();
    await train(t, () => ({
      outcome: "failed",
      metrics: null,
      trainingS: 1,
      ply: null,
      detail: "Buffer is invalid",
      memoryRanOut: true,
    }));
    expect(t.log.text()).toContain(
      "at the end, memory ran out, reason: Buffer is invalid",
    );
  });

  it("say why it failed, without the photo's name, also when the trainer throws", async () => {
    const t = setup();
    await train(t, () => ({
      outcome: "failed",
      metrics: null,
      trainingS: 1,
      ply: null,
      detail: `The photo ${ENTRY} could not be read.`,
    }));
    expect(t.log.text()).toContain(
      "stretch 1 failed: 0 of ? steps, ? splats at the start and ? at the end, reason: The photo [file] could not be read.",
    );
    await expect(
      train(t, () => Promise.reject(new Error(`no ${ENTRY}`))),
    ).rejects.toThrow();
    expect(t.log.text()).toContain("reason: no [file]");
    expect(t.log.text()).not.toMatch(/private/);
  });
});

describe("the training's lines", () => {
  it("say the battery at both ends, the wake lock and that the page stayed", async () => {
    const t = setup();
    t.log.begin();
    const end = t.recorder.training();
    await settle();
    end("done");
    await settle();
    expect(t.page.held()).toBe(0);
    const text = t.log.text();
    expect(text).toContain("battery 83 %, not charging at the start");
    expect(text).toContain("wake lock held\n");
    expect(text).toContain(
      "training ended: every stretch is through; page hidden while training: no; wake lock held at the end: yes",
    );
    expect(text).toContain("battery 83 %, not charging at the end");
  });

  it("say that the page was hidden and lost the lock", async () => {
    const t = setup();
    t.log.begin();
    const end = t.recorder.training();
    await settle();
    t.page.flip("hidden");
    end("stopped");
    expect(t.log.text()).toMatch(
      /wake lock let go by the browser\n.*page hidden\n.*stopped by hand; page hidden while training: yes; wake lock held at the end: no/,
    );
  });

  it.each([
    [{ noWakeLock: true }, "this browser has no wake lock"],
    [{ refuse: true }, "screen wake lock refused: NotAllowedError"],
  ])("say when there is no lock, and go on: %o", async (over, words) => {
    const t = setup(over);
    const end = t.recorder.training();
    await settle();
    expect(t.log.text()).toContain(words);
    end("done");
    expect(t.log.text()).toContain("wake lock held at the end: no");
  });
});

/** Why: packing and writing the file is the last step that can run out of
 *  memory; a tab that dies there must leave a log that says so. */
describe("the save's lines", () => {
  it("say that it began, the size of the file, and that it was saved", () => {
    const t = setup();
    t.recorder.saving({ kind: "started" });
    expect(t.log.text()).toBe("0:00 saving begins");
    t.at(2);
    t.recorder.saving({ kind: "packed", bytes: 3 * 1024 * 1024 });
    t.recorder.saving({ kind: "saved" });
    expect(t.log.text().split("\n").slice(1)).toEqual([
      "0:02 the file to save is 3.0 MB",
      "0:02 saved, 3.0 MB",
    ]);
  });

  it("say why it failed, without the names in it, and that it was cancelled", () => {
    const t = setup();
    t.recorder.saving({ kind: "started" });
    t.recorder.saving({
      kind: "failed",
      message: "no room for my walk-splat.zip",
      names: ["my walk-splat.zip"],
    });
    expect(t.log.text()).toContain(
      "saving failed before the file was made: no room for [file]",
    );
    t.recorder.saving({ kind: "started" });
    t.recorder.saving({ kind: "packed", bytes: 2048 });
    t.recorder.saving({ kind: "saved", download: true });
    expect(t.log.text()).toContain("download started, 2.0 KB");
    t.recorder.saving({ kind: "failed", message: "disk full", names: [] });
    expect(t.log.text()).toContain("saving failed, 2.0 KB: disk full");
    t.recorder.saving({ kind: "cancelled" });
    expect(t.log.text()).toContain("saving cancelled");
  });
});

/**
 * Why these tests matter: whether corrected positions help is judged from
 * splats and their logs. A log that does not say which positions a splat was
 * trained on, and why, makes the comparison worthless.
 */
describe("the line about the photos' positions", () => {
  const said = async (...notes: RunNote[]) => {
    const t = setup();
    await train(
      t,
      (note, stage) => {
        stage("lining-up");
        for (const n of notes) note(n);
        return FINISHED;
      },
      { ...request(), version: "sharper" },
    );
    return t.log.text();
  };
  const report = {
    webAssembly: true,
    seconds: { reading: 3, points: 30.04, matching: 9, solving: 4, placing: 1 },
    pull: { cm: 1, degrees: 0.1 },
    keptPoints: {
      observations: 9,
      recorded: { median: 2, p90: 3 },
      corrected: { median: 1, p90: 2 },
    },
    steps: {
      cm: { median: 0.52, p90: 1.2, largest: 6 },
      degrees: { median: 0.05, p90: 0.21, largest: 0.4 },
    },
  };

  it("says that they were corrected, how, and by how much", async () => {
    expect(
      await said({
        kind: "lined-up",
        used: true,
        why: null,
        seconds: 47.3,
        photos: 343,
        carried: 5,
        heldOutLeft: 2,
        report,
        lens: { fx: 500, fy: 501, cx: 205.2, cy: 479.6, k: 0.0512, k2: -0.02 },
      }),
    ).toContain(
      "stretch 1 sharper: positions corrected in 47.3 s: 338 of 343 photos linked, 5 carried along, 2 of them held out and not checked on; WebAssembly yes; reading 3.0 s, points 30.0 s, matching 9.0 s, solving 4.0 s, placing 1.0 s; neighbours moved by 0.5 cm and 0.05 degrees in the middle, 1.2 cm and 0.21 degrees at nine in ten, 6.0 cm and 0.40 degrees at most; lens fx 500.0, fy 501.0, cx 205.2, cy 479.6, k 0.0512, k2 -0.0200",
    );
  });

  it("says why they were not, without a file's name", async () => {
    const text = await said(
      {
        kind: "lined-up",
        used: false,
        why: `failed (${ENTRY} did not decode)`,
        seconds: 2,
        photos: 343,
        carried: 0,
        heldOutLeft: 0,
        report: { ...report, webAssembly: false, steps: null },
        lens: null,
      },
      { kind: "positions-dropped", reason: "photos in another form" },
    );
    expect(text).toContain(
      "positions not corrected, trained on the recorded ones, after 2.0 s: failed ([file] did not decode); WebAssembly no; reading",
    );
    expect(text).not.toContain("neighbours");
    expect(text).toContain(
      "corrected positions let go of, trained on the recorded ones: photos in another form",
    );
    expect(text).not.toMatch(/private/);
  });
});
