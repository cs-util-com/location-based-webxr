import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  clipRangeM,
  cloudShadowShares,
  cloudShadowHeightM,
  nearOverClouds,
  handedOver,
  handOverShare,
  holeHalfM,
  lookAtCentreShare,
  nearSceneShown,
  skirtPositions,
  wantsGlobe,
  WORLD_HAND_OVER as RULE,
  zoomRunDistanceM,
  zoomRunReachesAtS,
  WORLD_HAND_OVER,
} from "./world-hand-over.js";

describe("wantsGlobe", () => {
  it("shows the globe beyond 2 km and keeps it until the way back under 1.5 km", () => {
    expect(wantsGlobe("zoom", 2000, false)).toBe(false);
    expect(wantsGlobe("zoom", 2001, false)).toBe(true);
    expect(wantsGlobe("zoom", 1600, true)).toBe(true);
    expect(wantsGlobe("zoom", 1499, true)).toBe(false);
  });

  it("shows it at every distance with `on`", () => {
    expect(wantsGlobe("on", 5, false)).toBe(true);
  });
});

describe("the hand-over between 2 and 4 km", () => {
  it("leaves the city's own look below and reaches the globe's above, without a jump", () => {
    expect(handOverShare(2000)).toBe(0);
    expect(handOverShare(4000)).toBe(1);
    expect(handOverShare(3000)).toBeCloseTo(0.5, 9);
    let last = 0;
    for (let d = 2000; d <= 4000; d += 20) {
      const share = handOverShare(d);
      expect(share - last).toBeLessThan(0.02);
      expect(share).toBeGreaterThanOrEqual(last);
      last = share;
    }
  });

  it("takes the field of view from 55 to 50 degrees", () => {
    expect(handedOver(500, 55, 50)).toBe(55);
    expect(handedOver(8000, 55, 50)).toBe(50);
  });
});

describe("clipRangeM", () => {
  it("keeps the near plane before a ground seen from low over it", () => {
    expect(clipRangeM(1.7).near).toBe(RULE.minNearM);
  });

  // A range with too high a ratio would let the two grounds fight at the edge.
  it("holds a 24 bit depth step at twice the height under a metre up to 10 km, and under a ten thousandth of the height above", () => {
    for (const h of [100, 1000, 10_000, 100_000, 1e6, 1.2e7]) {
      const { near, far } = clipRangeM(h);
      const z = 2 * h;
      expect((z * z) / (near * 2 ** 24)).toBeLessThan(Math.max(1, h * 1e-4));
      expect(far).toBeGreaterThan(h);
    }
  });

  it("reaches past the horizon", () => {
    const h = 3000;
    expect(clipRangeM(h).far).toBeGreaterThan(Math.sqrt(2 * 6_378_137 * h));
  });
});

describe("holeHalfM", () => {
  it("ends one far grid line inside the near ground", () => {
    expect(holeHalfM(5568)).toBe(5568 - 48);
    expect(holeHalfM(2400)).toBe(2400 - 48);
  });
});

describe("lookAtCentreShare and nearSceneShown", () => {
  it("aims at the place up to 1,000 km and at the Earth's centre from 10,000 km", () => {
    expect(lookAtCentreShare(1e6)).toBe(0);
    expect(lookAtCentreShare(1e7)).toBe(1);
  });

  it("draws the city until it is a few pixels, and the hole closes with it", () => {
    expect(nearSceneShown(50_000)).toBe(true);
    expect(nearSceneShown(RULE.hideNearM + 1)).toBe(false);
  });
});

describe("zoomRunDistanceM", () => {
  const run = { seconds: 60, fromM: 500, toM: 2e7 };
  it("starts and ends at the view it was started from and holds the whole Earth in between", () => {
    expect(zoomRunDistanceM(run, 0)).toBeCloseTo(500, 6);
    expect(zoomRunDistanceM(run, 30)).toBeCloseTo(2e7, 0);
    expect(zoomRunDistanceM(run, 60)).toBeCloseTo(500, 6);
  });

  it("tells when the way out reaches a distance", () => {
    for (const m of [500, 2500, 1e6, 2e7]) {
      expect(zoomRunDistanceM(run, zoomRunReachesAtS(run, m)) / m).toBeCloseTo(
        1,
        6,
      );
    }
    expect(zoomRunReachesAtS(run, 100)).toBe(0);
  });

  it("goes by equal factors, so each height gets its share of frames", () => {
    const at = (t: number) => Math.log(zoomRunDistanceM(run, t));
    let biggest = 0;
    for (let t = 0; t < 60; t += 0.1) {
      biggest = Math.max(biggest, Math.abs(at(t + 0.1) - at(t)));
    }
    expect(Math.exp(biggest)).toBeLessThan(1.1);
  });
});

