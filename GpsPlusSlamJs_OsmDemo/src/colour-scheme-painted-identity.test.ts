import { createHash } from "node:crypto";
import { buildGroundTint, enuFrameAt } from "osm-h3";
import { describe, expect, it } from "vitest";

import { COLOUR_SCHEMES } from "./colour-schemes.js";

/**
 * WHY THIS TEST MATTERS. The painted scheme's tones live in the library's
 * painted city palette, and the scheme spreads it. Every pixel the scheme
 * paints comes from its value: the city colours `buildCity` bakes, the
 * ground tint palette the renderer uploads, the plates and the trim. The
 * digests pin those bytes, so a change in the library's palette that alters
 * what the page draws fails here. A retune of the look moves them on purpose
 * and is the only reason to record them again.
 */

/** A JSON-ready copy: maps as entry lists, object keys sorted. */
function canonical(value: unknown): unknown {
  if (value instanceof Map) {
    const entries = [...(value as Map<unknown, unknown>)];
    return entries.map(([k, v]): unknown[] => [k, canonical(v)]);
  }
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value === "number" && !Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return Object.keys(record)
      .sort()
      .map((key) => [key, canonical(record[key])]);
  }
  return value;
}

function digest(bytes: Uint8Array | string): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 16);
}

describe("the painted scheme's buffers", () => {
  const painted = COLOUR_SCHEMES.painted;

  it("hold the scheme's every colour, byte for byte", () => {
    // The rules this scheme leaves off and the colours of the tracks are
    // asserted and left out of the digest, so what is added to every scheme
    // does not move it.
    const {
      houseColours,
      flatTownRoofs,
      tagSoftening,
      honourBarrierTags,
      trackBed,
      trackRail,
      ...city
    } = painted.city;
    expect([trackBed, trackRail]).toEqual([0x756b5f, 0x2b2826]);
    // Why: the page opens in this look, and a house in screen blue pulls the
    // eye out of a whole old town.
    expect(houseColours).toBe(true);
    expect(flatTownRoofs).toEqual([]);
    expect(tagSoftening).toBe(0);
    expect(honourBarrierTags).toBe(true);
    expect(digest(JSON.stringify(canonical({ ...painted, city })))).toBe(
      "1c760f2317fd03e4",
    );
  });

  it("upload the same ground tint palette, byte for byte", () => {
    const frame = enuFrameAt({ lat: 0, lng: 0 });
    const tint = buildGroundTint([], {
      ...painted.city,
      frame,
      window: { south: 0, west: 0, north: 0.001, east: 0.001 },
      looks: [painted.city],
    });
    const bytes = new Uint8Array(new Uint32Array(tint.palette).buffer);
    expect(digest(bytes)).toBe("479d05e9d69580c5");
    expect(tint.lookPalettes?.[0]).toEqual(tint.palette);
  });
});
