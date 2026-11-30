import { describe, expect, it } from "vitest";

import { matchesInfo } from "./bench-export";
import { makeFrame } from "./bench-image";
import type { LoadDeps } from "./bench-net";
import {
  engineToolsOf,
  loadEngine,
  pairsAboveScore,
  ratioMatches,
  runEngineArms,
  type EngineLoaded,
  type EngineTools,
} from "./engine-sift-arms";
import { SIFT_URL } from "./method-sift";
import type { SiftLightGlueModel } from "./method-sift-lightglue";
import type { LightGlueSiftFrame } from "./sift-lightglue-io";

const N = 12;

/** sift.js stand-in: N keypoints, keypoint i with only byte i set. */
function detect(_g: Float32Array, w: number, h: number, max: number) {
  const n = Math.min(N, max);
  const desc = new Uint8Array(n * 128);
  for (let i = 0; i < n; i++) {
    desc[i * 128 + i] = 200;
  }
  return {
    n,
    x: Float32Array.from({ length: n }, (_, i) => ((i % 4) + 0.5) * (w / 4)),
    y: Float32Array.from(
      { length: n },
      (_, i) => (Math.floor(i / 4) + 0.5) * (h / 3),
    ),
    scale: new Float32Array(n).fill(2),
    angle: new Float32Array(n),
    desc,
  };
}

const tools: EngineTools = { detect };

/** LightGlue stand-in: identity matches, score i / N. */
function lightGlue(fail = false) {
  let runs = 0;
  let released = 0;
  return {
    get runs() {
      return runs;
    },
    get released() {
      return released;
    },
    value: {
      run: (a: LightGlueSiftFrame) => {
        runs++;
        if (fail) {
          return Promise.reject(new Error("device lost"));
        }
        return Promise.resolve({
          matches0: BigInt64Array.from({ length: a.count }, (_, i) =>
            BigInt(i),
          ),
          mscores0: Float32Array.from({ length: a.count }, (_, i) => i / N),
        });
      },
      load: {
        modelFrom: "cache" as const,
        modelMs: 5,
        modelBytes: 4,
        hashMs: 2,
        sessionMs: 30,
      },
      downloads: [
        {
          label: "SIFT LightGlue matcher",
          bytes: 4,
          ms: 5,
          cached: true,
          files: 1,
        },
      ],
      notes: [],
      dispose: () => {
        released++;
      },
    },
  };
}

function loaded(
  over: Partial<EngineLoaded> = {},
  lg = lightGlue(),
): EngineLoaded {
  return {
    backend: "webgpu",
    tools: { ok: true, value: tools },
    toolsMs: 11,
    toolDownloads: [],
    lightGlue: { ok: true, value: lg.value },
    failed: false,
    dispose: () => undefined,
    ...over,
  };
}

const frame = () =>
  makeFrame(64, 48, new Uint8ClampedArray(64 * 48 * 4).fill(90));
const clock = () => {
  let t = 0;
  return () => (t += 1);
};

