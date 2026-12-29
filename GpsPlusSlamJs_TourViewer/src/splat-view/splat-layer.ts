/**
 * Draws a splat package's stretches with Spark: a three.js group a page
 * adds to its own scene. This is the only module that names Spark, and it
 * does so through `import()`, at the first stretch: Spark is a 3 MB script
 * with WebAssembly in it, which no page that shows no splat may load.
 *
 * @see splat-layer.ts.md
 */

import type {
  ExtSplats,
  SparkRenderer,
  SplatMesh,
  SplatMeshOptions,
} from "@sparkjsdev/spark";
import type * as SparkModule from "@sparkjsdev/spark";
import { type Camera, Group, Vector3, type WebGLRenderer } from "three";

import type { StretchSplat } from "./read-splat-package.js";
import type { SplatBounds } from "./splat-bounds.js";

/** The part of Spark this module uses. */
export type Spark = Pick<
  typeof SparkModule,
  "SparkRenderer" | "SplatMesh" | "SplatFileType"
>;

/** What Spark read in a splat file. */
export interface DecodedSplat {
  /** Ready to draw: handed to the layer as a stretch's `decoded`. */
  readonly splats: ExtSplats;
  readonly positions: readonly Readonly<[number, number, number]>[];
  /** 0 to 1. */
  readonly opacities: readonly number[];
}
/** Rejects for a file that Spark cannot read. */
export type DecodeSplat = (spz: ArrayBuffer) => Promise<DecodedSplat>;

export interface SplatLayerOptions {
  /** The renderer that will draw the scene the group is in. */
  readonly renderer: WebGLRenderer;
  /**
   * The picture is out of date: render the scene again, once, soon (not
   * inside this call). Called several times while a stretch appears.
   */
  readonly onChange: () => void;
  /** For tests: where Spark comes from. */
  readonly loadSpark?: () => Promise<Spark>;
}

/** How adding a stretch ended: `removed` before it was loaded (or the layer
 *  disposed), or `failed` with the renderer's reason, for a log. */
type StretchLoad =
  | { readonly kind: "loaded" }
  | { readonly kind: "removed" }
  | { readonly kind: "failed"; readonly reason: string };

interface SplatLayerStats {
  /** The loaded stretches, in the order they were added. */
  readonly stretches: readonly {
    readonly number: number;
    readonly splats: number;
    readonly shown: boolean;
    readonly bounds: SplatBounds;
  }[];
  /** Splats of the loaded stretches that are shown. */
  readonly splatsShown: number;
  /** The box around the shown stretches' boxes, or null without any. */
  readonly bounds: SplatBounds | null;
}

export interface SplatLayer {
  readonly group: Group;
  /** Loads a stretch, shown unless hidden meanwhile. Never rejects for a
   *  bad stretch; a RangeError for a number that is already there. */
  add(number: number, stretch: StretchSplat): Promise<StretchLoad>;
  setShown(number: number, shown: boolean): void;
  /** How much of a stretch is seen, 0 to 1; 1 until it is set. */
  setOpacity(number: number, opacity: number): void;
  remove(number: number): void;
  /** Resolves true once a rendered frame held the stretch, false when it
   *  is removed before that. A hidden stretch is not drawn. */
  drawn(number: number): Promise<boolean>;
  /** Whether the last frame held the stretch, sorted for that frame's view.
   *  False for a number that is not there. */
  settled(number: number): boolean;
  stats(): SplatLayerStats;
  dispose(): void;
}

interface Entry {
  readonly number: number;
  readonly bounds: SplatBounds;
  shown: boolean;
  opacity: number;
  removed: boolean;
  /** Null until it is loaded. */
  mesh: SplatMesh | null;
  readonly drawn: Promise<boolean>;
  readonly settleDrawn: (drawn: boolean) => void;
}

/** The smallest WebAssembly module there is: its magic number and version. */
const EMPTY_WASM = Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0);

/** Below this a stretch is not drawn at all: it would cost as much as a
 *  full one, and nobody would see it. */
const CLEAR = 0.01;

