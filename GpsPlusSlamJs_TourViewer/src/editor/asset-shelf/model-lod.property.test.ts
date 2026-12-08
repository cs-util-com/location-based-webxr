/**
 * Why these properties matter: the renderer trusts a saved chain without
 * checking it (it sets the index list and a draw range per frame), so for
 * ANY mesh and any budget or author's share the pass is given, every
 * level must index only vertices the compacted buffer has, the levels
 * must lie end to end with falling triangle counts and non-falling
 * errors, and an automatic level must keep its deviation within the
 * budget, measured again from the written file. Each coarser level keeps
 * at most `1 / LOD_CHAIN_RATIO` of the one before (a last level the order
 * cannot take that far excepted), so a few levels reach far views. Random bumpy height
 * fields (open borders) and spheres (closed) at random budgets reach
 * shapes and orders the hand-picked cases do not.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  type GlbParts,
  type GltfObject,
  readAccessor,
  readGlb,
  writeGlb,
} from "./glb-file.js";
import { surfaceDistance } from "./mesh-distance.js";
import {
  LOD_CHAIN_LEVELS,
  LOD_CHAIN_RATIO,
  simplifyModel,
} from "./model-lod.js";
import { buildModel } from "./test-support/glb-fixtures.js";
import { heightField, sphere, type TestMesh } from "./test-support/meshes.js";

const wave = fc.record({
  a: fc.double({ min: -0.25, max: 0.25, noNaN: true }),
  fx: fc.double({ min: 0, max: 8, noNaN: true }),
  fy: fc.double({ min: 0, max: 8, noNaN: true }),
});

function meshesUpTo(gridMax: number, depthMax: number): fc.Arbitrary<TestMesh> {
  return fc.oneof(
    fc
      .tuple(
        fc.integer({ min: 6, max: gridMax }),
        fc.array(wave, { maxLength: 3 }),
      )
      .map(([n, waves]) =>
        heightField(n, (u, v) =>
          waves.reduce((h, w) => h + w.a * Math.sin(w.fx * u + w.fy * v), 0),
        ),
      ),
    fc
      .tuple(
        fc.integer({ min: 2, max: depthMax }),
        fc.array(wave, { maxLength: 2 }),
      )
      .map(([depth, waves]) =>
        sphere(depth, 1, (x, y, z) =>
          waves.reduce(
            (h, w) => h + w.a * 0.3 * Math.sin(w.fx * x + w.fy * y * z),
            0,
          ),
        ),
      ),
  );
}

/** Height fields up to 24x24 (1 152 triangles) and spheres up to depth 3
 *  (512 triangles): keeping depth-4 spheres out of the main random sweep
 *  keeps runtime well below the timeout, while `threeLevelChainProperty`
 *  below exercises three-level chains on depth-4 spheres on every run. */
const randomMeshes = meshesUpTo(24, 3);

/** The arbitrary the fixed rounding-edge seed was drawn from; changing it
 *  moves what the seed draws. */
const replayMeshes = meshesUpTo(20, 4);

/** Depth-4 spheres (2 048 triangles): at an author share in [0.6, 1],
 *  level 0 keeps at least 1 229 triangles (above the 1 024-triangle
 *  threshold for two coarser steps at ratio 4 and floor 64), yielding
 *  three levels on 200 of 200 seeds (400 of 400 cases at 2 runs each). */
const threeLevelSpheres: fc.Arbitrary<TestMesh> = fc
  .array(wave, { maxLength: 2 })
  .map((waves) =>
    sphere(4, 1, (x, y, z) =>
      waves.reduce(
        (h, w) => h + w.a * 0.3 * Math.sin(w.fx * x + w.fy * y * z),
        0,
      ),
    ),
  );

function partsOf(bytes: Uint8Array): GlbParts {
  const read = readGlb(bytes);
  if (!read.ok) throw new Error(read.reason);
  return read.parts;
}

const floats = (parts: GlbParts, index: number) =>
  Float32Array.from(readAccessor(parts, index)!.values);