describe("runEngineArms", () => {
  // Why: the run zip and the log name the arms by these ids; order and
  // sizes are the measurement's design (NN at two sizes, LightGlue at 640).
  it("runs the five arms in order with their sizes", async () => {
    const lg = lightGlue();
    const r = await runEngineArms(
      loaded({}, lg),
      frame(),
      frame(),
      clock(),
      true,
    );
    expect(r.map((m) => m.id)).toEqual([
      "engine-sift-nn",
      "engine-sift-lg-0.1-webgpu",
      "engine-sift-lg-0.2-webgpu",
      "engine-sift-clahe-lg-0.1-webgpu",
      "engine-sift-clahe-lg-0.2-webgpu",
    ]);
    expect(r[0]!.sizes.map((s) => [s.longEdge, s.width, s.height])).toEqual([
      [480, 480, 360],
      [640, 640, 480],
    ]);
    for (const m of r.slice(1)) {
      expect(m.sizes.map((s) => s.longEdge)).toEqual([640]);
    }
    expect(
      r.every(
        (m) => m.error === null && m.sizes.every((s) => s.error === null),
      ),
    ).toBe(true);
    // One model run per front end, both bars from it.
    expect(lg.runs).toBe(2);
  });

  // Why: the timing record is the point of the arms; every stage must be
  // there, per image where it runs per image, CLAHE only on its arms.
  it("records every stage of each arm", async () => {
    const r = await runEngineArms(loaded(), frame(), frame(), clock(), true);
    const nn = r[0]!.sizes[1]!.stages!;
    expect(Object.keys(nn).sort()).toEqual(
      [
        "claheMs",
        "extractMs",
        "keypoints",
        "matchMs",
        "matches",
        "resizeMs",
      ].sort(),
    );
    expect(nn.claheMs).toBeNull();
    expect(nn.extractMs).toHaveLength(2);
    expect(nn.keypoints).toEqual([N, N]);
    expect(nn.matches).toBe(N);
    for (const v of [nn.resizeMs, nn.matchMs, ...nn.extractMs]) {
      expect(v).toBeGreaterThan(0);
    }
    const clahe = r[3]!.sizes[0]!.stages!;
    expect(clahe.claheMs).toHaveLength(2);
    expect(r[1]!.sizes[0]!.stages!.claheMs).toBeNull();
  });

  // Why: the bar is the only difference between two arms; a higher bar
  // keeps fewer matches (scores i / N: above 0.1 and above 0.2).
  it("keeps matches above each score bar", async () => {
    const r = await runEngineArms(loaded(), frame(), frame(), clock(), true);
    expect(r[1]!.sizes[0]!.matches).toBe(N - 2);
    expect(r[2]!.sizes[0]!.matches).toBe(N - 3);
  });

  // Why: the phone runs no geometric check; the PC does, from the run
  // zip. The matches JSON must carry, per arm and bar, both keypoint sets
  // (all of them, mapped to the saved frames) at the computed size and the
  // matched pairs.
  it("writes both keypoint sets and every arm's pairs to the matches JSON", async () => {
    const r = await runEngineArms(loaded(), frame(), frame(), clock(), true);
    const json = JSON.parse(
      matchesInfo(r, {
        a: { width: 64, height: 48 },
        b: { width: 64, height: 48 },
      }),
    ) as {
      methods: {
        id: string;
        sizes: {
          width: number;
          height: number;
          keypointsA: [number, number][];
          keypointsB: [number, number][];
          matches: [number, number][];
        }[];
      }[];
    };
    const ids = (from: number) =>
      Array.from({ length: N - from }, (_, k) => [k + from, k + from]);
    expect(
      json.methods.map((m) => [
        m.id,
        m.sizes.map((s) => [
          s.width,
          s.height,
          s.keypointsA.length,
          s.keypointsB.length,
          s.matches,
        ]),
      ]),
    ).toEqual([
      [
        "engine-sift-nn",
        [
          [480, 360, N, N, ids(0)],
          [640, 480, N, N, ids(0)],
        ],
      ],
      ["engine-sift-lg-0.1-webgpu", [[640, 480, N, N, ids(2)]]],
      ["engine-sift-lg-0.2-webgpu", [[640, 480, N, N, ids(3)]]],
      ["engine-sift-clahe-lg-0.1-webgpu", [[640, 480, N, N, ids(2)]]],
      ["engine-sift-clahe-lg-0.2-webgpu", [[640, 480, N, N, ids(3)]]],
    ]);
    // Keypoints are in the saved frames' pixels, not the computed size's.
    for (const m of json.methods) {
      for (const s of m.sizes) {
        for (const [x, y] of [...s.keypointsA, ...s.keypointsB]) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThan(64);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThan(48);
        }
      }
    }
  });

  // Why: the model load is reported once, on the pair that loaded it;
  // a later pair reports an init of 0 and says it reused the load.
  it("reports the load once, on the first pair", async () => {
    const first = await runEngineArms(
      loaded(),
      frame(),
      frame(),
      clock(),
      true,
    );
    expect(first[1]!.load).toEqual({
      modelFrom: "cache",
      modelMs: 5,
      modelBytes: 4,
      hashMs: 2,
      sessionMs: 30,
    });
    expect(first.slice(2).every((m) => m.load === undefined)).toBe(true);
    // The session is built once: its time is on the first LightGlue arm.
    expect(first.map((m) => m.initMs)).toEqual([11, 30, 0, 0, 0]);
    const later = await runEngineArms(
      loaded(),
      frame(),
      frame(),
      clock(),
      false,
    );
    expect(later.every((m) => m.load === undefined && m.initMs === 0)).toBe(
      true,
    );
    expect(
      later.every((m) => m.notes.includes("loaded for an earlier pair")),
    ).toBe(true);
  });

  // Why: no model must not cost the nearest neighbour arm; no sift.js
  // leaves nothing to run, and every arm says why.
  it("splits load failures between the arms", async () => {
    const noModel = await runEngineArms(
      loaded({
        lightGlue: { ok: false, error: "init: HTTP 404" },
        failed: true,
      }),
      frame(),
      frame(),
      clock(),
      true,
    );
    expect(noModel[0]!.error).toBeNull();
    expect(noModel[0]!.sizes).toHaveLength(2);
    expect(noModel.slice(1).map((m) => m.error)).toEqual(
      Array(4).fill("init: HTTP 404"),
    );
    const noTools = await runEngineArms(
      loaded({ tools: { ok: false, error: "init: no sift" }, failed: true }),
      frame(),
      frame(),
      clock(),
      true,
    );
    expect(noTools.map((m) => m.error)).toEqual(Array(5).fill("init: no sift"));
    expect(noTools.map((m) => m.id)).toHaveLength(5);
  });

  // Why: a model run that fails (a lost GPU device) is a failed size of
  // the LightGlue arms, on their WebGPU backend, not of the whole pair.
  it("keeps a failed model run as the LightGlue arms' size error", async () => {
    const r = await runEngineArms(
      loaded({}, lightGlue(true)),
      frame(),
      frame(),
      clock(),
      true,
    );
    expect(r[0]!.sizes.every((s) => s.error === null)).toBe(true);
    for (const m of r.slice(1)) {
      expect(m.sizes[0]!.error).toBe("Error: device lost");
      expect(m.backend).toBe("webgpu (execution provider)");
    }
  });
});

