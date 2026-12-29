/**
 * A splat file (PLY) turned into the frame splat editors expect. Files of
 * other trainers have y down, so an editor such as SuperSplat turns whatever
 * it opens by half a turn about z; a splat with y up would stand on its head
 * there. Pure.
 *
 * @see editor-frame.ts.md
 */

import { readPly } from "../splat-trainer/ply-crop.js";

/** View-dependent colour numbers of a channel that half a turn about z
 *  negates, in the file's order: those of an odd order m. */
const NEGATED = [0, 2, 4, 6, 8, 10, 12, 14];

/** The same splats half a turn about z further; only numbers change places
 *  and signs, so nothing is rounded. A second call turns them back. Throws
 *  for a file that is no splat PLY. */
export function toEditorFrame(ply: ArrayBuffer): ArrayBuffer {
  const { count, header, headerBytes, stride } = readPly(ply);
  const names = [...header.matchAll(/^property float (\S+)$/gm)].map(
    (m) => m[1] ?? "",
  );
  const at = (name: string): number => {
    const k = names.indexOf(name);
    if (k < 0) throw new Error(`The splat file has no ${name}.`);
    return k * 4;
  };
  const own = names.filter((s) => s.startsWith("f_rest_")).length / 3;
  const negated = [
    ...["x", "y"].map(at),
    ...[0, 1, 2].flatMap((rgb) =>
      NEGATED.filter((k) => k < own).map((k) =>
        at(`f_rest_${String(rgb * own + k)}`),
      ),
    ),
  ];
  const [w, x, y, z] = [at("rot_0"), at("rot_1"), at("rot_2"), at("rot_3")];
  const out = ply.slice(0);
  const values = new DataView(out, headerBytes);
  for (let i = 0; i < count; i++) {
    const row = i * stride;
    const get = (k: number): number => values.getFloat32(row + k, true);
    const set = (k: number, v: number): void =>
      values.setFloat32(row + k, v, true);
    for (const k of negated) set(k, -get(k));
    const was = [get(w), get(x), get(y), get(z)] as const;
    set(w, -was[3]);
    set(x, -was[2]);
    set(y, was[1]);
    set(z, was[0]);
  }
  return out;
}
