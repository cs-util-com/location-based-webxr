/**
 * Why this test matters: the number of stretches is what a trial on a phone
 * changes, by hand, in the address. A typing error must not turn into "none",
 * which would load nothing for ever.
 */
import { expect, it } from "vitest";

import { keptStretches } from "./viewer-options.js";

it.each<[string, boolean, number]>([
  ["", true, 2],
  ["", false, 5],
  ["?stretches=3", true, 3],
  ["?stretches=0", true, 2],
  ["?stretches=-1", true, 2],
  ["?stretches=1.5", true, 2],
  ["?stretches=all", false, 5],
])("%s on a phone %s holds %d stretches", (search, phone, keep) => {
  expect(keptStretches(search, phone)).toBe(keep);
});
