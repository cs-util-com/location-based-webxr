import { describe, expect, it, vi } from "vitest";
import { pinholeFromProjection } from "gps-plus-slam-app-framework/utils/pinhole-from-projection";

import {
  sceneDepthSample,
  sceneProjection,
  sceneWalk,
} from "../checks/splat-scene/splat-scene.js";
import { splatCamera, type WindowJob } from "../splat-trainer/splat-inputs.js";
import { liveSwitches } from "./live-switches.js";
import {
  createLiveTrainer,
  type FromLive,
  type ToLive,
} from "./live-trainer.js";
import { FINISH_STEPS, RUN_STEPS } from "./run-plan.js";
import type { GpuContext } from "./splat-js/context.js";
import type { GSTrainer, TrainerOptions } from "./splat-js/trainer.js";

const [WIDTH, HEIGHT] = [48, 80];
const P = sceneProjection(WIDTH, HEIGHT);
const poses = sceneWalk("straight", 10);

const job = (steps: number, depth = true): WindowJob => ({
  photos: poses.map((pose, i) => ({
    ...{ name: `f${String(i)}`, entry: "", train: i !== 5, pose },
    camera: splatCamera(
      `f${String(i)}`,
      pose,
      pinholeFromProjection(P, WIDTH, HEIGHT),
      WIDTH,
      HEIGHT,
    ),
    depth: depth && i !== 5 ? [sceneDepthSample(pose, P, 12, i * 500)] : [],
    shell: i === 0,
  })),
  evalFrames: ["f5"],
  ...{ maxIters: steps, deadlineMs: 1, prepareCapMs: 1, keepM: 30 },
  trainPositions: poses.map((p) => p.position),
  ...{ seedVoxelM: 0.05, shellVoxelM: 1, shellDistanceM: 40, shellGridPx: 16 },
  etaMinIterations: 1,
});

/** The trainer with nothing behind it: it counts and remembers. */
function bed() {
  const said: FromLive[] = [];
  const did: string[] = [];
  /** Steps at which splats were added; each asked for adds one here. */
  const added: number[] = [];
  const setups: { opts: TrainerOptions; n: number; excluded: number[] }[] = [];
  let model = { data: new Float32Array(16), n: 1 };
  const fake = {
    ...{ iter: 0, n: 1, horizon: 0, pixelsSeen: 0, lastRefine: 0, shDeg: 3 },
    ...{ entriesCap: 1, dilate: 0.1, excluded: new Set<number>() },
    opts: {} as TrainerOptions,
    setup(m: typeof model) {
      model = m;
      this.horizon = this.opts.maxIters;
      setups.push({ opts: this.opts, n: m.n, excluded: [] });
    },
    stepOnce() {
      if (this.iter === 0) did.push("first step");
      this.iter++;
    },
    refine() {
      added.push(this.iter);
      return Promise.resolve({ moved: 0, grown: 1 });
    },
    evalCamPsnr: (i: number) => Promise.resolve(i === 5 ? 20 : 25),
    readGaussians: () =>
      Promise.resolve({
        data: model.data.slice(),
        n: model.n,
        sh: null,
        shK: 0,
      }),
    dispose() {},
  };
  let cardSays: (event: { readonly error: Error }) => void = () => {};
  const gpu: GpuContext = {
    lost: false,
    device: {
      queue: { onSubmittedWorkDone: () => Promise.resolve() },
      addEventListener: (_, listener) => (cardSays = listener),
    },
    dispose() {},
  };
  let heard: () => void = () => {};
  const hear = createLiveTrainer(
    (m) => {
      said.push(m);
      if (m.type === "splat") {
        did.push(`splat ${String(m.step)}`);
        queueMicrotask(() => hear({ type: "shown" }));
      }
      heard();
    },
    {
      createGpu: () => Promise.resolve(gpu),
      createTrainer: (opts) => {
        fake.opts = opts;
        fake.shDeg = opts.shDeg;
        return Promise.resolve(fake as unknown as GSTrainer);
      },
      decode: (_, sizeOf) => {
        const size = sizeOf(WIDTH, HEIGHT);
        const data = new Uint8ClampedArray(size.width * size.height * 4);
        return Promise.resolve({ ...size, data: data.fill(200) });
      },
      now: () => performance.now(),
      breathe: () => Promise.resolve(),
    },
  );
  /** The next message of `type` after those already waited for. */
  const until = async (type: FromLive["type"], nth = 1): Promise<FromLive> => {
    for (;;) {
      const found = said.filter((m) => m.type === type)[nth - 1];
      if (found !== undefined) return found;
      if (said.some((m) => m.type === "failed")) {
        throw new Error(JSON.stringify(said.at(-1)));
      }
      await new Promise<void>((resolve) => (heard = resolve));
    }
  };
  const open = (
    search = "",
    steps = 1200,
    depth = true,
    trainAll = false,
  ): void => {
    const plain = job(steps, depth);
    const photos = plain.photos.map((p) => ({ ...p, train: true }));
    hear({
      type: "open",
      setup: { switches: liveSwitches(search), maxSplats: 250_000 },
      job: trainAll ? { ...plain, photos } : plain,
      photos: poses.map(() => new Blob()),
    } satisfies ToLive);
  };
  const cardError = (error: Error): void => cardSays({ error });
  return { said, did, added, setups, hear, until, open, fake, gpu, cardError };
}

