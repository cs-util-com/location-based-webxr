/**
 * Reads what this page needs of a splat PLY (binary little-endian, float
 * properties, as the trainer saves it) and writes a small copy of chosen rows.
 */

const FIELDS = [
  "x", "y", "z",
  "f_dc_0", "f_dc_1", "f_dc_2",
  "opacity",
  "scale_0", "scale_1", "scale_2",
  "rot_0", "rot_1", "rot_2", "rot_3",
];
const SH0 = 0.28209479177387814;

/**
 * @returns {{ count, stride, body: DataView, at: number[], points: Float32Array }}
 *   `at[k]` is the byte offset of FIELDS[k] in a row; `points` is x y z per splat.
 */
export function parsePly(buffer) {
  const head = new TextDecoder("latin1").decode(
    new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16384)),
  );
  const end = /end_header\r?\n/.exec(head);
  if (!head.startsWith("ply") || end === null) throw new Error("not a splat file");
  if (!/format binary_little_endian/.test(head)) throw new Error("not a splat file this page can read");
  const text = head.slice(0, end.index);
  const count = Number(/element vertex (\d+)/.exec(text)?.[1] ?? NaN);
  const props = [...text.matchAll(/^property (\S+) (\S+)/gm)].map((m) => [m[1], m[2]]);
  if (!Number.isFinite(count) || props.some(([type]) => type !== "float" && type !== "float32")) {
    throw new Error("not a splat file this page can read");
  }
  const at = FIELDS.map((f) => props.findIndex(([, name]) => name === f) * 4);
  if (at.some((o) => o < 0)) throw new Error("not a splat file this page can read");
  const stride = props.length * 4;
  const start = end.index + end[0].length;
  if (buffer.byteLength < start + count * stride) throw new Error("the splat file is shorter than it says");
  const body = new DataView(buffer, start);
  const points = new Float32Array(count * 3);
  for (let i = 0, o = 0; i < count; i++, o += stride) {
    points[i * 3] = body.getFloat32(o + at[0], true);
    points[i * 3 + 1] = body.getFloat32(o + at[1], true);
    points[i * 3 + 2] = body.getFloat32(o + at[2], true);
  }
  return { count, stride, body, at, points };
}

/** One splat in plain numbers: colour and opacity 0..1, sizes in metres. */
export function readSplat(ply, i, out) {
  const o = i * ply.stride;
  const f = (k) => ply.body.getFloat32(o + ply.at[k], true);
  out.x = f(0);
  out.y = f(1);
  out.z = f(2);
  out.r = Math.min(1, Math.max(0, 0.5 + SH0 * f(3)));
  out.g = Math.min(1, Math.max(0, 0.5 + SH0 * f(4)));
  out.b = Math.min(1, Math.max(0, 0.5 + SH0 * f(5)));
  out.a = 1 / (1 + Math.exp(-f(6)));
  out.sx = Math.exp(f(7));
  out.sy = Math.exp(f(8));
  out.sz = Math.exp(f(9));
  const [w, x, y, z] = [f(10), f(11), f(12), f(13)];
  const n = Math.hypot(w, x, y, z) || 1;
  out.qw = w / n;
  out.qx = x / n;
  out.qy = y / n;
  out.qz = z / n;
  return out;
}

/** A new PLY from `[ply, rowIndex]` pairs, sizes multiplied by `grow`. */
export function writePly(rows, grow = 1) {
  const head = new TextEncoder().encode(
    ["ply", "format binary_little_endian 1.0", `element vertex ${rows.length}`]
      .concat(FIELDS.map((f) => `property float ${f}`), "end_header")
      .join("\n") + "\n",
  );
  const out = new ArrayBuffer(head.length + rows.length * FIELDS.length * 4);
  new Uint8Array(out).set(head);
  const view = new DataView(out, head.length);
  const more = Math.log(grow);
  let p = 0;
  for (const [ply, i] of rows) {
    for (let k = 0; k < FIELDS.length; k++, p += 4) {
      const v = ply.body.getFloat32(i * ply.stride + ply.at[k], true);
      view.setFloat32(p, k >= 7 && k <= 9 ? v + more : v, true);
    }
  }
  return out;
}