const ints = (parts: GlbParts, index: number) =>
  Uint32Array.from(readAccessor(parts, index)!.values);

function diagonalOf(p: Float32Array): number {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3]!, p[i]!);
    hi[i % 3] = Math.max(hi[i % 3]!, p[i]!);
  }
  return Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
}

/** Cases checked since the last reset, so a replay can prove it ran. */
let checked = 0;
/** Last case's inputs and stored first-level error, so the rounding-edge
 *  replay can prove it still lands above the unrounded budget. */
let lastCase: {
  lodBudget: number;
  detailShare: number | undefined;
  error: number;
} | null = null;

/** One random case: the chain saved for `mesh` at `lodBudget`, or at the
 *  author's `detailShare` when one is drawn. When `expectLevels` is set,
 *  asserts the exact level count. */
async function checkChain(
  mesh: TestMesh,
  lodBudget: number,
  detailShare: number | undefined,
  expectLevels?: number,
): Promise<void> {
  checked += 1;
  const parts = partsOf(
    await buildModel({
      meshes: [
        {
          name: "m",
          positions: mesh.positions as Float32Array<ArrayBuffer>,
          normals: mesh.normals as Float32Array<ArrayBuffer>,
          texcoords: mesh.uvs as Float32Array<ArrayBuffer>,
          indices: mesh.indices as Uint32Array<ArrayBuffer>,
        },
      ],
    }),
  );
  const report = simplifyModel(parts, {
    lodBudget,
    lodMinTriangles: 50,
    ...(detailShare === undefined ? {} : { detailShare }),
  });
  expect(report.primitives).toBe(1);
  const saved = partsOf(writeGlb(parts));
  const prim = (
    (saved.json["meshes"] as GltfObject[])[0]!["primitives"] as GltfObject[]
  )[0]!;
  const attributes = prim["attributes"] as Record<string, number>;
  const positions = floats(saved, attributes["POSITION"]!);
  const lod = (prim["extras"] as GltfObject)["lod"] as {
    indices: number;
    levels: { start: number; count: number; error: number }[];
  };
  const chain = ints(saved, lod.indices);
  expect(Math.max(...chain)).toBeLessThan(positions.length / 3);
  let at = 0;
  let previous = { count: Infinity, error: 0 };
  for (const level of lod.levels) {
    expect(level.start).toBe(at);
    expect(level.count % 3).toBe(0);
    expect(level.count).toBeLessThan(previous.count);
    expect(level.error).toBeGreaterThanOrEqual(previous.error);
    at += level.count;
    previous = level;
  }
  expect(at).toBe(chain.length);
  expect(lod.levels.length).toBeLessThanOrEqual(1 + LOD_CHAIN_LEVELS);
  if (expectLevels !== undefined) {
    expect(lod.levels.length).toBe(expectLevels);
  }
  const top = lod.levels[0]!.count / 3;
  lod.levels.forEach((level, k) => {
    if (k === 0 || k === lod.levels.length - 1) return;
    expect(level.count / 3).toBeLessThanOrEqual(
      Math.floor(top / LOD_CHAIN_RATIO ** k),
    );
  });
  // no degenerate triangle in any level
  for (let t = 0; t < chain.length; t += 3) {
    const [a, b, c] = [chain[t]!, chain[t + 1]!, chain[t + 2]!];
    expect(a !== b && b !== c && a !== c).toBe(true);
  }
  const author = ints(saved, prim["indices"] as number);
  expect(author.length).toBe(lod.levels[0]!.count);
  // A level's error is stored to four significant digits, rounded to
  // nearest: the checked deviation is within the budget, and rounding
  // never lowers a larger number below a smaller one's, so the stored
  // error is within the budget rounded the same way, exactly. It can
  // exceed the budget itself by under half a unit in the fourth digit
  // when the budget has more digits than that.
  const fourDigits = (x: number) => Number(x.toPrecision(4));
  const firstError = lod.levels[0]!.error;
  expect(fourDigits(firstError)).toBe(firstError);
  lastCase = { lodBudget, detailShare, error: firstError };
  // An author's share may deviate as far as it likes, so only automatic
  // levels have a budget bound to re-measure from the written file.
  if (detailShare === undefined) {
    expect(firstError).toBeLessThanOrEqual(fourDigits(lodBudget));
    const d = surfaceDistance(mesh.positions, mesh.indices, positions, author);
    expect(d.max / diagonalOf(mesh.positions)).toBeLessThanOrEqual(
      lodBudget * 1.25 + 1e-9,
    );
  }
}

