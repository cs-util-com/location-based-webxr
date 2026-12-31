import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pinholeFromProjection } from "gps-plus-slam-app-framework/utils/pinhole-from-projection";

import {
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
import { longerPlan, RUN_STEPS } from "./run-plan.js";
import type { GpuContext } from "./splat-js/context.js";
import { GSTrainer } from "./splat-js/trainer.js";

/** What the real trainer keeps of a step that the types do not name. */
interface Inside {
  readonly adamData: Float32Array;
  readonly camUniforms: readonly Float32Array[];
  readonly lastCam: number;
  readonly camMetaHalf: unknown;
  readonly bufSH: unknown;
  readonly adamT0?: number;
}

/** A graphics card that takes everything and does nothing. Buffers read back
 *  as what was last written to the splats' own, so that a file can be made. */
function fakeCard() {
  const written = new Map<unknown, Float32Array>();
  const anything: unknown = new Proxy(() => {}, {
    get: (_, key) => (key === "then" ? undefined : anything),
    apply: () => anything,
  });
  const source = new Map<unknown, unknown>();
  const createBuffer = ({ size }: { size: number }) => {
    const buffer = {
      ...{ unmap() {}, destroy() {}, mapAsync: () => Promise.resolve() },
      getMappedRange(from = 0, length = size) {
        const out = new Float32Array(length / 4);
        const data = written.get(source.get(buffer));
        if (data) out.set(data.subarray(from / 4, (from + length) / 4));
        return out.buffer;
      },
    };
    return buffer;
  };
  const writeBuffer = (
    buffer: unknown,
    _at: number,
    data: ArrayBuffer | ArrayBufferView,
    from = 0,
    size?: number,
  ): void => {
    if (data instanceof ArrayBuffer)
      written.set(buffer, new Float32Array(data, from, (size ?? 0) / 4));
    else if (data instanceof Float32Array)
      written.set(buffer, data.slice(from, size && from + size));
  };
  const encoder = {
    beginComputePass: () => anything,
    copyBufferToBuffer: (a: unknown, _: number, b: unknown) =>
      void source.set(b, a),
    finish: () => anything,
  };
  const device = new Proxy(
    {
      ...{ createBuffer, createCommandEncoder: () => encoder },
      limits: {
        maxStorageBufferBindingSize: 2 ** 31,
        maxBufferSize: 2 ** 31,
      },
      queue: {
        ...{ writeBuffer, submit() {} },
        onSubmittedWorkDone: () => Promise.resolve(),
      },
      addEventListener() {},
    },
    { get: (own, key): unknown => Reflect.get(own, key) ?? anything },
  );
  return {
    gpu: { lost: false, device, dispose() {} } as unknown as GpuContext,
    written,
  };
}

beforeEach(() => {
  const flags = new Proxy({}, { get: () => 1 });
  vi.stubGlobal("GPUBufferUsage", flags);
  vi.stubGlobal("GPUMapMode", flags);
  vi.stubGlobal("navigator", {
    gpu: { getPreferredCanvasFormat: () => "bgra8unorm" },
  });
});
afterEach(() => vi.unstubAllGlobals());

const [WIDTH, HEIGHT] = [48, 80];
const P = sceneProjection(WIDTH, HEIGHT);
const poses = sceneWalk("straight", 6);
const job: WindowJob = {
  photos: poses.map((pose, i) => ({
    ...{ name: `f${String(i)}`, entry: "", train: i !== 5, pose },
    camera: splatCamera(
      `f${String(i)}`,
      pose,
      pinholeFromProjection(P, WIDTH, HEIGHT),
      WIDTH,
      HEIGHT,
    ),
    ...{ depth: [], shell: i === 0 },
  })),
  evalFrames: ["f5"],
  ...{ maxIters: RUN_STEPS, deadlineMs: 1, prepareCapMs: 1, keepM: 30 },
  trainPositions: poses.map((p) => p.position),
  ...{ seedVoxelM: 0.05, shellVoxelM: 1, shellDistanceM: 40, shellGridPx: 16 },
  etaMinIterations: 1,
};

type Splat = Extract<FromLive, { type: "splat" }>;
interface Step {
  /** Step sizes of place, size, turn, colour and opacity. */
  readonly sizes: readonly number[];
  readonly colourDegree: number | undefined;
  readonly small: boolean;
}

type Open = Extract<ToLive, { type: "open" }>;

/** Runs the real trainer on the fake card to its end. */
async function run(
  resume?: Open["resume"],
  { planned = RUN_STEPS, reuse }: { planned?: number; reuse?: true } = {},
) {
  const card = fakeCard();
  const steps = new Map<number, Step>();
  const added: number[] = [];
  const splats: Splat[] = [];
  /** The one the run ended with. */
  const ends: Pick<Splat, "step" | "ply" | "carry">[] = [];
  const stages: string[] = [];
  let trainer: (GSTrainer & Inside) | null = null;
  let sh: Float32Array | undefined;
  await new Promise<void>((resolve, reject) => {
    const hear = createLiveTrainer(
      (m) => {
        if (m.type === "stage") stages.push(m.stage);
        if (m.type === "splat") {
          splats.push(m);
          queueMicrotask(() => hear({ type: "shown" }));
        }
        if (m.type === "ended") {
          ends.push({ step: m.result.step, ply: m.ply, carry: m.carry });
          resolve();
        }
        if (m.type === "failed") reject(new Error(m.say));
      },
      {
        createGpu: () => Promise.resolve(card.gpu),
        async createTrainer(opts) {
          const made = (trainer = (await GSTrainer.create(opts)) as GSTrainer &
            Inside);
          const real = made.stepOnce.bind(made);
          made.stepOnce = () => {
            const small = made.camMetaHalf !== null;
            real();
            sh ??= made.iter > 1 ? card.written.get(made.bufSH) : undefined;
            steps.set(made.iter, {
              sizes: [...made.adamData.subarray(0, 14)],
              colourDegree: made.camUniforms[made.lastCam]?.[32],
              small: small && made.camMetaHalf !== null,
            });
          };
          made.refine = () => {
            added.push(made.iter);
            return Promise.resolve({ moved: 0, grown: 1 });
          };
          made.evalCamPsnr = () => Promise.resolve(20);
          return made;
        },
        decode: (_, sizeOf) => {
          const size = sizeOf(WIDTH, HEIGHT);
          const data = new Uint8ClampedArray(size.width * size.height * 4);
          return Promise.resolve({ ...size, data: data.fill(200) });
        },
        ...{ now: () => 0, breathe: () => Promise.resolve() },
      },
    );
    hear({
      type: "open",
      setup: { switches: liveSwitches("?discs=0"), maxSplats: 2000 },
      ...{ job: { ...job, maxIters: planned } },
      photos: poses.map(() => new Blob()),
      ...(resume === undefined ? {} : { resume }),
      ...(reuse === undefined ? {} : { reuse }),
    });
  });
  return { steps, added, splats, ends, stages, sh, trainer: () => trainer };
}

/** What a run that came back is given of `splat`. */
const back = ({ ply, step, carry }: Pick<Splat, "step" | "ply" | "carry">) => ({
  ply,
  step,
  ...carry,
});

describe("a run that came back", () => {
  // Why this test matters: the calculation goes on in the middle of one plan.
  // Begun anew there, large steps would shake a nearly finished splat to
  // pieces, and with small steps too early it would never get sharp. The
  // values are read out of the real trainer.
  it("trains every later step as the run in one go does", async () => {
    const whole = await run();
    const half = 0.6 * RUN_STEPS;
    const at = [500, 0.5 * half, half - 200, 1.2 * half].map((from) => {
      const splat = whole.splats.find((s) => s.step >= from);
      if (splat === undefined) throw new Error(`no splat from ${String(from)}`);
      return splat;
    });
    for (const splat of at) {
      const later = await run(back(splat));
      const rest = [...whole.steps].filter(([step]) => step > splat.step);
      // Step 1 is the one that builds the graphics programs.
      expect([...later.steps].filter(([step]) => step > 1)).toEqual(rest);
      // The batches of steps begin elsewhere, so an adding may be up to one
      // batch (32 steps) off.
      const next = whole.added.filter((step) => step > splat.step);
      expect(later.added).toHaveLength(next.length);
      later.added.forEach((step, i) =>
        expect(Math.abs(step - (next[i] ?? NaN))).toBeLessThanOrEqual(32),
      );
      // Past the small photos their memory is not even asked for.
      const asked = later.trainer()?.opts.halfUntil;
      expect(asked === undefined).toBe(splat.step >= half);
    }
    expect(whole.steps.get(half - 500)?.small).toBe(true);
    expect(whole.steps.get(half + 500)?.small).toBe(false);
  }, 60_000);

  // Why this test matters: the start is minutes of work on a phone, and its
  // splats would stand in the picture in place of the ones that came back.
  it("makes no start splats, and begins with its own", async () => {
    const first = (await run()).splats[1];
    if (first === undefined) throw new Error("no splat");
    const later = await run(back(first));
    expect(later.stages).not.toContain("start");
    expect(later.splats[0]?.step).toBeGreaterThan(first.step);
    expect(later.splats[0]?.carry.radius).toBe(first.carry.radius);
    // Its colour terms are the file's, not the empty ones of a new splat, and
    // the running averages count from here.
    expect(later.sh?.length).toBe((later.trainer()?.n ?? 0) * 45);
    expect(later.trainer()?.adamT0).toBe(first.step);
  }, 60_000);

  // Why this test matters: the file comes from the disk. One that is no splat
  // must end in words, not in training on nothing.
  it("says so when the file is no splat", async () => {
    const resume = { step: 500, radius: 3, lastRefine: 0 };
    await expect(
      run({ ...resume, ply: new Blob(["not a splat"]) }),
    ).rejects.toThrow(/splat file/);
  });
});

describe("a finished run that is made sharper", () => {
  // Why this test matters: the gain was measured with these values and no
  // others. The step sizes go back up to those of the longer plan, unused
  // splats are moved more often and more of them at once, and that stops at
  // three quarters. A value that slips costs minutes on a phone for nothing.
  it("trains each later step with the values of the longer plan", async () => {
    expect(longerPlan(RUN_STEPS)).toBe(30_000);
    const long = { planned: 30_000 };
    const first = await run();
    const [last] = first.ends;
    if (last === undefined) throw new Error("no splat at the end");
    expect(last.step).toBe(15_000);
    const from = { ...last, carry: { ...last.carry, lastRefine: 15_000 } };
    const [whole, later] = [
      await run(undefined, long),
      await run(back(from), { ...long, reuse: true }),
    ];
    const rest = [...whole.steps].filter(([step]) => step > 15_000);
    expect(rest).toHaveLength(15_000);
    expect([...later.steps].filter(([step]) => step > 1)).toEqual(rest);
    // Up again: the first plan was at its smallest steps.
    const sizeAt = (r: typeof first, step: number): readonly number[] =>
      r.steps.get(step)?.sizes ?? [];
    const [was, now] = [sizeAt(first, 15_000), sizeAt(later, 15_001)];
    expect(now[0]).toBeGreaterThan(4 * (was[0] ?? NaN));
    // The running averages begin at zero and count from here.
    expect(later.trainer()?.adamT0).toBe(15_000);
    expect(later.trainer()?.opts).toMatchObject({
      ...{ maxIters: 30_000, moveCap: 0.2 },
      stepSizes: { until: 30_000 },
    });
    // Each time at the end of the batch that gets there: up to 32 steps late.
    const gaps = later.added.map((s, i) => s - (later.added[i - 1] ?? 15_000));
    expect(gaps).toHaveLength(7);
    expect(gaps.filter((g) => g < 1000 || g > 1032)).toEqual([]);
    expect(later.added.at(-1)).toBeLessThan(22_500);
    // The first run is as it was.
    expect(first.trainer()?.opts).not.toHaveProperty("moveCap");
  }, 60_000);

  // Why this test matters: a run ended by "Good enough" is made sharper from
  // where it was, and a longer run that came back goes on in the same plan.
  it.each([4000, 21_000])(
    "goes on from step %i",
    async (step) => {
      const [splat] = (await run()).ends;
      if (splat === undefined) throw new Error("no splat at the end");
      const carry = { ...splat.carry, lastRefine: step };
      const later = await run(back({ ...splat, step, carry }), {
        ...{ planned: 30_000, reuse: true },
      });
      expect(later.ends[0]?.step).toBe(30_000);
      expect(later.added[0]).toBeGreaterThanOrEqual(step + 1000);
      expect(later.added[0]).toBeLessThanOrEqual(step + 1032);
      expect(later.added.at(-1)).toBeLessThan(22_500);
      expect(later.trainer()?.adamT0).toBe(step);
    },
    60_000,
  );
});
