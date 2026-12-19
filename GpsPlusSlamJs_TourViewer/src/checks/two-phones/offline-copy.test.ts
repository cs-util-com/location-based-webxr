/**
 * Why these tests matter: outdoors there is no second chance to load a
 * missing file. The host forwards one spelling of the address to the other,
 * so both have to be kept, whichever was opened.
 */
import { describe, expect, it } from "vitest";

import { loadedFiles, pageAddresses } from "./offline-copy";

const BOTH = [
  "https://example.org/tour/two-phones-check",
  "https://example.org/tour/two-phones-check.html",
];

describe("pageAddresses", () => {
  it.each(["", ".html", ".html?from=mail#top"])(
    "names both spellings for an address ending in %j",
    (end) => {
      expect(
        pageAddresses(`https://example.org/tour/two-phones-check${end}`),
      ).toEqual(BOTH);
    },
  );
});

describe("loadedFiles", () => {
  it("takes the site's own files once, without the page itself", () => {
    const names = [
      "https://example.org/tour/assets/a.js",
      "https://example.org/tour/assets/zxing.wasm",
      "https://example.org/tour/assets/a.js",
      "https://example.org.evil.test/b.js",
      BOTH[0]!,
    ].map((name) => ({ name }));
    expect(loadedFiles(names, BOTH[1]!)).toEqual([
      "https://example.org/tour/assets/a.js",
      "https://example.org/tour/assets/zxing.wasm",
    ]);
  });
});
