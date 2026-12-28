/**
 * A tiny splat package built from made-up splats, for the splat view's
 * check page and its tests: a PLY written splat by splat, and the file the
 * trainer page's own writer (`buildPackage`) makes of it. No recording and
 * no photo is in it.
 *
 * @see tiny-package.ts.md
 */

import type { WalkedLine } from "../../splat-view/splat-package-format.js";
import { buildPackage } from "../../splat-trainer/save-package.js";
import {
  initialTrainerPageState,
  type TrainerPageState,
  type WindowState,
} from "../../splat-trainer/trainer-page-slice.js";

/** One made-up splat, round unless it has a `scale`. */
export interface TinySplat {
  readonly position: readonly [number, number, number];
  /** 0 to 1 per channel. */
  readonly colour: readonly [number, number, number];
  readonly radiusM: number;
  /** Times `radiusM` along the splat's own x, y and z; 1 each if absent. */
  readonly scale?: readonly [number, number, number];
  /** The splat's turn as a unit quaternion w, x, y, z; none if absent. */
  readonly turn?: readonly [number, number, number, number];
  /** 0 to 1; 0.95 if absent. */
  readonly opacity?: number;
}

/** The PLY's float properties, in the order a trained splat has them. */
export const SPLAT_PROPERTIES = [
  ...["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity"],
  ...["scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"],
];

/** The zeroth spherical harmonic: how a splat file stores a colour. */
const SH0 = 0.28209479177387814;
/** An opacity as the logit the file stores. */
const logit = (opacity: number): number => Math.log(opacity / (1 - opacity));

/** The splats as a binary little-endian PLY; `properties` can leave some
 *  of a splat's fields out, for a file that must be refused. */
export function plyOf(
  splats: readonly TinySplat[],
  properties: readonly string[] = SPLAT_PROPERTIES,
): ArrayBuffer {
  const head = new TextEncoder().encode(
    [
      "ply",
      "format binary_little_endian 1.0",
      `element vertex ${String(splats.length)}`,
      ...properties.map((name) => `property float ${name}`),
      "end_header\n",
    ].join("\n"),
  );
  const out = new Uint8Array(
    head.length + splats.length * properties.length * 4,
  );
  out.set(head);
  const view = new DataView(out.buffer, head.length);
  splats.forEach((splat, i) => {
    const { position, colour, radiusM } = splat;
    const { scale = [1, 1, 1], turn = [1, 0, 0, 0] } = splat;
    const { opacity = 0.95 } = splat;
    const row = [
      ...position,
      ...colour.map((c) => (c - 0.5) / SH0),
      logit(opacity),
      ...scale.map((times) => Math.log(radiusM * times)),
      ...turn,
    ];
    properties.forEach((name, k) => {
      view.setFloat32(
        (i * properties.length + k) * 4,
        row[SPLAT_PROPERTIES.indexOf(name)] ?? 0,
        true,
      );
    });
  });
  return out.buffer;
}

/** A finished, good stretch of the trainer page, 30 m long. */
const finishedStretch = (index: number): WindowState => ({
  id: `w${String(index)}`,
  index,
  fromM: index * 30,
  toM: (index + 1) * 30,
  frames: 40,
  status: "done",
  holdouts: 5,
  attempt: 1,
  lessMemory: false,
  timeScale: 1,
  memoryRanOut: false,
  progress: 1,
  secondsLeft: null,
  previewEveryS: null,
  stage: null,
  previews: 0,
  outcome: "finished",
  metrics: { atCameraDb: 25, heldOutDb: 24, photosUsed: 40 },
  judgement: { verdict: "good", reasons: [], say: "" },
  trainingS: 60,
  timing: null,
  decision: null,
  stepGain: 1,
  sharper: null,
});

/**
 * The package the trainer page would save for these PLYs, one stretch per
 * entry; null is a finished stretch without a splat. `trainer` "practice"
 * makes the placeholder file; `line` is the walked line, none if absent.
 */
export function tinyPackage(
  plys: readonly (ArrayBuffer | null)[],
  trainer: TrainerPageState["trainer"] = "gpu",
  line: WalkedLine | null = null,
): Promise<Blob> {
  const windows = plys.map((_, i) => finishedStretch(i));
  const splats = new Map<string, Blob>();
  plys.forEach((ply, i) => {
    if (ply !== null) splats.set(`w${String(i)}`, new Blob([ply]));
  });
  return buildPackage(
    {
      ...initialTrainerPageState(trainer),
      phase: "done",
      recording: { id: "r1", name: "made-up.zip", census: null, line },
      windows,
    },
    { splats },
  );
}
