/**
 * A tiny splat package built from made-up splats, for the splat view's
 * check page and its tests: a PLY written splat by splat, and the file the
 * splat page's own writer (`packSplats`) makes of it. No recording and
 * no photo is in it.
 *
 * @see tiny-package.ts.md
 */

import {
  PACKAGE_FORMAT,
  PACKAGE_VERSIONS,
  type PackageManifest,
  type PackageStretch,
  stretchPath,
  type WalkedLine,
} from "../../splat-view/splat-package-format.js";
import { packSplats } from "../../splat-trainer/save-package.js";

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

/** A finished, good stretch, 30 m long. */
const goodStretch = (index: number, hasSplat: boolean): PackageStretch => ({
  number: index + 1,
  fromM: index * 30,
  toM: (index + 1) * 30,
  photos: 40,
  attempts: 1,
  verdict: "good",
  marked: false,
  reasons: [],
  atCameraDb: 25,
  heldOutDb: 24,
  ...(hasSplat
    ? {
        splat: stretchPath(index + 1),
        version: "first",
        positions: "recorded",
      }
    : { splat: null }),
});

/**
 * A package of these PLYs, one stretch per entry; null is a finished stretch
 * without a splat. `trainer` "practice" makes the placeholder file that earlier
 * versions could save; `line` is the walked line, none if absent; `measured`
 * are the lines measured in a stretch, by its number.
 */
export function tinyPackage(
  plys: readonly (ArrayBuffer | null)[],
  trainer: PackageManifest["trainer"] = "gpu",
  line: WalkedLine | null = null,
  measured: Readonly<Record<number, PackageStretch["measurements"]>> = {},
): Promise<Blob> {
  const splats = new Map(
    plys.flatMap((ply, i) =>
      ply === null ? [] : [[i + 1, new Blob([ply])] as const],
    ),
  );
  return packSplats(
    {
      format: PACKAGE_FORMAT,
      version: PACKAGE_VERSIONS.ply,
      trainer,
      placeholder: trainer === "practice",
      walk: null,
      line,
      stretches: plys.map((ply, i) => {
        const measurements = measured[i + 1];
        const stretch = goodStretch(i, ply !== null);
        return measurements === undefined
          ? stretch
          : { ...stretch, measurements };
      }),
    },
    splats,
  );
}
