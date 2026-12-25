import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  firstLevel,
  cityComesFirst,
  globeIsSure,
  globeReady,
  nextLevel,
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

// Why: a link that shows the globe for certain loads it before the city. One
// taken for certain by mistake slows a city nobody leaves; one missed waits
// for the whole first load in front of an empty view; and the data saver is
// the user's word against any load that is not needed yet.
describe("globeIsSure", () => {
  const link = {
    mode: "zoom" as const,
    runSeconds: undefined,
    standAtM: undefined,
    savesData: false,
  };
  it("holds for `on`, for the hands-off run and for a camera beyond the switch", () => {
    expect(globeIsSure({ ...link, mode: "on" })).toBe(true);
    expect(globeIsSure({ ...link, runSeconds: 20 })).toBe(true);
    expect(globeIsSure({ ...link, standAtM: RULE.outM + 1 })).toBe(true);
  });

  // WHY: with `on` the page never shows the city alone, so holding the globe
  // back would save no byte and only leave the page empty for longer.
  it("holds for `on` with the data saver on too", () => {
    expect(globeIsSure({ ...link, mode: "on", savesData: true })).toBe(true);
  });

  it("does not hold for a link that opens the city, nor with `zoom` and the data saver on", () => {
    expect(globeIsSure(link)).toBe(false);
    expect(globeIsSure({ ...link, standAtM: RULE.outM })).toBe(false);
    expect(
      globeIsSure({
        ...link,
        runSeconds: 20,
        standAtM: 3e7,
        savesData: true,
      }),
    ).toBe(false);
  });
});

// Why: these decide what may be seen before all has loaded. From far out the
// globe's own coarse picture is enough; near the ground it is one blurred
// colour; and houses before the land they stand on float over the bare globe.
describe("cityComesFirst", () => {
  // Why this matters: the page and the trial ask this at two places. The city
  // is the whole view only where the zoom hands it back to the city.
  it("holds up to the distance under which the city draws alone", () => {
    expect(cityComesFirst("zoom", 0)).toBe(true);
    expect(cityComesFirst("zoom", RULE.backM)).toBe(true);
    expect(cityComesFirst("zoom", RULE.backM + 1)).toBe(false);
  });

  // WHY: the city alone ends a few kilometres out. With `on` nobody may see it.
  it("never holds with `on`", () => {
    expect(cityComesFirst("on", 0)).toBe(false);
  });
});

describe("the levels the world is built up in", () => {
  const none = { baseIn: false, landIn: false, landDrawn: false };
  const near = { ...none, distanceM: 700, cityIn: false, late: false };

  it("starts far out with the globe's own picture and near the ground with the land", () => {
    expect(firstLevel(30_000)).toBe(0);
    expect(firstLevel(RULE.blendToM)).toBe(1);
  });

  it("adds the land once it is in, and the city only on land that is drawn", () => {
    expect(nextLevel(0, near)).toBe(0);
    expect(nextLevel(0, { ...near, landIn: true })).toBe(1);
    expect(nextLevel(0, { ...near, cityIn: true })).toBe(0);
    const inLand = { ...near, landIn: true, cityIn: true };
    expect(nextLevel(1, inLand)).toBe(1);
    expect(nextLevel(1, { ...inLand, landDrawn: true })).toBe(2);
    expect(nextLevel(2, near)).toBe(2);
  });

  it("does not hold the city back for ever when the land does not come", () => {
    const late = { ...near, cityIn: true, late: true };
    expect(nextLevel(0, late)).toBe(2);
    expect(nextLevel(0, { ...late, cityIn: false })).toBe(0);
  });

  it("adds no city that is too small to see", () => {
    const far = { ...near, cityIn: true, late: true, landDrawn: true };
    const distanceM = RULE.hideNearM + 1;
    expect(nextLevel(1, { ...far, distanceM })).toBe(1);
  });

  // Why: frames that only compile leave the ground sky's tables empty. Shown
  // before they are drawn again, the land would stand under a black sky.
  it("may be shown without a hole, and not while the ground sky is drawn again", () => {
    const base = { ...none, baseIn: true, skyPending: false };
    const all = { ...base, landIn: true, landDrawn: true };
    expect(globeReady(0, base)).toBe(true);
    expect(globeReady(1, base)).toBe(false);
    expect(globeReady(1, { ...base, landIn: true })).toBe(false);
    expect(globeReady(2, all)).toBe(true);
    for (const level of [0, 1, 2] as const) {
      expect(globeReady(level, { ...all, skyPending: true })).toBe(false);
    }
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
    expect(nearSceneShown(30_000)).toBe(true);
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
    const { positions, tops, index } = skirtPositions(field, 120);
    // 8 edge points, each with a top and a foot.
    expect(positions.length).toBe(8 * 2 * 3);
    expect(index.length).toBe(8 * 6);
    for (let i = 0; i < 8; i += 1) {
      const top = positions.slice(i * 6, i * 6 + 3);
      const foot = positions.slice(i * 6 + 3, i * 6 + 6);
      expect(foot[0]).toBe(top[0]);
      expect(foot[1]).toBe(top[1]);
      expect(top[2]! - foot[2]!).toBe(120);
      // The ground's colour goes by its height: without the edge's own the
      // wall was a bar of land across a river, and of water across land.
      expect([...tops.slice(i * 2, i * 2 + 2)]).toEqual([top[2], top[2]]);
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

  it("tells the rule that the ground sky is still to be drawn again", () => {
    expect(SOURCE).toMatch(
      /ready: \(at\) =>\s*globeReady\(at, \{\s*\.\.\.loaded\(\),\s*skyPending: mountedAir\.state\(\)\.groundSky\["rebuildPending"\] === true,/,
    );
  });
});