const randomChainProperty = fc.asyncProperty(
  randomMeshes,
  fc.double({ min: 0.001, max: 0.01, noNaN: true }),
  fc.option(fc.double({ min: 0, max: 1, noNaN: true }), {
    freq: 2,
    nil: undefined,
  }),
  (mesh, lodBudget, detailShare) => checkChain(mesh, lodBudget, detailShare),
);

const threeLevelChainProperty = fc.asyncProperty(
  threeLevelSpheres,
  fc.double({ min: 0.6, max: 1, noNaN: true }),
  // lodBudget is unused once detailShare is given; 0.005 is a placeholder.
  (mesh, detailShare) => checkChain(mesh, 0.005, detailShare, 3),
);

const replayChainProperty = fc.asyncProperty(
  replayMeshes,
  fc.double({ min: 0.001, max: 0.01, noNaN: true }),
  fc.option(fc.double({ min: 0, max: 1, noNaN: true }), {
    nil: undefined,
  }),
  (mesh, lodBudget, detailShare) => checkChain(mesh, lodBudget, detailShare),
);

describe("simplifyModel (property)", () => {
  // Why this test matters: random height fields and spheres at random
  // budgets and author shares exercise chain layout, vertex compaction,
  // monotonicity and budget bounds across shapes hand-picked cases miss.
  it("saves a chain the renderer can trust, and an automatic level within its budget", async () => {
    await expect(
      fc.assert(randomChainProperty, { numRuns: 12 }),
    ).resolves.toBeUndefined();
  }, 120_000);

  // Why this test matters: the main random sweep caps spheres at depth 3
  // (512 triangles) for speed, so three-level chains are rare there (12
  // author-share draws reach >= 1 024 triangles across 200 seeds of 12
  // runs). Drawing depth-4 spheres (2 048 triangles) at author shares in
  // [0.6, 1] hits three levels on 200 of 200 seeds (400 of 400 cases at
  // 2 runs each), so the middle-level ratio check and the error clamp
  // across two coarser levels run on every execution.
  it("enforces the ratio and error clamp across three-level chains", async () => {
    await expect(
      fc.assert(threeLevelChainProperty, { numRuns: 2 }),
    ).resolves.toBeUndefined();
  }, 120_000);

  // Why this test matters: this seed draws a sphere whose automatic level
  // measured just under a budget that has more than four significant
  // digits, and the stored error, rounded to four digits, came out above
  // that budget. It replays the shrunk case, so it holds the property's
  // statement of the stored error to what the code promises. A change to
  // `replayMeshes` or `replayChainProperty` above moves what this seed
  // draws: then find a seed that rounds above its budget again rather
  // than drop the case.
  // The counter holds the replay to one case (a path with `:` already
  // replays one case, and a dry shrink stream would check nothing), and
  // the final assertions prove the case still sits on the rounding edge.
  it("keeps a stored error rounded from just under its budget within that budget", async () => {
    checked = 0;
    lastCase = null;
    await expect(
      fc.assert(replayChainProperty, {
        seed: 1523989339,
        path: "1:1:18:3:1:2:2:1:2:4:1:2:1:5:1:5:2:3:1",
        endOnFailure: true,
      }),
    ).resolves.toBeUndefined();
    expect(checked).toBe(1);
    expect(lastCase).not.toBeNull();
    expect(lastCase!.detailShare).toBeUndefined();
    expect(lastCase!.error).toBeGreaterThan(lastCase!.lodBudget);
  }, 120_000);
});
