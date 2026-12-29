/**
 * Why these tests matter: loading a stretch takes seconds, and a person
 * hides, removes or closes things meanwhile. The layer must end every such
 * case the same way each time, keep the library out until it is needed,
 * and give back what it holds. Spark needs WebGL and a worker, so a
 * stand-in with the few members the layer uses takes its place here; what
 * a real browser draws is `playwright-tests/splat-view-check.spec.js`'s.
 */
import {
  Object3D,
  PerspectiveCamera,
  Vector3,
  type WebGLRenderer,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { StretchSplat } from "./read-splat-package.js";
import { createSplatLayer, type Spark } from "./splat-layer.js";

class FakeRenderer extends Object3D {
  display = { mapping: [] as { node: Object3D }[] };
  sorting = false;
  sortDirty = false;
  sortedDir = new Vector3(0, 0, -1);
  dispose = vi.fn();
  constructor(
    readonly options: {
      onDirty?: () => void;
      enableLod?: boolean;
      sortRadial?: boolean;
    },
  ) {
    super();
    renderers.push(this);
  }
  /** One rendered frame that holds the visible `nodes`. */
  frame(...nodes: Object3D[]): void {
    this.display.mapping = nodes.map((node) => ({ node }));
    this.seenFrom(0);
  }
  /** One rendered frame of a camera turned by `degrees` from the look down
   *  the z axis, the way the first order was made for. */
  seenFrom(degrees: number): void {
    const camera = new PerspectiveCamera();
    camera.rotation.y = (degrees * Math.PI) / 180;
    camera.updateMatrixWorld();
    type After = (renderer: null, scene: null, camera: Object3D) => void;
    (this.onAfterRender as unknown as After)(null, null, camera);
  }
}
class FakeMesh extends Object3D {
  readonly initialized: Promise<void>;
  private settle = { resolve: (): void => {}, reject: (_: Error): void => {} };
  dispose = vi.fn();
  numSplats = 0;
  opacity = 1;
  readonly bytes: number;
  constructor(readonly options: { fileBytes?: ArrayBuffer }) {
    super();
    this.bytes = options.fileBytes?.byteLength ?? 0;
    this.initialized = new Promise((resolve, reject) => {
      this.settle = { resolve, reject };
    });
    meshes.push(this);
  }
  finish(): void {
    this.numSplats = this.bytes;
    this.settle.resolve();
  }
  fail(why: string): void {
    this.settle.reject(new Error(why));
  }
}
let renderers: FakeRenderer[];
let meshes: FakeMesh[];
beforeEach(() => {
  renderers = [];
  meshes = [];
});
afterEach(() => {
  vi.restoreAllMocks();
});

const FAKE = {
  SparkRenderer: FakeRenderer,
  SplatMesh: FakeMesh,
  SplatFileType: { PLY: "ply" },
} as unknown as Spark;

const stretch = (splats: number, x = 0): StretchSplat => ({
  bytes: new ArrayBuffer(splats),
  splats,
  bounds: { min: [x, 0, 0], max: [x + 1, 2, 3] },
  solid: [],
});

function layerWith(loadSpark = vi.fn(() => Promise.resolve(FAKE))) {
  const onChange = vi.fn();
  const layer = createSplatLayer({
    renderer: {} as WebGLRenderer,
    onChange,
    loadSpark,
  });
  return { layer, onChange, loadSpark };
}

/** Until the mesh of the `n`th load exists. */
const meshAt = (n: number) => vi.waitFor(() => meshes[n - 1] ?? expect.fail());

async function loaded(layer: ReturnType<typeof layerWith>["layer"], n: number) {
  const adding = layer.add(n, stretch(n * 10, n));
  const mesh = await meshAt(meshes.length + 1);
  mesh.finish();
  expect(await adding).toEqual({ kind: "loaded" });
  return mesh;
}

describe("the splat layer", () => {
  // Why: Spark is megabytes; a page that makes the layer before a file is
  // picked must not pay for it.
  it("fetches Spark at the first stretch, and once", async () => {
    const { layer, loadSpark } = layerWith();
    expect(loadSpark).not.toHaveBeenCalled();
    await loaded(layer, 1);
    await loaded(layer, 2);
    expect(loadSpark).toHaveBeenCalledTimes(1);
    expect(renderers).toHaveLength(1);
  });

  // Why: an SPZ was taken apart when it was read. Read once more it would
  // cost a phone the time and the memory twice; and Spark must not take its
  // bytes for a PLY.
  it("draws what was read already, and does not read the file again", async () => {
    const { layer } = layerWith();
    const decoded = {} as NonNullable<StretchSplat["decoded"]>;
    const adding = layer.add(1, { ...stretch(5), decoded });
    const mesh = await meshAt(1);
    mesh.finish();
    expect(await adding).toEqual({ kind: "loaded" });
    expect(mesh.options).toEqual({ extSplats: decoded });
  });

  // Why: the splats were trained with one order, by depth along the view.
  // Spark's own default is another, by distance from the eye: in a small room
  // it puts what stands behind a wall in front of it.
  it("draws the splats in the order they were trained in", async () => {
    const { layer } = layerWith();
    await loaded(layer, 1);
    expect(renderers[0]!.options.sortRadial).toBe(false);
  });

  // Why: depth along the view changes with every turn, and Spark sorts anew
  // only after 2.6 degrees: a slow turn would jump from order to order, and
  // one that ends sooner keep a wrong one.
  it("has the splats sorted anew after a small turn, and only then", async () => {
    const { layer, onChange } = layerWith();
    await loaded(layer, 1);
    const spark = renderers[0]!;
    onChange.mockClear();
    spark.seenFrom(0);
    spark.seenFrom(0.3);
    expect(spark.sortedDir.z).toBe(-1);
    expect(onChange).not.toHaveBeenCalled();
    spark.seenFrom(0.7);
    // No direction is near this one, so Spark takes the view as changed.
    expect(spark.sortedDir.length()).toBe(0);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  // Why: the viewer lifts its cover on `settled`. A frame that has just been
  // found turned away from its order is not in order.
  it("is not settled between a turn and the sort it asks for", async () => {
    const { layer } = layerWith();
    const mesh = await loaded(layer, 1);
    const spark = renderers[0]!;
    spark.frame(mesh);
    expect(layer.settled(1)).toBe(true);
    spark.seenFrom(0.7);
    expect(layer.settled(1)).toBe(false);
    // Spark notes the direction it sorts for.
    spark.sortedDir.set(0, 0, -1);
    expect(layer.settled(1)).toBe(true);
  });

  // Why: each load running beside another takes a worker of its own, which
  // keeps the memory of the largest file it ever read.
  it("loads one stretch at a time, in order", async () => {
    const { layer } = layerWith();
    const first = layer.add(1, stretch(5));
    const second = layer.add(2, stretch(6));
    (await meshAt(1)).finish();
    await first;
    (await meshAt(2)).finish();
    await second;
    expect(meshes.map((m) => m.bytes)).toEqual([5, 6]);
    // Never two before the first was done.
    const { layer: other } = layerWith();
    void other.add(1, stretch(5));
    void other.add(2, stretch(6));
    await meshAt(3);
    await new Promise((resolve) => setTimeout(resolve));
    expect(meshes).toHaveLength(3);
  });

  // Why: Spark's mesh keeps the options it was made with for as long as it
  // lives, and with them the whole PLY: 22 MB for 400,000 splats, beside
  // the copy it draws from.
  it("does not keep a stretch's PLY once it is loaded", async () => {
    const { layer } = layerWith();
    const mesh = await loaded(layer, 1);
    expect(mesh.bytes).toBe(10);
    expect(mesh.options.fileBytes).toBeUndefined();
  });

  it("counts the splats and the box of what is shown", async () => {
    const { layer } = layerWith();
    expect(layer.stats()).toEqual({
      stretches: [],
      splatsShown: 0,
      bounds: null,
    });
    await loaded(layer, 1);
    await loaded(layer, 4);
    expect(layer.stats()).toMatchObject({
      stretches: [
        { number: 1, splats: 10, shown: true },
        { number: 4, splats: 40, shown: true },
      ],
      splatsShown: 50,
      bounds: { min: [1, 0, 0], max: [5, 2, 3] },
    });
    layer.setShown(4, false);
    expect(layer.stats()).toMatchObject({
      splatsShown: 10,
      bounds: { min: [1, 0, 0], max: [2, 2, 3] },
    });
  });

  // Why: "loaded" is not "in the picture": Spark sorts in a worker first,
  // and frames until then are empty.
  it("says a stretch is drawn only once a frame held it", async () => {
    const { layer } = layerWith();
    const first = await loaded(layer, 1);
    const second = await loaded(layer, 2);
    const settled = vi.fn();
    void layer.drawn(2).then(settled);
    renderers[0]!.frame();
    renderers[0]!.frame(first);
    // The frame held the first stretch, so only that one is drawn.
    expect(await layer.drawn(1)).toBe(true);
    expect(settled).not.toHaveBeenCalled();
    renderers[0]!.frame(first, second);
    expect(await layer.drawn(2)).toBe(true);
  });

  // Why: one stretch turns into the next while a person walks over the seam.
  // One that is faded out costs nothing only when it is not drawn at all.
  it("fades a stretch, also before it is loaded, and leaves out a clear one", async () => {
    const { layer, onChange } = layerWith();
    const adding = layer.add(1, stretch(5));
    layer.setOpacity(1, 0);
    const mesh = await meshAt(1);
    mesh.finish();
    await adding;
    expect(mesh.visible).toBe(false);
    onChange.mockClear();
    layer.setOpacity(1, 0.4);
    expect([mesh.visible, mesh.opacity]).toEqual([true, 0.4]);
    expect(onChange).toHaveBeenCalledTimes(1);
    // Said again it is no news: every frame says it.
    layer.setOpacity(1, 0.4);
    expect(onChange).toHaveBeenCalledTimes(1);
    layer.setShown(1, false);
    layer.setOpacity(1, 1);
    expect(mesh.visible).toBe(false);
  });

  // Why: after a leap to another place the picture still shows the old
  // order, or nothing of the new stretch; a page lifts its cover only once
  // the stretch is in the picture and nothing is left to sort.
  it("says when a stretch is in the picture and sorted for this view", async () => {
    const { layer } = layerWith();
    const mesh = await loaded(layer, 1);
    const spark = renderers[0]!;
    expect(layer.settled(1)).toBe(false);
    spark.frame(mesh);
    expect(layer.settled(1)).toBe(true);
    spark.sorting = true;
    expect(layer.settled(1)).toBe(false);
    spark.sorting = false;
    spark.sortDirty = true;
    expect(layer.settled(1)).toBe(false);
    expect(layer.settled(7)).toBe(false);
  });

  it("asks for a new picture on every change, Spark's own included", async () => {
    const { layer, onChange } = layerWith();
    await loaded(layer, 1);
    for (const change of [
      () => layer.setShown(1, false),
      () => renderers[0]!.options.onDirty?.(),
      () => layer.remove(1),
    ]) {
      onChange.mockClear();
      change();
      expect(onChange).toHaveBeenCalled();
    }
  });

  it("keeps a stretch hidden that was hidden while it loaded", async () => {
    const { layer } = layerWith();
    const adding = layer.add(1, stretch(5));
    layer.setShown(1, false);
    const mesh = await meshAt(1);
    mesh.finish();
    await adding;
    expect(mesh.visible).toBe(false);
    expect(layer.stats().splatsShown).toBe(0);
  });

  // Why: a removed stretch that still arrives would sit in the scene with
  // nobody able to take it out.
  it("drops a stretch removed while it loads, and frees it", async () => {
    const { layer } = layerWith();
    const adding = layer.add(1, stretch(5));
    const drawn = layer.drawn(1);
    const mesh = await meshAt(1);
    layer.remove(1);
    mesh.finish();
    expect(await adding).toEqual({ kind: "removed" });
    expect(await drawn).toBe(false);
    expect(mesh.dispose).toHaveBeenCalled();
    expect(layer.group.children).not.toContain(mesh);
  });

  it("removes a loaded stretch from the scene and frees it", async () => {
    const { layer } = layerWith();
    const mesh = await loaded(layer, 1);
    layer.remove(1);
    expect(mesh.dispose).toHaveBeenCalledTimes(1);
    expect(layer.group.children).not.toContain(mesh);
    expect(layer.stats().stretches).toEqual([]);
    expect(() => layer.remove(1)).toThrow(RangeError);
  });

  // Why: one stretch the renderer refuses must not stop the ones behind it,
  // and may be tried again under its number.
  it("reports a stretch Spark cannot load, and goes on", async () => {
    const { layer } = layerWith();
    const bad = layer.add(1, stretch(5));
    const good = layer.add(2, stretch(6));
    const badMesh = await meshAt(1);
    badMesh.fail("no splats");
    expect(await bad).toEqual({ kind: "failed", reason: "no splats" });
    expect(badMesh.dispose).toHaveBeenCalled();
    (await meshAt(2)).finish();
    expect(await good).toEqual({ kind: "loaded" });
    await loaded(layer, 1);
  });

  // Why: the library comes over the network; a phone that was offline for a
  // moment must not need a reload of the page.
  it("fetches Spark again after a fetch that failed", async () => {
    const loadSpark = vi
      .fn(() => Promise.resolve(FAKE))
      .mockRejectedValueOnce(new Error("offline"));
    const { layer } = layerWith(loadSpark);
    expect(await layer.add(1, stretch(5))).toEqual({
      kind: "failed",
      reason: "offline",
    });
    await loaded(layer, 1);
    expect(loadSpark).toHaveBeenCalledTimes(2);
  });

  // Why: Spark compiles its WebAssembly by itself while its script loads.
  // Where a page's policy refuses that, no load of Spark's ever ends, so
  // the layer has to find out before.
  it("reports a browser that refuses WebAssembly, and fetches nothing", async () => {
    const compile = vi
      .spyOn(WebAssembly, "compile")
      .mockRejectedValueOnce(new WebAssembly.CompileError("refused by policy"));
    const { layer, loadSpark } = layerWith();
    expect(await layer.add(1, stretch(5))).toEqual({
      kind: "failed",
      reason: "refused by policy",
    });
    expect(loadSpark).not.toHaveBeenCalled();
    await loaded(layer, 1);
    expect(compile).toHaveBeenCalledTimes(2);
  });

  // Why: a load of Spark's may never end (its worker did not start, or
  // died). Closing the file and opening it again makes a new layer, which
  // must not wait behind it.
  it("loads beside a load of a disposed layer that never ends", async () => {
    const { layer } = layerWith();
    void layer.add(1, stretch(5));
    await meshAt(1);
    layer.dispose();
    const { layer: next } = layerWith();
    await loaded(next, 1);
    expect(next.stats().splatsShown).toBe(10);
  });

  it("refuses a number that is there already, or not there", async () => {
    const { layer } = layerWith();
    await loaded(layer, 1);
    await expect(layer.add(1, stretch(5))).rejects.toThrow(RangeError);
    expect(() => layer.setShown(2, true)).toThrow(RangeError);
    expect(() => layer.drawn(2)).toThrow(RangeError);
  });

  it("frees everything on dispose, a stretch still loading too", async () => {
    const { layer } = layerWith();
    const parent = new Object3D().add(layer.group);
    const mesh = await loaded(layer, 1);
    const adding = layer.add(2, stretch(5));
    const late = await meshAt(2);
    layer.dispose();
    layer.dispose();
    late.finish();
    expect(await adding).toEqual({ kind: "removed" });
    for (const m of [mesh, late]) expect(m.dispose).toHaveBeenCalledTimes(1);
    expect(renderers[0]!.dispose).toHaveBeenCalledTimes(1);
    expect(parent.children).toEqual([]);
    expect(layer.group.children).toEqual([]);
    // A file read to its end after its picture was closed.
    expect(await layer.add(3, stretch(5))).toEqual({ kind: "removed" });
  });

  it("starts nothing when it is disposed while Spark is fetched", async () => {
    let arrive = (_: Spark): void => {};
    const library = new Promise<Spark>((resolve) => (arrive = resolve));
    const { layer } = layerWith(vi.fn(() => library));
    const adding = layer.add(1, stretch(5));
    await Promise.resolve();
    layer.dispose();
    arrive(FAKE);
    expect(await adding).toEqual({ kind: "removed" });
    expect(renderers).toHaveLength(0);
    expect(meshes).toHaveLength(0);
  });
});