/** A turn of this much since the last sort asks for a new one: half a
 *  degree. Spark alone waits for 2.6. */
const TURNED = Math.cos((0.5 * Math.PI) / 180);

const around = (a: SplatBounds, b: SplatBounds): SplatBounds => ({
  min: [
    Math.min(a.min[0], b.min[0]),
    Math.min(a.min[1], b.min[1]),
    Math.min(a.min[2], b.min[2]),
  ],
  max: [
    Math.max(a.max[0], b.max[0]),
    Math.max(a.max[1], b.max[1]),
    Math.max(a.max[2], b.max[2]),
  ],
});

/** Spark compiles its own module unasked and tells nobody when that is
 *  refused: every load then waits for ever. This one rejects. */
const compiles = (): Promise<unknown> => WebAssembly.compile(EMPTY_WASM);

/** Spark's reader of SPZ files. Rejects where Spark cannot be had. */
export async function splatDecoder(
  loadSpark: () => Promise<
    Pick<typeof SparkModule, "ExtSplats" | "SplatFileType">
  > = () => import("@sparkjsdev/spark"),
): Promise<DecodeSplat> {
  await compiles();
  const { ExtSplats, SplatFileType } = await loadSpark();
  return async (spz) => {
    const splats = new ExtSplats({
      ...{ fileBytes: spz, fileType: SplatFileType.SPZ },
    });
    await splats.initialized;
    const positions: [number, number, number][] = [];
    const opacities: number[] = [];
    for (let i = 0; i < splats.numSplats; i++) {
      const { center, opacity } = splats.getSplat(i);
      positions.push([center.x, center.y, center.z]);
      opacities.push(opacity);
    }
    return { splats, positions, opacities };
  };
}

