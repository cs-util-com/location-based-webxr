/**
 * How many stretches of a saved splat are held, from the page's address. Pure.
 *
 * @see viewer-options.ts.md
 */

import { KEPT_STRETCHES } from "./near-stretches.js";

/** The most stretches held at once: `?stretches=N`; anything but a whole number
 *  from 1 counts as not given. */
export function keptStretches(search: string, phone: boolean): number {
  const n = Number(new URLSearchParams(search).get("stretches"));
  return Number.isInteger(n) && n >= 1
    ? n
    : KEPT_STRETCHES[phone ? "phone" : "computer"];
}
