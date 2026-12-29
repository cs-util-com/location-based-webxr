import { describe, expect, it } from "vitest";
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
  LATER_STEPS,
  type ToLive,
} from "./live-trainer.js";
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
  const setups: { opts: TrainerOptions; n: number; excluded: number[] }[] = [];
  let model = { data: new Float32Array(16), n: 1 };
  const fake = {
    ...{ iter: 0, n: 1, horizon: 0, pixelsSeen: 0, lastRefine: 0, shDeg: 2 },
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
    refine: () => Promise.resolve({ moved: 0, grown: 0 }),
    raiseShDegree(degree: number) {
      did.push(`degree ${String(degree)} at ${String(this.iter)}`);
      this.shDeg = degree;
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
  return { said, did, setups, hear, until, open, fake, gpu, cardError };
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
    const round = await b.until("round");
    expect(b.did.slice(0, 2)).toEqual(["splat 0", "first step"]);
    expect(b.did.filter((d) => d.startsWith("splat"))).toHaveLength(2);
    expect(round).toMatchObject({
      result: { round: 1, step: 1200, heldOutDb: 20, atCameraDb: 25 },
    });
  });

  // Why this test matters: Continue must go on, not begin again, and the
  // values of the last colour degree have to be there when they are first used.
  it("goes on with the same trainer, all colour terms and a longer run", async () => {
    const b = bed();
    b.open();
    await b.until("round");
    b.hear({ type: "continue" });
    const second = await b.until("round", 2);
    expect(second).toMatchObject({
      result: { round: 2, step: 1200 + LATER_STEPS },
    });
    b.hear({ type: "continue" });
    await b.until("round", 3);
    expect(b.did.filter((d) => d.startsWith("degree"))).toEqual([
      "degree 3 at 1200",
    ]);
    expect(b.fake.horizon).toBe(1200 + 2 * LATER_STEPS);
    // One set-up for the early build, one for the recording.
    expect(b.setups).toHaveLength(2);
  });

  // Why this test matters: a switch that does nothing would clear the part it
  // names of a fault it has.
  it("gives each switch its effect", async () => {
    const optionsFor = async (search: string) => {
      const b = bed();
      b.open(search);
      await b.until("round");
      return b.setups[1];
    };
    const on = await optionsFor("");
    expect(on?.opts).toMatchObject({
      ...{ shDeg: 2, halfUntil: 720 },
      stepSizes: { until: 1200, scale: [4, 1], turn: [4, 1], opacity: [2, 1] },
    });
    expect((await optionsFor("?small=0"))?.opts.halfUntil).toBeUndefined();
    expect((await optionsFor("?steps=0"))?.opts.stepSizes).toBeUndefined();
    expect((await optionsFor("?colour=full"))?.opts.shDeg).toBe(3);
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
      const round = await b.until("round");
      return round.type === "round" ? round.result.splats : 0;
    };
    const cut = await splatsWith("?far=0");
    expect(cut).toBeGreaterThan(0);
    expect(await splatsWith("")).toBeGreaterThan(cut);
  });

  // Why this test matters: scored in the part without training, a round would
  // load the card that is meant to be idle.
  it("does not score a round while the pace is 0", async () => {
    const b = bed();
    let scored = 0;
    b.fake.evalCamPsnr = () => {
      scored++;
      if (scored === 1) b.hear({ type: "pace", share: 0 });
      return Promise.resolve(20);
    };
    b.open();
    while (scored === 0) await new Promise((resolve) => setTimeout(resolve));
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(scored).toBe(1);
    b.hear({ type: "pace", share: 1 });
    await b.until("round");
    expect(scored).toBeGreaterThan(1);
  });

  // Why this test matters: outdoors a phone may measure no depth at all, and
  // the walk must train as it does today.
  it("starts as the library does where no photo has depth", async () => {
    const b = bed();
    b.open("", 600, false);
    await b.until("round");
    expect(
      b.said.some((m) => m.type === "note" && /round ones/.test(m.text)),
    ).toBe(true);
  });

  // Why this test matters: the card reports a buffer it could not make beside
  // the run. Unheard, thousands of steps train nothing and look like training.
  it("ends the run when the card says that memory ran out", async () => {
    const b = bed();
    b.open();
    await b.until("round");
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
      },
    ]);
  });

  // Why this test matters: a card that drops the work counts no error at all,
  // which reads as an endlessly good score. Of a first round nothing better is
  // there to compare with, so an untrained splat was called ready and saved.
  it("fails instead of ending a round without a real score", async () => {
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
      expect(b.said.some((m) => m.type === "round")).toBe(false);
      expect(b.said.at(-1)).toMatchObject({
        say: expect.stringMatching(/graphics card/) as string,
      });
    }
  });

  // Why this test matters: a short walk may hold no photo out, and that is no
  // failure of the card.
  it("ends a round without a held-out score where no photo is held out", async () => {
    const b = bed();
    b.open("", 1200, true, true);
    expect(await b.until("round")).toMatchObject({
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
