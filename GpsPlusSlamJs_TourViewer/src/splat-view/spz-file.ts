/**
 * A splat file (PLY) as an SPZ: about an eighth of the size, and the same to
 * the eye. The only module that knows the settings, and that names the
 * library. Pure; to be run in a worker (`spz.worker.ts`).
 *
 * @see spz-file.ts.md
 */

import createSpzModule, { type GaussianCloud } from "@adobe/spz";

import { readPly } from "../splat-trainer/ply-crop.js";

/** Bits a view-dependent colour number keeps, the first degree's and the
 *  others'. Fewer flatten the gloss, 8 add a third to the file for nothing
 *  one can see. */
const COLOUR_BITS = { sh1Bits: 6, shRestBits: 6 } as const;
const VERSION = 4;
/** Places are kept in 24 bits, 12 of them below the metre: farther out than
 *  this, m, one would land somewhere else. */
const FARTHEST_M = 2047;
/** Colour numbers a channel has for each degree, 0 to 3. */
const COLOUR_NUMBERS = [0, 3, 8, 15];

/** The PLY's splats as the library takes them. */
function cloudOf(ply: ArrayBuffer): GaussianCloud {
  const { count: n, header, headerBytes, stride } = readPly(ply);
  const names = [...header.matchAll(/^property float (\S+)$/gm)].map(
    (m) => m[1] ?? "",
  );
  const values = new DataView(ply, headerBytes);
  const columns = (wanted: readonly string[]): Float32Array => {
    const at = wanted.map((name) => {
      const k = names.indexOf(name);
      if (k < 0) throw new Error(`The splat file has no ${name}.`);
      return k * 4;
    });
    const out = new Float32Array(n * at.length);
    let o = 0;
    for (let i = 0; i < n; i++) {
      for (const k of at) out[o++] = values.getFloat32(i * stride + k, true);
    }
    return out;
  };
  const own = names.filter((s) => s.startsWith("f_rest_")).length / 3;
  const shDegree = COLOUR_NUMBERS.indexOf(own);
  if (shDegree < 0) {
    throw new Error(`The splat file has ${String(own)} colour numbers.`);
  }
  const positions = columns(["x", "y", "z"]);
  if (!positions.every((x) => Math.abs(x) <= FARTHEST_M)) {
    throw new Error("A splat is too far away for an SPZ.");
  }
  // The PLY has all of red first; the library wants the three side by side.
  const sh = Array.from({ length: own }, (_, k) =>
    [0, 1, 2].map((rgb) => `f_rest_${String(rgb * own + k)}`),
  ).flat();
  return {
    ...{ numPoints: n, shDegree, antialiased: false, extensions: [] },
    positions,
    scales: columns(["scale_0", "scale_1", "scale_2"]),
    rotations: columns(["rot_1", "rot_2", "rot_3", "rot_0"]),
    alphas: columns(["opacity"]),
    colors: columns(["f_dc_0", "f_dc_1", "f_dc_2"]),
    sh: columns(sh),
  };
}

/** Rejects where the splat cannot be kept in an SPZ, and where what was
 *  written does not read back with as many splats. */
export async function plyToSpz(
  ply: ArrayBuffer,
  createLibrary: typeof createSpzModule = createSpzModule,
): Promise<Uint8Array<ArrayBuffer>> {
  const cloud = cloudOf(ply);
  const library = await createLibrary();
  // The frame stays the recording's, as in the PLY: nothing is turned.
  const frame = library.CoordinateSystem.UNSPECIFIED;
  const spz = library.saveSpzToBuffer(cloud, {
    ...{ version: VERSION, from: frame },
    ...COLOUR_BITS,
  });
  const back = library.loadSpzFromBuffer(spz, { to: frame }).numPoints;
  if (back !== cloud.numPoints) {
    throw new Error(
      `The SPZ reads back with ${String(back)} splats in place of ${String(cloud.numPoints)}.`,
    );
  }
  return new Uint8Array(spz);
}
