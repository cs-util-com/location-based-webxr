import { describe, expect, it } from "vitest";

import { guardRun } from "../run-guard.js";
import { fakeGuardEnv } from "../test-support/fake-guard-env.js";
import { plan } from "../test-support/splat-trainer-fixtures.js";
import type { SplatInputs, SplatInputsRead } from "./recording-reader.js";
import { createRunLog, RUN_LOG_KEY } from "./run-log.js";
import {
  createRunRecorder,
  settingsText,
  withoutNames,
} from "./run-recorder.js";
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

function setup(over: { noWakeLock?: boolean; refuse?: boolean } = {}) {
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
    log,
    now: () => t,
    settings: phoneSettings(PHONE_VALUES),
    battery: () => Promise.resolve("battery 83 %, not charging"),
    guard: (hooks) => guardRun({ ...page.e, ...hooks }),
    hasWakeLock: over.noWakeLock !== true,
  });
  const ended = () =>
    (JSON.parse(items.get(RUN_LOG_KEY) ?? "{}") as { ended?: boolean }).ended;
  return { log, recorder, page, ended, at: (s: number) => (t = s * 1000) };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

function request(over: Partial<TrainRequest["window"]["window"]> = {}) {
  const w = plan(1)[0];
  if (w === undefined) throw new Error("no window");
  return {
    window: { ...w, window: { ...w.window, ...over } },
    attempt: 1,
    timeScale: 1,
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
  it("names the profile and its five values", () => {
    expect(settingsText("phone", phoneSettings(PHONE_VALUES))).toBe(
      "settings: phone; steps 3000, splats 250000, photomb 400, metres 30, photos 100 (more are thinned), time limit 1200 s",
    );
    expect(settingsText("computer", TRAINER_DEFAULTS)).toBe(
      "settings: computer; steps 150 a photo, 4000 to 30000, splats the library's own limit, photomb 700, metres 30, photos 100 (more are split), time limit 1200 s",
    );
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
  });

  it("keeps the words and the library's address", () => {
    const text =
      "The splat trainer library could not be loaded (Failed to fetch https://cdn.example/x/index.js).";
    expect(withoutNames(text, [""])).toBe(text);
  });
});

describe("the recording's lines", () => {
  it("say its size, the time it took and its photos, and never its name", async () => {
    const t = setup();
    const file = new File([new Uint8Array(2048)], SECRET);
    const read = t.recorder.reader(() => {
      expect(t.ended()).toBe(false);
      t.at(12.3);
      return Promise.resolve({ kind: "read", inputs } as SplatInputsRead);
    });
    await expect(read(file, () => {})).resolves.toMatchObject({ kind: "read" });
    expect(t.log.text()).toBe(
      "0:00 reading a zip of 2.0 KB\n0:12 zip read in 12.3 s: 812 photos of 640 x 1496 over 234 m (3 missing, 2 of another size), 900 depth readings",
    );
    expect(t.ended()).toBe(true);
  });

  it("say why it was refused, without the names in it", async () => {
    const t = setup();
    const file = new File(["x"], SECRET);
    const refuse = t.recorder.reader(() =>
      Promise.resolve({
        kind: "refused",
        reason: `The recording ${SECRET} could not be read (private street/, home/).`,
      }),
    );
    await refuse(file, () => {});
    expect(t.log.text()).toContain(
      "recording refused after 0.0 s: The recording [file] could not be read",
    );
    const broken = t.recorder.reader(() =>
      Promise.reject(new Error(`${SECRET} is gone`)),
    );
    await expect(broken(file, () => {})).rejects.toThrow("is gone");
    expect(t.log.text()).toContain("[file] is gone");
    expect(t.log.text()).not.toMatch(/private/);
    expect(t.ended()).toBe(true);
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
      "1:36 stretch 1 finished: 3000 of 3000 steps in 70.0 s, 250000 splats, checked in 6.0 s, held out 19.1 dB, at the camera 24.8 dB",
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
      note({ kind: "prepared", seconds: 5, photo: null });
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
      note({ kind: "prepared", seconds: 1, photo: null });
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
      "stretch 1 lost the graphics card: 900 of 3000 steps, 240000 splats, reason: GPU device lost (unknown): memory",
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
      "stretch 1 failed: 0 of ? steps, ? splats, reason: The photo [file] could not be read.",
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
    expect(t.ended()).toBe(false);
    end("done");
    await settle();
    expect(t.page.held()).toBe(0);
    expect(t.ended()).toBe(true);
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
    expect(t.ended()).toBe(true);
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

  // Why: a page closed or reloaded while it trains did not end its run, and
  // its log must be on offer at the next visit. With the stop question open
  // nothing trains any more, whatever the answer will be.
  it.each([
    ["left", false],
    ["waiting", true],
    ["stopped", true],
  ] as const)(
    "count the run as ended when it ends as %s: %s",
    async (why, by) => {
      const t = setup();
      t.log.begin();
      const end = t.recorder.training();
      end(why);
      await settle();
      expect(t.ended()).toBe(by);
    },
  );
});
