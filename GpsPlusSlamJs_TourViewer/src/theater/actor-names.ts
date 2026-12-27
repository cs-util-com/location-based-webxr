/**
 * When two who play have the same name, and which one is free.
 *
 * Sidecar: `actor-names.ts.md`.
 */

import { nameKey } from "./script-text";

/** Whether two names are one to whoever reads them. */
export const namedLike = (a: string, b: string): boolean =>
  nameKey(a) === nameKey(b);

/** `name`, with a number when one of `taken` is like it. */
export function freeName(name: string, taken: readonly string[]): string {
  let free = name;
  // By letters: half of one could not be stored.
  const short = [...name].slice(0, 36).join("").trimEnd();
  for (let n = 2; taken.some((one) => namedLike(one, free)); n++) {
    free = `${short} ${n}`;
  }
  return free;
}
