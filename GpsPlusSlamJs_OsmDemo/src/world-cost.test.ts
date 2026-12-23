/**
 * Why these tests matter: the megabytes of a page with the globe are weighed
 * against a phone's data plan from this sum. Other servers may hide their
 * sizes, and a hidden size counted as 0 would make the globe look free.
 *
 * @see world-cost.ts.md
 */
import { describe, expect, it } from "vitest";

import { readDownloads } from "./world-cost.js";

const entry = (transferSize?: number, decodedBodySize?: number) =>
  ({ transferSize, decodedBodySize }) as unknown as PerformanceEntry;

describe("readDownloads", () => {
  it("sums what came over the line and counts what hides its size", () => {
    expect(
      readDownloads([
        entry(1300, 1000),
        // From the cache: its size is known, and nothing was sent.
        entry(0, 5000),
        // Another server's, without its leave to read the size.
        entry(0, 0),
        // A browser without the fields.
        entry(),
      ]),
    ).toEqual({ bytes: 1300, files: 2, unread: 2 });
  });

  it("is nothing for a page that loaded nothing", () => {
    expect(readDownloads([])).toEqual({ bytes: 0, files: 0, unread: 0 });
  });
});
