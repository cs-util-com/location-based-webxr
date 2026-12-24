/**
 * Rows of random numbers that are the same on every device.
 *
 * @see draws.ts.md
 */

import { mulberry32 } from "../utils/mulberry32.js";

/** The next number of a row, from 0 up to but not including 1. */
export type Draw = () => number;

/** The row of a kind and a field under a seed. */
export function rowFor(seed: number, kind: string, field: string): Draw {
  const names = [kind, field].map(encodeURIComponent).join("/");
  return rowOfText(`${seed}/${names}`);
}

/** The row that starts at a text. Equal texts give equal rows. */
export function rowOfText(text: string): Draw {
  let state = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    state = Math.imul(state ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  // Texts that differ only at their end have states close to each other. One
  // step in between parts them.
  return mulberry32(mulberry32(state)() * 2 ** 32);
}