export function createSplatLayer({
  renderer,
  onChange,
  loadSpark = () => import("@sparkjsdev/spark"),
}: SplatLayerOptions): SplatLayer {
  const group = new Group();
  const entries = new Map<number, Entry>();
  let disposed = false;
  let spark: SparkRenderer | null = null;
  let library: Promise<Spark> | null = null;
  const looking = new Vector3();
  /** Ends when the stretch loading now is loaded: one at a time, because
   *  each parallel load costs a worker that keeps its memory. The layer's
   *  own: a load of Spark's may never end, and must not hold up the next
   *  layer. */
  let queue: Promise<unknown> = Promise.resolve();

  const entryOf = (number: number): Entry => {
    const entry = entries.get(number);
    if (entry === undefined) {
      throw new RangeError(`The layer has no stretch ${String(number)}`);
    }
    return entry;
  };

  /** Spark sorts in a worker: a stretch is in the picture only once the
   *  splats it draws from (`display`) were sorted with it. */
  const noteFrame = (): void => {
    for (const { node } of spark?.display.mapping ?? []) {
      for (const { mesh, settleDrawn } of entries.values()) {
        if (mesh === node) settleDrawn(true);
      }
    }
  };

  /** Depth along the view changes with every turn, and Spark sorts anew only
   *  after a large one. No direction is near zero, so Spark's next frame
   *  takes the view as changed. A sort still running asks for a frame when
   *  it ends, and the turn is looked at again then. */
  const noteTurn = (camera: Camera): void => {
    if (spark === null || spark.sorting || spark.sortDirty) return;
    if (camera.getWorldDirection(looking).dot(spark.sortedDir) >= TURNED) {
      return;
    }
    spark.sortedDir.set(0, 0, 0);
    onChange();
  };

  /** Puts what the entry says on its mesh. */
  const show = ({ mesh, shown, opacity }: Entry): void => {
    if (mesh === null) return;
    mesh.visible = shown && opacity > CLEAR;
    mesh.opacity = opacity;
  };

  const startSpark = async (): Promise<Spark> => {
    await compiles();
    const loaded = await loadSpark();
    if (!disposed) {
      spark = new loaded.SparkRenderer({
        renderer,
        onDirty: onChange,
        // Its level of detail is not used, and would start a worker.
        enableLod: false,
        // By depth along the view, as the trainer sorts; see the sidecar.
        sortRadial: false,
      });
      spark.onAfterRender = (_renderer, _scene, camera) => {
        noteFrame();
        noteTurn(camera);
      };
      group.add(spark);
    }
    return loaded;
  };

  const load = async (
    entry: Entry,
    { bytes, decoded }: Pick<StretchSplat, "bytes" | "decoded">,
  ): Promise<StretchLoad> => {
    if (entry.removed) return { kind: "removed" };
    let mesh: SplatMesh | null = null;
    try {
      library ??= startSpark();
      const { SplatMesh, SplatFileType } = await library;
      if (!entry.removed) {
        const options: SplatMeshOptions =
          decoded === undefined
            ? {
                fileBytes: bytes,
                fileType: SplatFileType.PLY,
                // Full 32-bit positions; see the sidecar.
                extSplats: true,
              }
            : { extSplats: decoded };
        mesh = new SplatMesh(options);
        await mesh.initialized;
        // The mesh keeps its options, and with them the whole PLY.
        delete options.fileBytes;
      }
    } catch (error) {
      mesh?.dispose();
      // A library that did not arrive may arrive the next time.
      if (spark === null) library = null;
      remove(entry);
      return {
        kind: "failed",
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    if (mesh === null || entry.removed) {
      mesh?.dispose();
      return { kind: "removed" };
    }
    entry.mesh = mesh;
    show(entry);
    group.add(mesh);
    onChange();
    return { kind: "loaded" };
  };

  const remove = (entry: Entry): void => {
    if (entry.removed) return;
    entry.removed = true;
    entries.delete(entry.number);
    entry.settleDrawn(false);
    if (entry.mesh !== null) {
      group.remove(entry.mesh);
      entry.mesh.dispose();
      entry.mesh = null;
    }
  };

  return {
    group,
    add: async (number, stretch) => {
      if (disposed) return { kind: "removed" };
      if (entries.has(number)) {
        throw new RangeError(`Stretch ${String(number)} is there already`);
      }
      let settleDrawn: Entry["settleDrawn"] = () => undefined;
      const drawn = new Promise<boolean>((resolve) => {
        settleDrawn = resolve;
      });
      const entry: Entry = {
        number,
        bounds: stretch.bounds,
        shown: true,
        opacity: 1,
        removed: false,
        mesh: null,
        drawn,
        settleDrawn,
      };
      entries.set(number, entry);
      const loading = queue.then(() => load(entry, stretch));
      queue = loading;
      return loading;
    },
    setShown: (number, shown) => {
      const entry = entryOf(number);
      entry.shown = shown;
      show(entry);
      if (entry.mesh !== null) onChange();
    },
    setOpacity: (number, opacity) => {
      const entry = entryOf(number);
      if (entry.opacity === opacity) return;
      entry.opacity = opacity;
      show(entry);
      if (entry.mesh !== null) onChange();
    },
    remove: (number) => {
      remove(entryOf(number));
      onChange();
    },
    drawn: (number) => entryOf(number).drawn,
    settled: (number) => {
      const mesh = entries.get(number)?.mesh ?? null;
      return (
        spark !== null &&
        mesh !== null &&
        !spark.sorting &&
        !spark.sortDirty &&
        // Cleared by a turn that asked for a sort (`noteTurn`).
        spark.sortedDir.lengthSq() > 0 &&
        spark.display.mapping.some(({ node }) => node === mesh)
      );
    },
    stats: () => {
      const stretches = [...entries.values()].flatMap(
        ({ number, mesh, shown, bounds }) =>
          mesh === null
            ? []
            : [{ number, splats: mesh.numSplats, shown, bounds }],
      );
      const visible = stretches.filter((s) => s.shown);
      return {
        stretches,
        splatsShown: visible.reduce((sum, s) => sum + s.splats, 0),
        bounds: visible.reduce<SplatBounds | null>(
          (box, s) => (box === null ? s.bounds : around(box, s.bounds)),
          null,
        ),
      };
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const entry of [...entries.values()]) remove(entry);
      spark?.dispose();
      spark = null;
      group.clear();
      group.removeFromParent();
    },
  };
}