describe("ratioMatches", () => {
  const row = (bytes: number[]) => {
    const d = new Uint8Array(128);
    bytes.forEach((v, i) => (d[i] = v));
    return d;
  };
  const cat = (...rows: Uint8Array[]) => {
    const out = new Uint8Array(rows.length * 128);
    rows.forEach((r, i) => out.set(r, i * 128));
    return out;
  };

  // Why: two equally close candidates are ambiguous and must be dropped;
  // a clear best passes.
  it("drops ambiguous matches and keeps clear ones", () => {
    const a = cat(row([100]), row([0, 100]));
    const b = cat(row([100]), row([0, 100]), row([0, 100]));
    // A0 -> B0 clear; A1 has two equal candidates.
    expect(Array.from(ratioMatches(a, 2, b, 3))).toEqual([0, 0]);
  });

  // Why: with one keypoint in B there is no second best: the test passes.
  it("passes the test with a single candidate", () => {
    const a = cat(row([100]));
    expect(Array.from(ratioMatches(a, 1, cat(row([90])), 1))).toEqual([0, 0]);
  });

  // Why: the ratio is strict: 0.8 * 0.8 is 0.6400000000000001 in floats,
  // so a squared compare let distances 4 and 5 (squared 16 and 25) pass
  // at 0.8. A best exactly at the ratio of the second best is refused.
  it("refuses a match exactly at the ratio", () => {
    const a = cat(row([0]));
    const b = cat(row([4]), row([5]));
    expect(Array.from(ratioMatches(a, 1, b, 2, 0.8))).toEqual([]);
  });

  // Why: a short buffer would read past the descriptors.
  it("refuses short buffers", () => {
    expect(() =>
      ratioMatches(new Uint8Array(10), 1, new Uint8Array(128), 1),
    ).toThrow(RangeError);
  });
});