describe("createLiveTrainer", () => {
  // Why this test matters: the start splats are what the person sees while the
  // card is still busy; shown after the first step they would be worth nothing.
  it("shows the start splats before a step is made, then the growing splat", async () => {
    const b = bed();
    b.hear({ type: "warm", setup: { switches: liveSwitches("") } });
    await b.until("note");
    b.did.length = 0;
    b.open();
    const end = await b.until("ended");
    expect(b.did.slice(0, 2)).toEqual(["splat 0", "first step"]);
    expect(b.did.filter((d) => d.startsWith("splat"))).toHaveLength(2);
    expect(end).toMatchObject({
      result: { step: 1200, heldOutDb: 20, atCameraDb: 25 },
    });
  });

  /** Lets the run go on until `ready`, without ending it. */
  const reach = async (ready: () => boolean) => {
    for (let i = 0; i < 200_000 && !ready(); i++) await Promise.resolve();
    if (!ready()) throw new Error("never came there");
  };
  const turns = async (n = 500) => {
    for (let i = 0; i < n; i++) await Promise.resolve();
  };

  // Why this test matters: everything in the run hangs on its planned length.
  // Splats added at its very end would leave it in its worst moment, and one
  // shown right after an adding looks broken.
  it("trains the whole plan, and shows and ends nothing right after splats were added", async () => {
    const b = bed();
    b.open("", RUN_STEPS);
    expect(await b.until("ended")).toMatchObject({
      result: { step: RUN_STEPS },
    });
    expect(b.fake.horizon).toBe(RUN_STEPS);
    expect(b.setups[1]?.opts).toMatchObject({
      ...{ shDeg: 3, halfUntil: 9000, stepSizes: { until: 15000 } },
    });
    // Every 2,500 steps, at the end of the batch that gets there. How long a
    // batch is hangs on the clock, but it never has more than 32 steps.
    const gaps = b.added.map((s, i) => s - (b.added[i - 1] ?? 0));
    expect(gaps).toHaveLength(5);
    expect(gaps.filter((g) => g < 2500 || g >= 2532)).toEqual([]);
    const shown = [
      ...b.said.flatMap((m) => (m.type === "splat" ? [m.step] : [])),
      RUN_STEPS,
    ];
    for (const from of b.added)
      expect(shown.filter((s) => s >= from && s < from + 300)).toEqual([]);
    // A plan of another length would have an adding 200 steps before its end.
    const short = bed();
    short.open("", 5200);
    await short.until("ended");
    expect(short.added).toHaveLength(1);
  });

  // Why this test matters: "Pause" holds however long, also when a finger
  // turns the view meanwhile and lets go; and the run then ends as planned.
  it("holds while it is paused, whatever the finger does, and goes on", async () => {
    const b = bed();
    b.open("", 2000);
    await reach(() => b.fake.iter > 300);
    b.hear({ type: "pause", paused: true });
    await turns();
    const held = b.fake.iter;
    b.hear({ type: "moving", moving: true });
    b.hear({ type: "moving", moving: false });
    await turns();
    expect(b.fake.iter).toBe(held);
    b.hear({ type: "pause", paused: false });
    expect(await b.until("ended")).toMatchObject({ result: { step: 2000 } });
  });

  // Why this test matters: the finish must be short, must end the run for good
  // with a score, and may not add splats, which would spoil the picture just
  // before it is saved.
  it("ends with a short finish after Good enough, without adding splats", async () => {
    const b = bed();
    b.open("", RUN_STEPS);
    await reach(() => b.fake.iter > 2300);
    b.hear({ type: "pause", paused: true });
    await turns();
    const held = b.fake.iter;
    expect(held).toBeLessThan(2500);
    b.hear({ type: "finish" });
    expect(await b.until("ended")).toMatchObject({
      result: { step: held + FINISH_STEPS, heldOutDb: 20 },
    });
    expect(b.added).toEqual([]);
    expect(b.said.filter((m) => m.type === "step").at(-1)).toMatchObject({
      ...{ from: held, until: held + FINISH_STEPS },
    });
  });

  // Why this test matters: past its plan every step size is at its end; a
  // finish that went on would only cost time.
  it("does not finish past the end of the plan", async () => {
    const b = bed();
    b.open("", 1000);
    await reach(() => b.fake.iter > 850);
    b.hear({ type: "pause", paused: true });
    await turns();
    b.hear({ type: "finish" });
    expect(await b.until("ended")).toMatchObject({ result: { step: 1000 } });
  });

  // Why this test matters: a fast card would end its run within the seven and
  // a half minutes of the AR measurement, and the later parts would have
  // measured no training.
  it("goes on past the plan for the AR measurement until it is ended", async () => {
    const b = bed();
    b.open("?beside=ar", 600);
    await reach(() => b.fake.iter > 2000);
    expect(b.said.some((m) => m.type === "ended")).toBe(false);
    b.hear({ type: "pause", paused: true });
    await turns();
    const held = b.fake.iter;
    b.hear({ type: "finish" });
    expect(await b.until("ended")).toMatchObject({
      result: { step: held + FINISH_STEPS },
    });
  });

  // Why this test matters: a switch that does nothing would clear the part it
  // names of a fault it has.
  it("gives each switch its effect", async () => {
    const optionsFor = async (search: string) => {
      const b = bed();
      b.open(search);
      await b.until("ended");
      return b.setups[1];
    };
    const on = await optionsFor("");
    expect(on?.opts).toMatchObject({
      ...{ shDeg: 3, halfUntil: 720 },
      stepSizes: { until: 1200, scale: [4, 1], turn: [4, 1], opacity: [2, 1] },
    });
    expect((await optionsFor("?small=0"))?.opts.halfUntil).toBeUndefined();
    expect((await optionsFor("?steps=0"))?.opts.stepSizes).toBeUndefined();
    expect((await optionsFor("?discs=0"))?.n).not.toBe(on?.n);
    expect(on?.opts.blobRatio).toBe(5);
    expect((await optionsFor("?round=0"))?.opts.blobRatio).toBeUndefined();
  });

  // Why this test matters: cut away, the far background leaves holes in the
  // windows and the sky, and only the splat's file shows it.
  it("keeps the far background in the splat unless told to cut it", async () => {
    const splatsWith = async (search: string): Promise<number> => {
      const b = bed();
      b.open(search);
      const end = await b.until("ended");
      return end.type === "ended" ? end.result.splats : 0;
    };
    const cut = await splatsWith("?far=0");
    expect(cut).toBeGreaterThan(0);
    expect(await splatsWith("")).toBeGreaterThan(cut);
  });

  // Why this test matters: scored in the part without training, a run would
  // load the card that is meant to be idle; and "Pause" at the very end is a
  // pause too.
  it.each([
    [
      { type: "pace", share: 0 },
      { type: "pace", share: 1 },
    ],
    [
      { type: "pause", paused: true },
      { type: "pause", paused: false },
    ],
  ] as const)("does not score while it is held by %o", async (hold, go) => {
    const b = bed();
    let scored = 0;
    b.fake.evalCamPsnr = () => {
      scored++;
      if (scored === 1) b.hear(hold);
      return Promise.resolve(20);
    };
    b.open();
    while (scored === 0) await new Promise((resolve) => setTimeout(resolve));
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(scored).toBe(1);
    b.hear(go);
    await b.until("ended");
    expect(scored).toBeGreaterThan(1);
  });

  // Why this test matters: outdoors a phone may measure no depth at all, and
  // the walk must train as it does today.
  it("starts as the library does where no photo has depth", async () => {
    const b = bed();
    b.open("", 600, false);
    await b.until("ended");
    expect(
      b.said.some((m) => m.type === "note" && /round ones/.test(m.text)),
    ).toBe(true);
  });

  // Why this test matters: the card reports a buffer it could not make beside
  // the run. Unheard, thousands of steps train nothing and look like training.
  it("ends the run when the card says that memory ran out", async () => {
    const b = bed();
    b.open();
    await b.until("ended");
    b.cardError(new Error("a shader was unhappy"));
    expect(b.said.some((m) => m.type === "failed")).toBe(false);
    class GPUOutOfMemoryError extends Error {}
    b.cardError(new GPUOutOfMemoryError("createBuffer failed"));
    expect(b.said.at(-1)).toMatchObject({ type: "failed" });
    expect(JSON.stringify(b.said.at(-1))).toMatch(/memory/i);
  });

  // Why this test matters: the card can be gone before anyone listens for it.
  // Unheard, the page waits for a first step that never comes.
  it("ends the run when the card was lost before it was handed over", async () => {
    const b = bed();
    b.gpu.lost = true;
    b.hear({ type: "warm", setup: { switches: liveSwitches("") } });
    await new Promise((resolve) => setTimeout(resolve));
    expect(b.said.filter((m) => m.type === "failed")).toEqual([
      {
        type: "failed",
        say: expect.stringMatching(/graphics card stopped/) as string,
        card: true,
      },
    ]);
  });

  // Why this test matters: of a walk of several pieces, one that cannot be
  // trained is given up. A browser without a card is no piece's fault, and
  // taken for one it would cost every piece.
  it("tells a browser without a card from a piece that failed", async () => {
    const said: FromLive[] = [];
    const data = new Uint8ClampedArray(4);
    const hear = createLiveTrainer((m) => said.push(m), {
      createGpu: () => Promise.reject(new Error("no device")),
      createTrainer: () => Promise.reject(new Error("no device")),
      decode: () => Promise.resolve({ width: 1, height: 1, data }),
      now: () => 0,
      breathe: () => Promise.resolve(),
    });
    hear({
      type: "open",
      setup: { switches: liveSwitches("") },
      ...{ job: job(10), photos: [new Blob()] },
    });
    await vi.waitFor(() =>
      expect(said.at(-1)).toMatchObject({ type: "failed", card: true }),
    );
  });

  // Why this test matters: a card that drops the work counts no error at all,
  // which reads as an endlessly good score. An untrained splat would be called
  // ready and saved.
  it("fails instead of ending without a real score", async () => {
    for (const broken of [
      { held: Infinity, trained: Infinity },
      { held: NaN, trained: 25 },
      { held: 20, trained: Infinity },
    ]) {
      const b = bed();
      b.fake.evalCamPsnr = (i) =>
        Promise.resolve(i === 5 ? broken.held : broken.trained);
      b.open();
      await b.until("failed");
      await new Promise((resolve) => setTimeout(resolve));
      expect(b.said.some((m) => m.type === "ended")).toBe(false);
      expect(b.said.at(-1)).toMatchObject({
        say: expect.stringMatching(/graphics card/) as string,
      });
    }
  });

  // Why this test matters: a short walk may hold no photo out, and that is no
  // failure of the card.
  it("ends without a held-out score where no photo is held out", async () => {
    const b = bed();
    b.open("", 1200, true, true);
    expect(await b.until("ended")).toMatchObject({
      result: { heldOutDb: null, atCameraDb: 24.5 },
    });
  });

  // Why this test matters: a run that dies without a word leaves the person in
  // front of a line that never moves.
  it("says why when a photo cannot be decoded", async () => {
    const said: FromLive[] = [];
    const hear = createLiveTrainer((m) => said.push(m), {
      createGpu: () => Promise.reject(new Error("no device")),
      createTrainer: () => Promise.reject(new Error("no device")),
      decode: () => Promise.reject(new Error("a broken picture")),
      now: () => 0,
      breathe: () => Promise.resolve(),
    });
    hear({
      type: "open",
      setup: { switches: liveSwitches("") },
      ...{ job: job(10), photos: [new Blob()] },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(said).toContainEqual({
      type: "failed",
      say: "Training stopped: a broken picture",
    });
  });
});
