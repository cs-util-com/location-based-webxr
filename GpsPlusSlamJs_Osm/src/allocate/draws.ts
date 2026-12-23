/**
 * Rows of random numbers that are the same on every device.
 *
 * @see draws.ts.md
 */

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
  state = mixed(state);
  return () => {
    const value = mixed(state) / 2 ** 32;
    state = (state + STEP) >>> 0;
    return value;
  };
}

const STEP = 0x6d2b79f5;

function mixed(state: number): number {
  const next = (state + STEP) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), next | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}
