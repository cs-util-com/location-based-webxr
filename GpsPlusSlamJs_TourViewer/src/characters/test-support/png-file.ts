/** Test-only: PNG files made of their chunks, without a picture. */

import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";

/** One chunk with its checksum. */
export function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
/** A PNG of a header, `extra` and the end: enough for what reads chunks. */
export function png(
  w: number,
  h: number,
  colorType = 6,
  extra: Uint8Array[] = [],
): Uint8Array {
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, w);
  new DataView(ihdr.buffer).setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  return concat([
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    ...extra,
    chunk("IEND", new Uint8Array(0)),
  ]);
}
/** A character file of the form that keeps the lower row in a chunk of its own:
 *  `lowerPng` before the end of `file`. */
export function withLowerRowChunk(
  file: Uint8Array,
  lowerPng: Uint8Array,
): Uint8Array {
  const end = file.length - 12;
  return concat([
    file.subarray(0, end),
    chunk("gpLr", lowerPng),
    file.subarray(end),
  ]);
}
