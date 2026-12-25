import { describe, expect, it } from "vitest";
import { latLngToCell } from "h3-js";
import { acceptsBrotli, isTwinOf, twinObjectKey } from "./brotli-twin";
import { TILE_PREFIX } from "osm-h3/source/osm-tiles-routes";

// Why these tests matter: the twin is a second copy of a tile. A client that
// cannot read it must never be given it, and a copy of a file that is no
// longer the stored one must never be served.

describe("acceptsBrotli", () => {
  it.each([
    ["gzip, deflate, br", true],
    ["br", true],
    ["gzip,BR;q=0.5", true],
    ["gzip, deflate", false],
    ["gzip, br;q=0", false],
    ["gzip, br; q=0.000", false],
    ["identity", false],
    ["*", false],
    ["brotli, xbr", false],
    ["", false],
    [undefined, false],
    [null, false],
  ])("reads %j as %s", (value, expected) => {
    expect(acceptsBrotli(value)).toBe(expected);
  });
});

describe("twinObjectKey", () => {
  it("lies outside the paths the Worker serves and lists", () => {
    // Why: a twin under the tile prefix could be fetched, or counted, as if
    // it were a tile of its own.
    const key = twinObjectKey(latLngToCell(50.9384, 6.9598, 7));
    expect(key.startsWith(TILE_PREFIX)).toBe(false);
    expect(key.startsWith("state/")).toBe(false);
    // A new query schema leaves the old twins behind, as it does the tiles.
    expect(key).toContain(TILE_PREFIX);
  });
});

describe("isTwinOf", () => {
  const tile = { httpEtag: '"a"' };
  const br = { contentEncoding: "br" };
  it("takes only a brotli object made from that very file", () => {
    const made = (sourceEtag: string) => ({ customMetadata: { sourceEtag } });
    expect(isTwinOf({ httpMetadata: br, ...made('"a"') }, tile)).toBe(true);
    expect(isTwinOf({ httpMetadata: br, ...made('"b"') }, tile)).toBe(false);
    expect(isTwinOf({ httpMetadata: br }, tile)).toBe(false);
    expect(isTwinOf(made('"a"'), tile)).toBe(false);
  });
});