describe("skirtPositions", () => {
  const field = {
    side: 3,
    lines: [-10, 0, 10],
    heights: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    datum: 1,
  };
  it("hangs a closed wall down from the outer heights", () => {
    const { positions, index } = skirtPositions(field, 120);
    // 8 edge points, each with a top and a foot.
    expect(positions.length).toBe(8 * 2 * 3);
    expect(index.length).toBe(8 * 6);
    for (let i = 0; i < 8; i += 1) {
      const top = positions.slice(i * 6, i * 6 + 3);
      const foot = positions.slice(i * 6 + 3, i * 6 + 6);
      expect(foot[0]).toBe(top[0]);
      expect(foot[1]).toBe(top[1]);
      expect(top[2]! - foot[2]!).toBe(120);
      expect(Math.max(Math.abs(top[0]!), Math.abs(top[1]!))).toBe(10);
    }
    // South west corner: the first height, above the datum.
    expect([...positions.slice(0, 3)]).toEqual([-10, -10, 0]);
  });
});

// Why: near the ground the city is drawn after the clouds, so that none
// covers a treetop; their shadow cannot fall on it there, and without the
// fade it would turn dark at one height.
describe("the clouds and the near scene", () => {
  it("has no shadow at the height where the order changes, and all of it later", () => {
    const at = WORLD_HAND_OVER.cloudsAboveM;
    expect(nearOverClouds(at - 1)).toBe(true);
    expect(nearOverClouds(at)).toBe(false);
    expect(cloudShadowShares(500).globe).toBe(0);
    expect(cloudShadowShares(at).globe).toBe(0);
    expect(cloudShadowShares(at + 100).globe).toBeLessThan(0.01);
    expect(cloudShadowShares(3000).globe).toBeCloseTo(0.5, 9);
    expect(cloudShadowShares(2e7)).toEqual({ city: 0, globe: 1 });
  });

  // Two sets of cloud shadows on one ground: both whole would be a double
  // shadow, a step in either a flash while the camera climbs.
  it("hands the shadow over without a jump", () => {
    const at = (heightM: number) => cloudShadowShares(heightM);
    expect(at(0)).toEqual({ city: 1, globe: 0 });
    expect(at(6000)).toEqual({ city: 0, globe: 1 });
    let last = at(0);
    for (let heightM = 10; heightM <= 6000; heightM += 10) {
      const shares = at(heightM);
      expect(shares.city + shares.globe).toBeLessThanOrEqual(1);
      expect(shares.city).toBeGreaterThanOrEqual(0);
      expect(Math.abs(shares.city - last.city)).toBeLessThan(0.01);
      expect(Math.abs(shares.globe - last.globe)).toBeLessThan(0.01);
      last = shares;
    }
  });
});

// Why: counted over the sea, a place 3400 m high had the
// globe's shadow at street level and the city's gone. Without the city's
// shadows the old heights stay, so the page is the same as before.
describe("cloudShadowHeightM", () => {
  it("counts from the place's ground while the city casts shadows", () => {
    expect(cloudShadowHeightM(4400, 3400, true)).toBe(1000);
    expect(cloudShadowShares(cloudShadowHeightM(4400, 3400, true))).toEqual({
      city: 1,
      globe: 0,
    });
    expect(cloudShadowShares(cloudShadowHeightM(9400, 3400, true))).toEqual({
      city: 0,
      globe: 1,
    });
  });

  it("counts a ground below the sea from the sea", () => {
    // The near scene is drawn over the globe's clouds below 2 km over the
    // sea; the globe must cast no shadow there either.
    expect(cloudShadowHeightM(1999, -400, true)).toBe(1999);
    expect(cloudShadowShares(cloudShadowHeightM(1999, -400, true))).toEqual({
      city: 1,
      globe: 0,
    });
  });

  it("counts from the sea without them", () => {
    expect(cloudShadowHeightM(4400, 3400, false)).toBe(4400);
  });
});

// Why: the helpers above are only right if the globe's layer update feeds
// them: the shares from the switch and the place's datum, the draw order from
// the height over the sea with or without the switch (the switch must not
// move the near scene before or behind the globe's clouds).
describe("the globe's layer update", () => {
  const SOURCE = readFileSync(
    path.join(path.dirname(fileURLToPath(import.meta.url)), "world-globe.ts"),
    "utf-8",
  );

  it("counts the shares from the ground only with the switch", () => {
    expect(SOURCE).toMatch(
      /cloudShadowHeightM\(\s*altitudeM,\s*field\?\.datum \?\? 0,\s*atmosphere\.castsCloudShadows,?\s*\)/,
    );
  });

  it("orders the near scene and the clouds by the height over the sea", () => {
    expect(SOURCE).toContain("nearOverClouds(altitudeM)");
    expect(SOURCE).not.toMatch(/nearOverClouds\(heightM\)/);
  });
});
