import { gunzipSync } from "node:zlib";
import {
  buildTileQuery,
  cellToBoundingBox,
  OVERPASS_SELECT_KEYS,
} from "osm-h3/source/overpass-query";
import { describe, expect, it } from "vitest";
import { buildRegionTile } from "./region-tile";

// Why these tests matter: a built tile is kept by clients like any other, so
// it must be the object a fill would have stored, and a partial answer must
// never become one.

const CELL = "871f8309bffffff";
const NOW = Date.parse("2026-12-17T00:00:00Z");
const answer = (end = "\n\n  ]\n}\n"): string =>
  `{\n  "version": 0.6,\n  "osm3s": {\n    "timestamp_osm_base": "2026-12-16T21:21:18Z"\n  },\n  "elements": [\n\n{\n  "type": "node",\n  "id": 1\n}${end}`;

function server(body: string, status = 200) {
  const asked: { url: string; init: RequestInit }[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    asked.push({ url, init });
    return Promise.resolve(new Response(body, { status }));
  }) as unknown as typeof fetch;
  const deps = {
    endpoint: "http://127.0.0.1:1/api",
    fetchImpl,
    now: () => NOW,
  };
  return { asked, deps };
}

describe("buildRegionTile", () => {
  it("builds the object a fill stores, from the apps' own query", async () => {
    const { asked, deps } = server(answer());
    const tile = await buildRegionTile(CELL, deps);
    if ("failed" in tile) throw new Error(tile.failed);
    expect(tile.key).toBe(`osm/v3/${CELL}.json.gz`);
    expect(gunzipSync(tile.bytes).toString()).toBe(answer());
    expect(tile.rawBytes).toBe(answer().length);
    expect(tile.options).toEqual({
      httpMetadata: {
        contentType: "application/json",
        contentEncoding: "gzip",
        cacheControl: "public, max-age=86400",
      },
      customMetadata: {
        osmBase: "2026-12-16T21:21:18Z",
        filledAt: "2026-12-17T00:00:00.000Z",
        endpoint: "region-build",
        storedAs: "build-gzip",
        checked: "full",
        rawBytes: String(answer().length),
      },
    });
    const sent = new URLSearchParams(String(asked[0]?.init.body));
    expect(sent.get("data")).toBe(
      buildTileQuery(cellToBoundingBox(CELL), 180, OVERPASS_SELECT_KEYS),
    );
  });

  // The answer is checked twice, here and in the fill. A data time that is
  // too far ahead at the first look and not at the second would otherwise be
  // stored as plain text that says it is gzip.
  it("decides by one clock reading, so a refused answer stays refused", async () => {
    const { deps } = server(answer());
    const limit = Date.parse("2026-12-16T20:21:18Z");
    let later = 0;
    const ticking = { ...deps, now: () => limit - 1 + later++ };
    const tile = await buildRegionTile(CELL, ticking);
    if (!("failed" in tile)) {
      expect(gunzipSync(tile.bytes).toString()).toBe(answer());
    }
    expect(tile).toHaveProperty("failed");
  });

  // The Worker's fill checks only the start of a gzip answer; here the end
  // is at hand, so a timeout's partial answer must be caught.
  it("refuses a partial answer, a cut one, an error page and an HTTP error", async () => {
    const remark = answer(
      '\n\n  ],\n"remark": "runtime error: timed out"\n}\n',
    );
    const cases: [string, number, string][] = [
      [remark, 200, "remark 200"],
      [answer(""), 200, "incomplete 200"],
      ["<html>busy</html>", 200, "error-page 200"],
      ["", 504, "status 504"],
    ];
    for (const [body, status, failed] of cases) {
      expect(await buildRegionTile(CELL, server(body, status).deps)).toEqual({
        failed,
      });
    }
  });
});