describe("pairsAboveScore", () => {
  // Why: the bar is strict, -1 and out-of-range indices never pass.
  it("keeps valid matches strictly above the bar", () => {
    const out = { matches0: [1, -1, 0, 7], mscores0: [0.5, 0.9, 0.1, 0.9] };
    expect(Array.from(pairsAboveScore(out, 4, 2, 0.1))).toEqual([0, 1]);
  });

  // Why: an export without scores cannot be filtered: say so.
  it("refuses an output without scores", () => {
    expect(() =>
      pairsAboveScore({ matches0: [0], mscores0: null }, 1, 1, 0.1),
    ).toThrow(/mscores0/);
  });
});

describe("loadEngine", () => {
  const deps = (mods: Record<string, unknown>): LoadDeps => ({
    importModule: (url) =>
      url in mods
        ? Promise.resolve(mods[url])
        : Promise.reject(new Error(`no ${url}`)),
    fetch: () => Promise.reject(new Error("no network")),
    now: () => 0,
    resources: () => [],
  });
  let releases = 0;
  const model = (): Promise<SiftLightGlueModel> =>
    Promise.resolve({
      ort: {} as SiftLightGlueModel["ort"],
      session: {
        inputNames: [],
        outputNames: [],
        run: () => Promise.resolve({}),
        release: () => {
          releases++;
          return Promise.reject(new Error("gone"));
        },
      },
      load: {
        modelFrom: "network",
        modelMs: 1,
        modelBytes: 1,
        hashMs: 1,
        sessionMs: 1,
      },
      downloads: [],
      notes: [],
    });

  // Why: the model failing must leave the tools usable (the NN arm runs)
  // and mark the load failed, so the next pair tries again.
  it("keeps the tools when the model fails", async () => {
    const e = await loadEngine(
      "wasm",
      deps({ [SIFT_URL]: { detectSift: detect } }),
      () => Promise.reject(new Error("HTTP 404")),
    );
    expect(e.tools.ok).toBe(true);
    expect(e.lightGlue).toEqual({ ok: false, error: "init: Error: HTTP 404" });
    expect(e.failed).toBe(true);
  });

  // Why: a missing module or export is one error line, and no model is
  // loaded for arms that cannot run.
  it("names a missing export and skips the model", async () => {
    let asked = false;
    const e = await loadEngine(
      "wasm",
      deps({ [SIFT_URL]: {} }),
      () => ((asked = true), model()),
    );
    expect(e.tools).toEqual({
      ok: false,
      error: "init: Error: sift.js: no detectSift export",
    });
    expect(asked).toBe(false);
  });

  // Why: dispose frees the session once; a failing release is swallowed.
  it("loads everything and disposes quietly", async () => {
    releases = 0;
    const e = await loadEngine(
      "webgpu",
      deps({ [SIFT_URL]: { detectSift: detect } }),
      model,
    );
    expect(e.failed).toBe(false);
    expect(() => e.dispose()).not.toThrow();
    await new Promise((r) => setTimeout(r, 5));
    expect(releases).toBe(1);
  });

  // Why: the export check names the file a wrong module came from.
  it("names sift.js when detectSift is missing", () => {
    expect(() => engineToolsOf(null)).toThrow("sift.js: no detectSift export");
  });
});
