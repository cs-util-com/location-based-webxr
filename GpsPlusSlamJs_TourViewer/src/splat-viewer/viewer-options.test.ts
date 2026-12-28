/**
 * Why this test matters: the number of stretches is what a trial on a phone
 * changes, by hand, in the address. A typing error must not turn into "none",
 * which would load nothing for ever.
 */
import { expect, it } from "vitest";

import { viewerOptions } from "./viewer-options.js";

it.each<[string, boolean, number]>([
  ["", true, 2],
  ["", false, 5],
  ["?stretches=3", true, 3],
  ["?stretches=0", true, 2],
  ["?stretches=-1", true, 2],
  ["?stretches=1.5", true, 2],
  ["?stretches=all", false, 5],
])("%s on a phone %s holds %d stretches", (search, phone, keep) => {
  expect(viewerOptions(search, phone)).toEqual({ keep, handOver: null });
});

// Why: the trainer page may still be training in the other tab, with its own
// stretches on the same graphics card. What both together take was never
// measured, so the viewer keeps to the least that walks over a seam.
it.each<[string, boolean, number]>([
  ["?from=0a1b", false, 2],
  ["?from=0a1b", true, 2],
  ["?from=0a1b&stretches=4", false, 2],
  ["?from=0a1b&stretches=1", false, 1],
  ["?from=<b>", false, 5],
])("%s on a phone %s holds at most %d stretches", (search, phone, keep) => {
  expect(viewerOptions(search, phone).keep).toBe(keep);
});

it("knows which walk is handed over", () => {
  const of = (search: string) => viewerOptions(search, false).handOver;
  expect(of("?from=0a1b&stretch=3")).toEqual({ from: "0a1b", stretch: 3 });
  expect(of("?from=0a1b")).toEqual({ from: "0a1b", stretch: null });
  expect(of("?from=<b>")).toBeNull();
});

// Why: the address is typed or cut short by hand; a version nobody knows must
// open the stretch as it would be saved, not nothing.
it("reads the version of the stretch, and leaves out one it does not know", () => {
  const of = (search: string) => viewerOptions(search, true).handOver;
  expect(of("?from=0a&stretch=2&version=sharper")).toEqual({
    from: "0a",
    stretch: 2,
    version: "sharper",
  });
  expect(of("?from=0a&stretch=2&version=best")).toEqual({
    from: "0a",
    stretch: 2,
  });
});
