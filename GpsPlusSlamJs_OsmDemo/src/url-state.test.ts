/**
 * `url-state.ts` — the URL as a projection of where the user is.
 *
 * Why this test matters:
 * The eighth testing session reported that jumping to London and reloading came
 * back to New York, and asked for two things the read side already half had: a
 * link that can be pasted into a report, and a URL Playwright can navigate to.
 * The load-bearing property is therefore the ROUND TRIP — whatever this module
 * writes, `parseStartPosition` must read back as the same place. The two live in
 * separate modules and are easy to drift apart, so the round trip is asserted
 * both by example and over arbitrary coordinates.
 *
 * The second thing worth pinning is what is NOT written: DEC-R12-5 keeps
 * presentation state and the camera pose out, so an unrelated parameter must
 * survive untouched rather than be normalised away by a writer that thinks it
 * owns the query string.
 *
 * @see url-state.ts.md
 */

import { describe, expect, it, vi } from "vitest";
import fc from "fast-check";

import { distanceMetres } from "osm-h3";

import { DEFAULT_START, parseStartPosition } from "./start-position.js";
import { OUTER_RING } from "./worker/outer-heights.js";
import { FAR_PLANE_M } from "./building-view.js";
import { DEFAULT_RENDER_MULTIPLIER } from "./render-distance.js";
import { DEFAULT_GROUND_MODE } from "./ground-mode.js";
import {
  lightQuery,
  schemeQuery,
  writeLight,
  writeScheme,
  browserPlaceUrl,
  cameraDampingEnabled,
  cameraQuery,
  cityDistanceM,
  COARSE_POINTER_PIXEL_RATIO_CAP,
  DEFAULT_PIXEL_RATIO_CAP,
  distanceToWriteM,
  waitsForGlobe,
  forestsAtBoot,
  groundModeAtBoot,
  groundPaintKnobs,
  groundSwitchSecondsAtBoot,
  MAX_DISTANCE_M,
  MAX_WORLD_DISTANCE_M,
  orbitSecondsAtBoot,
  worldAtBoot,
  liveCloudsAtBoot,
  zoomRunSecondsAtBoot,
  parseCameraAngles,
  parseCameraTarget,
  pixelRatioCap,
  placeQuery,
  cloudShadowAtBoot,
  farHazeAtBoot,
  farLandAtBoot,
  hazeRimAtBoot,
  liveWeatherAtBoot,
  ringAtBoot,
  staticTilesEnabled,
  sunPinnedHref,
  tagSofteningAtBoot,
  writeCamera,
  writePlace,
} from "./url-state.js";

const TOWER_BRIDGE = { lat: 51.5055, lng: -0.0754 };
const LOOKING_AT = { target: TOWER_BRIDGE, distanceM: 420 };
/**
 * The place a link to {@link LOOKING_AT} names. A target is kept only within
 * the outer ground of the place the page loads, so a test of the written
 * format names the place it looks at; without one it would load the default
 * start, an ocean away.
 */
const AT_BRIDGE = "?site=london-tower-bridge";

// Why this test matters: the live weather asks a service on the user's
// behalf, so only the exact switch may turn it on; a typo stays offline.
describe("the live weather's key", () => {
  it("is on only for weather=live", () => {
    expect(liveWeatherAtBoot("?weather=live")).toBe(true);
    expect(liveWeatherAtBoot("?lat=1&lng=2&weather=live")).toBe(true);
    for (const search of ["", "?weather", "?weather=on", "?weather=LIVE"]) {
      expect(liveWeatherAtBoot(search)).toBe(false);
    }
  });
});

// WHY: the land is a download and a changed horizon, so only the exact word
// may ask for it; a mistyped haze start must not move anything.
describe("the far land's keys", () => {
  it("is off unless the link says on", () => {
    expect(farLandAtBoot("?farland=on")).toBe(true);
    for (const search of ["", "?farland", "?farland=1", "?farland=off"]) {
      expect(farLandAtBoot(search)).toBe(false);
    }
  });
  it("takes a haze start between the ground's end and the land's", () => {
    expect(farHazeAtBoot("?farhaze=6000")).toBe(6000);
    for (const search of ["", "?farhaze=100", "?farhaze=20000", "?farhaze=x"]) {
      expect(farHazeAtBoot(search)).toBeUndefined();
    }
  });
});

describe("placeQuery", () => {
  it("writes the site id when the user picked a named place", () => {
    // A site id is the stable, human-readable handle: it survives a re-capture
    // moving the site's coordinates, and it says WHERE in a pasted link.
    expect(
      placeQuery("", { position: TOWER_BRIDGE, siteId: "london-tower-bridge" }),
    ).toBe("?site=london-tower-bridge");
  });

  it("writes coordinates when the user simply moved", () => {
    // A map click or a GPS fix is not a named place, so there is no id to write.
    expect(placeQuery("", { position: TOWER_BRIDGE })).toBe(
      "?lat=51.50550&lng=-0.07540",
    );
  });

  it("drops the stale key of the other form, so the URL never says two things", () => {
    // `parseStartPosition` lets `?lat=&lng=` win over `?site=`, so leaving both
    // would not be ambiguous to the parser — it would be ambiguous to the human
    // reading the link, which is who this feature is for.
    expect(
      placeQuery("?site=london-tower-bridge", { position: TOWER_BRIDGE }),
    ).toBe("?lat=51.50550&lng=-0.07540");
    expect(
      placeQuery("?lat=40.7549&lng=-73.984", {
        position: TOWER_BRIDGE,
        siteId: "london-tower-bridge",
      }),
    ).toBe("?site=london-tower-bridge");
  });

  it("leaves every other parameter alone (DEC-R12-5 keeps presentation OUT)", () => {
    // The writer owns three keys and nothing else. A URL carrying a debug flag
    // must survive a walk, and a future parameter must not need this module to
    // learn about it.
    expect(placeQuery("?debug=1", { position: TOWER_BRIDGE })).toBe(
      "?debug=1&lat=51.50550&lng=-0.07540",
    );
  });

  it("rounds to five decimals, which is the precision the status line already shows", () => {
    // ~1.1 m at the equator. Matching `refresh-cycle.ts`'s `toFixed(5)` means a
    // link and the status line describe the same point rather than two points
    // that differ in the last digit for no reason a reader can see.
    expect(
      placeQuery("", { position: { lat: 51.123456789, lng: -0.987654321 } }),
    ).toBe("?lat=51.12346&lng=-0.98765");
  });

  it("never emits a signed zero, which the store normalises away and JSON does not round-trip", () => {
    expect(placeQuery("", { position: { lat: -0, lng: -0 } })).toBe(
      "?lat=0.00000&lng=0.00000",
    );
  });
});

describe("placeQuery round-trips through parseStartPosition", () => {
  it("reads a written site id back as that site's position", () => {
    const written = placeQuery("", {
      position: TOWER_BRIDGE,
      siteId: "london-tower-bridge",
    });
    expect(parseStartPosition(written)).toEqual(TOWER_BRIDGE);
  });

  it("reads written coordinates back to within the written precision", () => {
    // THE PROPERTY THE WHOLE FEATURE RESTS ON. A link the user pastes has to
    // land where they were; a link Playwright navigates to has to reproduce the
    // scene. The two modules are separate and their formats could drift, so this
    // states the join rather than trusting it.
    fc.assert(
      fc.property(
        fc.double({ min: -85, max: 85, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (lat, lng) => {
          const back = parseStartPosition(
            placeQuery("", { position: { lat, lng } }),
          );
          // Half of the last written digit, i.e. the rounding error and nothing
          // else — about 0.6 m.
          expect(Math.abs(back.lat - lat)).toBeLessThanOrEqual(0.000005);
          expect(Math.abs(back.lng - lng)).toBeLessThanOrEqual(0.000005);
        },
      ),
    );
  });

  it("keeps unrelated parameters through a round trip, from any starting query", () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1 }).filter((s) => /^[a-z]+$/.test(s)),
        fc.string({ minLength: 1 }).filter((s) => /^[a-z0-9]+$/.test(s)),
        (key, value) => {
          fc.pre(key !== "lat" && key !== "lng" && key !== "site");
          const written = placeQuery(`?${key}=${value}`, {
            position: TOWER_BRIDGE,
          });
          expect(new URLSearchParams(written).get(key)).toBe(value);
        },
      ),
    );
  });
});

describe("writePlace", () => {
  it("writes when the query changes", () => {
    const replace = vi.fn();
    writePlace({ search: "", replace }, { position: TOWER_BRIDGE });
    expect(replace).toHaveBeenCalledWith("?lat=51.50550&lng=-0.07540");
  });

  it("does NOTHING when the query is already right", () => {
    // WHY THIS MATTERS. The demo dispatches a position change on every map click
    // and every GPS fix, and jitter below the written precision produces the
    // same string. Without this guard the app would rewrite history entries at
    // GPS sample rate for a URL that did not change.
    const replace = vi.fn();
    writePlace(
      { search: "?lat=51.50550&lng=-0.07540", replace },
      { position: { lat: 51.505501, lng: -0.075401 } },
    );
    expect(replace).not.toHaveBeenCalled();
  });
});

describe("browserPlaceUrl", () => {
  /** The narrow slice of `window` this module actually touches. */
  function fakeWindow(search: string) {
    return {
      location: { search, pathname: "/osm/" },
      history: { replaceState: vi.fn() },
    };
  }

  it("REPLACES the entry rather than pushing one", () => {
    // WHY REPLACE. A walk is dozens of position changes; pushing would fill the
    // back stack with every step and make the back button undo the walk one
    // click at a time instead of leaving the demo. The URL tracks the view, it
    // does not narrate it.
    const win = fakeWindow("");
    browserPlaceUrl(win).replace("?site=london-tower-bridge");
    expect(win.history.replaceState).toHaveBeenCalledWith(
      null,
      "",
      "/osm/?site=london-tower-bridge",
    );
  });

  it("falls back to the bare path when there is nothing left to write", () => {
    // Passing "" to `replaceState` is a no-op that leaves the old query in
    // place, so an empty query has to be spelled as the path itself.
    const win = fakeWindow("?lat=1&lng=2");
    browserPlaceUrl(win).replace("");
    expect(win.history.replaceState).toHaveBeenCalledWith(null, "", "/osm/");
  });

  it("reports the current query, so `writePlace` can compare against it", () => {
    expect(browserPlaceUrl(fakeWindow("?debug=1")).search).toBe("?debug=1");
  });
});

/**
 * The camera target (DEC-R13-7).
 *
 * Why these tests matter:
 * This partially reverses DEC-R12-5, which rejected the camera pose because "a
 * pose recorded against one scene anchor is meaningless after a re-anchor". A
 * target in lat/lng is anchor-independent by construction, so that trap does not
 * apply to THIS encoding — but two new ones do, and both are silent:
 *
 * - **the write with no read.** A link nothing honours is worse than no link,
 *   and the round trip is the only thing that catches it. Same load-bearing
 *   property the place round trip above has, for the same reason.
 * - **two writers, one query string.** `writePlace` and `writeCamera` both go
 *   through `history.replaceState`, so whichever runs last decides the WHOLE
 *   query. If either rebuilt it from scratch the other's keys would vanish, and
 *   the failure would look like "sharing a link sometimes loses the site".
 */
describe("the camera target in the URL", () => {
  it("uses the camera for a blank or invalid place", () => {
    // Why this test matters: a usable view needs ground even without a usable place.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      for (const place of ["lat=1&lng=", "lat=91&lng=2", "site=unknown"]) {
        expect(parseStartPosition(`?clat=0&clng=2&cdist=900&${place}`)).toEqual(
          { lat: 0, lng: 2 },
        );
      }
    } finally {
      warn.mockRestore();
    }
  });

  it("uses the target of a blank place without a site, however far", () => {
    // Why this test matters: a named but blank place lets the target supply
    // the start, so the limit has no place to measure from and the whole view
    // survives; measuring from the default start instead would drop it.
    const search = "?lat=&lng=&clat=2&clng=3&cdist=900&cyaw=45&cpitch=30";
    expect(parseStartPosition(search)).toEqual({ lat: 2, lng: 3 });
    expect(parseCameraTarget(search)).toEqual({
      target: { lat: 2, lng: 3 },
      distanceM: 900,
    });
    expect(parseCameraAngles(search)).toEqual({ yawDeg: 45, pitchDeg: 30 });
  });

  it("limits the target of an address that names no place by the default start", () => {
    // Why this test matters: the app writes `clat`/`clng`/`cdist` alone after
    // a 2D map drag, and such an address boots at DEFAULT_START, so a target
    // beyond the outer ground there (OUTER_RING.extentM, 5,568 m) would look
    // at empty space. The two targets sit on either side of that limit.
    const inside = { lat: 40.8167, lng: DEFAULT_START.lng };
    const outside = { lat: 40.8192, lng: DEFAULT_START.lng };
    expect(distanceMetres(DEFAULT_START, inside)).toBeLessThan(
      OUTER_RING.extentM,
    );
    expect(distanceMetres(DEFAULT_START, outside)).toBeGreaterThan(
      OUTER_RING.extentM,
    );
    const link = (target: { lat: number; lng: number }) =>
      `clat=${target.lat}&clng=${target.lng}&cdist=900&cyaw=45&cpitch=30`;
    const angles = { yawDeg: 45, pitchDeg: 30 };
    expect(parseCameraTarget(`?world=off&${link(inside)}`)).toEqual({
      target: inside,
      distanceM: 900,
    });
    expect(parseCameraAngles(`?world=off&${link(inside)}`)).toEqual(angles);
    expect(parseCameraTarget(`?world=off&${link(outside)}`)).toBeUndefined();
    expect(parseCameraAngles(`?world=off&${link(outside)}`)).toEqual({});
    for (const world of ["", "world=zoom&", "world=on&"]) {
      const globe = `?${world}${link(outside)}`;
      expect(parseCameraTarget(globe)).toEqual({
        target: outside,
        distanceM: 900,
      });
      expect(parseCameraAngles(globe)).toEqual(angles);
    }
  });

  it("drops the angles of a distant target whatever its distance", () => {
    // Why this test matters: a distance beyond the city's cap (MAX_DISTANCE_M,
    // 4,800 m without the globe) already drops the target, and the angles of
    // that distant target must go with it; the README says they are ignored.
    // Both sides of the cap, so the distance cannot decide it.
    const far =
      "world=off&lat=46.98&lng=7.78&clat=47.1&clng=7.78&cyaw=45&cpitch=30";
    for (const cdist of [MAX_DISTANCE_M, MAX_DISTANCE_M + 1, 30000]) {
      expect(parseCameraTarget(`?${far}&cdist=${cdist}`)).toBeUndefined();
      expect(parseCameraAngles(`?${far}&cdist=${cdist}`)).toEqual({});
    }
    // A near target keeps its angles even when its distance is refused.
    const near =
      "world=off&lat=46.98&lng=7.78&clat=46.98&clng=7.78&cyaw=45&cpitch=30";
    expect(parseCameraTarget(`?${near}&cdist=30000`)).toBeUndefined();
    expect(parseCameraAngles(`?${near}&cdist=30000`)).toEqual({
      yawDeg: 45,
      pitchDeg: 30,
    });
  });

  it("keeps a named place when the camera points outside its city", () => {
    // Why this test matters: a site can supply the city even with a blank pair.
    const place = "?world=off&lat=&lng=&site=london-tower-bridge";
    const search = `${place}&clat=0&clng=2&cdist=900&cyaw=90`;
    expect(parseStartPosition(search)).toEqual(parseStartPosition(place));
    expect(parseCameraTarget(search)).toBeUndefined();
    expect(parseCameraAngles(search)).toEqual({});
  });

  it("writes the target and the distance under their own keys", () => {
    expect(cameraQuery("", LOOKING_AT)).toBe(
      "?clat=51.50550&clng=-0.07540&cdist=420",
    );
  });

  /**
   * NOT `lat`/`lng`, AND THIS IS THE TRAP WORTH A TEST. `parseStartPosition`
   * gives that pair priority over `?site=`, so a camera target written under
   * those names would silently teleport the USER to wherever the camera happened
   * to be pointing.
   */
  it("does not disturb where the user is", () => {
    const query = cameraQuery("?site=london-tower-bridge", LOOKING_AT);
    expect(query).toContain("site=london-tower-bridge");
    expect(parseStartPosition(query)).toEqual(
      parseStartPosition("?site=london-tower-bridge"),
    );
  });

  it("round-trips through parseCameraTarget", () => {
    expect(parseCameraTarget(cameraQuery(AT_BRIDGE, LOOKING_AT))).toEqual({
      target: { lat: 51.5055, lng: -0.0754 },
      distanceM: 420,
    });
  });

  it("round-trips arbitrary viewpoints at the written precision", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -85, max: 85, noNaN: true }),
        fc.double({ min: -179, max: 179, noNaN: true }),
        // Bounded by what the writer can express: beyond the far plane a
        // distance is clamped rather than round-tripped, which is the point of
        // the clamp and is asserted separately below.
        fc.double({ min: 1, max: MAX_DISTANCE_M, noNaN: true }),
        (lat, lng, distanceM) => {
          // The user stands where the camera looks, so the ground limit holds.
          const standing = placeQuery("", { position: { lat, lng } });
          const written = cameraQuery(standing, {
            target: { lat, lng },
            distanceM,
          });
          const read = parseCameraTarget(written)!;
          expect(read.target.lat).toBeCloseTo(lat, 4);
          expect(read.target.lng).toBeCloseTo(lng, 4);
          // Whole metres, so half of the last written digit.
          expect(Math.abs(read.distanceM - distanceM)).toBeLessThanOrEqual(0.5);
        },
      ),
      { numRuns: 300 },
    );
  });

  /**
   * BOTH WRITERS, IN BOTH ORDERS. This is the one place stage 5 can silently
   * break DEC-R12-5's shipped behaviour, so neither ordering may lose the
   * other's keys.
   */
  it("survives a place write, and leaves one intact in turn", () => {
    const afterPlace = placeQuery(cameraQuery("", LOOKING_AT), {
      position: TOWER_BRIDGE,
      siteId: "london-tower-bridge",
    });
    expect(parseCameraTarget(afterPlace)).toEqual({
      target: { lat: 51.5055, lng: -0.0754 },
      distanceM: 420,
    });
    expect(afterPlace).toContain("site=london-tower-bridge");

    const afterCamera = cameraQuery(
      placeQuery("", { position: TOWER_BRIDGE, siteId: "london-tower-bridge" }),
      LOOKING_AT,
    );
    expect(afterCamera).toContain("site=london-tower-bridge");
    expect(parseCameraTarget(afterCamera)).not.toBeUndefined();
  });

  it("leaves unrelated parameters alone", () => {
    expect(cameraQuery("?debug=1", LOOKING_AT)).toContain("debug=1");
  });

  /**
   * `Number('')` IS `0`, NOT `NaN` — the trap `start-position.ts` documents,
   * where an empty `?lat=&lng=` opened the demo in the Gulf of Guinea. A partial
   * or blank camera state is not a viewpoint.
   */
  it("refuses a partial, blank or out-of-range viewpoint", () => {
    expect(parseCameraTarget("")).toBeUndefined();
    expect(parseCameraTarget("?clat=51.5&clng=-0.07")).toBeUndefined();
    expect(parseCameraTarget("?clat=&clng=&cdist=")).toBeUndefined();
    expect(
      parseCameraTarget("?clat=51.5&clng=-0.07&cdist=abc"),
    ).toBeUndefined();
    expect(parseCameraTarget("?clat=91&clng=-0.07&cdist=420")).toBeUndefined();
    // A camera at or behind its own target has no direction to restore.
    expect(parseCameraTarget("?clat=51.5&clng=-0.07&cdist=0")).toBeUndefined();
  });

  /**
   * THE GUARD IS WHAT MAKES THE DEBOUNCE SUFFICIENT: a drag settles into a
   * position that rounds to the same five decimals long before it stops firing
   * events, so without this the app calls the history API to write the URL it
   * already had.
   */
  it("does not touch the history when nothing changed", () => {
    const replace = vi.fn();
    writeCamera({ search: cameraQuery("", LOOKING_AT), replace }, LOOKING_AT);
    expect(replace).not.toHaveBeenCalled();
  });

  /**
   * THE GUARD ONLY WORKS IF THE KEYS STAY PUT (review on #276). `placeQuery`
   * deletes its keys before setting them, because its two forms are mutually
   * exclusive; copying that here moved all three camera keys to the END of the
   * query on every write, so an unmoved camera still produced a different
   * string and the identity guard could not suppress the redundant history
   * write. `URLSearchParams.set` replaces in place, so there is nothing to
   * delete.
   */
  it("updates its keys in place, so an unmoved camera rewrites nothing", () => {
    const first = cameraQuery("?site=london-tower-bridge", LOOKING_AT);
    expect(cameraQuery(first, LOOKING_AT)).toBe(first);
    // And the site is still where it was, rather than shuffled to the end.
    expect(first.indexOf("site=")).toBeLessThan(first.indexOf("clat="));
  });

  /**
   * THE ONE FIELD A READER CANNOT SANITY-CHECK FROM ITS VALUE (review on #276).
   * lat/lng have obvious ranges; a distance does not — and `MapControls` is
   * built without `minDistance`/`maxDistance`, so nothing downstream clamps it
   * either. A truncated or hand-edited link is exactly what this feature exists
   * to survive, since its whole purpose is to be pasted into a bug report.
   */
  it("refuses a distance beyond the far plane, which would restore a view of nothing", () => {
    expect(
      parseCameraTarget(
        `${AT_BRIDGE}&world=off&clat=51.5&clng=-0.07&cdist=${MAX_DISTANCE_M + 1}`,
      ),
    ).toBeUndefined();
    expect(
      parseCameraTarget(
        `${AT_BRIDGE}&world=off&clat=51.5&clng=-0.07&cdist=${MAX_DISTANCE_M}`,
      ),
    ).not.toBeUndefined();
    expect(
      parseCameraTarget(
        `${AT_BRIDGE}&world=off&clat=51.5&clng=-0.07&cdist=1e9`,
      ),
    ).toBeUndefined();
  });

  it("with the globe refuses only a distance beyond its own bound", () => {
    // Why this test matters: without a key the globe is there, and its bound
    // is then the one that has to catch a truncated or hand-edited distance.
    const at = (m: number) =>
      parseCameraTarget(`${AT_BRIDGE}&clat=51.5&clng=-0.07&cdist=${m}`);
    expect(at(MAX_DISTANCE_M + 1)?.distanceM).toBe(MAX_DISTANCE_M + 1);
    expect(at(MAX_WORLD_DISTANCE_M)?.distanceM).toBe(MAX_WORLD_DISTANCE_M);
    expect(at(MAX_WORLD_DISTANCE_M + 1)).toBeUndefined();
  });

  /**
   * THE FAR PLANE IS THE BOUND, and the constant is written out rather than
   * imported so a pure URL parser does not depend on the 3D view. That makes
   * this the assertion that stops the two drifting — the repo's usual answer to
   * "two values that agree today with nothing saying they must".
   */
  it("bounds the distance at exactly the camera's far plane", () => {
    // FOLLOWS THE FAR PLANE THE PAGE BOOTS WITH, not the 1x baseline (DEC-K2).
    // A pasted link always lands in a freshly booted page, and that page draws
    // to `FAR_PLANE_M * DEFAULT_RENDER_MULTIPLIER`; bounding the URL at the
    // baseline instead would silently drop camera targets the receiving page
    // can render perfectly well — the round-trip hole this module exists to
    // avoid, in the opposite direction.
    //
    // ⚠️ THE TRADE, STATED: a user who drags the dial DOWN to 1x can restore a
    // link whose target is past their far plane and see nothing. That is a
    // deliberate act with an obvious remedy (drag it back), whereas silently
    // truncating a shared link is neither visible nor recoverable.
    expect(MAX_DISTANCE_M).toBe(FAR_PLANE_M * DEFAULT_RENDER_MULTIPLIER);
  });

  /**
   * A WRITE THE READ SIDE DROPS IS THE WORST ROUND-TRIP HOLE, because the URL
   * looks perfectly fine (review on #276). `toFixed(0)` turned any sub-metre
   * distance into `"0"`, which `parseCameraTarget` then refused.
   */
  it("never writes a distance its own reader would refuse", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.0001, max: 1e7, noNaN: true }),
        (distanceM) => {
          const written = cameraQuery(AT_BRIDGE, {
            target: TOWER_BRIDGE,
            distanceM,
          });
          expect(parseCameraTarget(written)).not.toBeUndefined();
        },
      ),
      { numRuns: 300 },
    );
  });

  /**
   * The write side is the one place with no validation behind it — the value
   * comes from a `Vector3.distanceTo`, not from a user — so a non-finite
   * distance must not reach the URL as the string `"NaN"`.
   */
  it("clamps rather than writing NaN", () => {
    const written = cameraQuery(AT_BRIDGE, {
      target: TOWER_BRIDGE,
      distanceM: Number.NaN,
    });
    expect(written).not.toContain("NaN");
    expect(parseCameraTarget(written)).not.toBeUndefined();
  });

  it("writes when the viewpoint moved", () => {
    const replace = vi.fn();
    writeCamera(
      { search: cameraQuery("", LOOKING_AT), replace },
      {
        ...LOOKING_AT,
        distanceM: 900,
      },
    );
    expect(replace).toHaveBeenCalledWith(
      "?clat=51.50550&clng=-0.07540&cdist=900",
    );
  });
});

describe("the light settings in the URL", () => {
  // WHY: a third writer on the same query string; it must own only its key,
  // survive the other two writers in both orders, and drop the key when the
  // settings are back to the shipped look (a clean URL).
  it("owns only its key, and survives the other writers in both orders", () => {
    const light = "v1:gain=1.8";
    const afterLight = lightQuery(
      cameraQuery(
        placeQuery("", {
          position: TOWER_BRIDGE,
          siteId: "london-tower-bridge",
        }),
        LOOKING_AT,
      ),
      light,
    );
    expect(new URLSearchParams(afterLight).get("light")).toBe(light);
    expect(afterLight).toContain("site=london-tower-bridge");
    expect(parseCameraTarget(afterLight)).not.toBeUndefined();
    const afterOthers = cameraQuery(
      placeQuery(lightQuery("", light), { position: TOWER_BRIDGE }),
      LOOKING_AT,
    );
    expect(new URLSearchParams(afterOthers).get("light")).toBe(light);
    expect(lightQuery("?debug=1&light=v1:gain=2", null)).toBe("?debug=1");
    expect(lightQuery("?light=v1:gain=2", null)).toBe("");
  });

  it("writes only when the value changes", () => {
    const replace = vi.fn();
    // The browser holds the ENCODED form a previous write produced.
    const url = { search: "?light=v1%3Again%3D2", replace };
    writeLight(url, "v1:gain=2");
    expect(replace).not.toHaveBeenCalled();
    writeLight(url, "v1:gain=2.1");
    expect(replace).toHaveBeenCalledWith("?light=v1%3Again%3D2.1");
  });
});

describe("the sun pinned into a copied link (light dialog)", () => {
  // WHY (review, 2026-09-24): the live URL never carries the sun (`?date=`
  // and `?time=` are read-only boot pins), so the light dialog's Copy must
  // add the sun on screen, or the owner's pick is reproduced at another sun.
  it("sets the date and time, replacing old pins and keeping every other key", () => {
    const href = sunPinnedHref(
      "https://x.test/osm/?site=cologne&time=12:00&light=v1%3Again%3D2#h",
      "2026-06-21",
      "14:30",
    );
    const url = new URL(href);
    expect(url.searchParams.get("date")).toBe("2026-06-21");
    expect(url.searchParams.get("time")).toBe("14:30");
    expect(url.searchParams.get("site")).toBe("cologne");
    expect(url.searchParams.get("light")).toBe("v1:gain=2");
    expect(url.pathname).toBe("/osm/");
    expect(url.hash).toBe("#h");
  });
});

describe("the colour scheme in the link", () => {
  it("writes only its own key, and removes it for the default", () => {
    // Why this test matters: four writers share one query through
    // replaceState, so each must preserve the others' keys; and the default
    // is the absence (which scheme that is, `look-choice.ts` decides).
    expect(schemeQuery("?lat=1&lng=2&light=v1", "night")).toBe(
      "?lat=1&lng=2&light=v1&scheme=night",
    );
    expect(schemeQuery("?scheme=night&site=x", null)).toBe("?site=x");
    expect(schemeQuery("?scheme=night", null)).toBe("");
    expect(schemeQuery("?scheme=night&site=x", "map")).toBe(
      "?scheme=map&site=x",
    );
  });

  it("preserves every other key for any query and name", () => {
    // Why this test matters: the same guarantee over arbitrary queries.
    fc.assert(
      fc.property(
        fc.dictionary(
          fc.string({ minLength: 1 }).filter((k) => k !== "scheme"),
          fc.string(),
        ),
        fc.option(fc.string({ minLength: 1 }), { nil: null }),
        (others, name) => {
          const search = `?${new URLSearchParams(others).toString()}`;
          const params = new URLSearchParams(schemeQuery(search, name));
          for (const [key, value] of new URLSearchParams(search)) {
            expect(params.getAll(key)).toContain(value);
          }
          expect(params.get("scheme")).toBe(name);
        },
      ),
    );
  });

  it("does not touch the history when nothing changes", () => {
    // Why this test matters: the subscriber writes on every change; an
    // identical query must not cost a replaceState.
    const replace = vi.fn();
    writeScheme({ search: "?scheme=night", replace }, "night");
    writeScheme({ search: "", replace }, null);
    expect(replace).not.toHaveBeenCalled();
    writeScheme({ search: "", replace }, "night");
    expect(replace).toHaveBeenCalledWith("?scheme=night");
  });
});

describe("the tag softening boot override (read-only, tagsoft=0..1)", () => {
  // Why this test matters: the key compares strengths of one look by link; a
  // typo must show the look's own strength and say so, not a third picture.
  it("reads 0 to 1 and ignores anything else with one warning", () => {
    const warn = vi.fn();
    expect(tagSofteningAtBoot("", warn)).toBeUndefined();
    expect(tagSofteningAtBoot("?tagsoft=0", warn)).toBe(0);
    expect(tagSofteningAtBoot("?lat=1&tagsoft=0.35", warn)).toBe(0.35);
    expect(tagSofteningAtBoot("?tagsoft=1", warn)).toBe(1);
    expect(warn).not.toHaveBeenCalled();
    for (const bad of ["", "-0.1", "1.1", "half", "NaN"]) {
      expect(tagSofteningAtBoot(`?tagsoft=${bad}`, warn), bad).toBeUndefined();
    }
    expect(warn).toHaveBeenCalledTimes(5);
  });
});

// Why this test matters: the forests boot on, and `forests=off` is a
// read-only boot override (a link or bookmark can boot them off for a
// comparison). The app must never write the key: no writer adds it, and
// none removes it, so the switch is not remembered across reloads unless
// the link itself says so.
describe("the forests boot override (read-only, forests=off)", () => {
  it("boots off only for forests=off", () => {
    expect(forestsAtBoot("")).toBe(true);
    expect(forestsAtBoot("?forests=on")).toBe(true);
    expect(forestsAtBoot("?forests=0")).toBe(true);
    expect(forestsAtBoot("?forests=")).toBe(true);
    expect(forestsAtBoot("?forests=off")).toBe(false);
    expect(forestsAtBoot("?lat=1&forests=off&lng=2")).toBe(false);
  });

  // The ground mode and the paint and pixel ratio knobs are read-only boot
  // overrides too, so the same property holds them.
  it("is never written nor dropped by the place, camera, light and scheme writers, nor are the ground and its knobs", () => {
    const groundKeys: Record<string, string> = {
      ground: "cpu-painted",
      paintoct: "2",
      paintamp: "0.05",
      paintscale: "32",
      paintsun: "0.1",
      pr: "1.5",
    };
    fc.assert(
      fc.property(
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: -179, max: 179, noNaN: true }),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(null, "v1:gain=1.8"),
        fc.constantFrom(null, "dusk"),
        (lat, lng, off, ground, light, scheme) => {
          const keys = new URLSearchParams(ground ? groundKeys : {});
          if (off) keys.set("forests", "off");
          const query = keys.toString();
          const start = query === "" ? "" : `?${query}`;
          const written = schemeQuery(
            lightQuery(
              cameraQuery(placeQuery(start, { position: { lat, lng } }), {
                target: { lat, lng },
                distanceM: 300,
              }),
              light,
            ),
            scheme,
          );
          const params = new URLSearchParams(written);
          expect(params.get("forests")).toBe(off ? "off" : null);
          for (const [key, value] of Object.entries(groundKeys)) {
            expect(params.get(key)).toBe(ground ? value : null);
          }
        },
      ),
    );
  });
});

// Why this test matters: the neighbour ring is part of the city a plain link
// draws, and `ring=off` is the one switch that leaves it out, for comparisons.
// A link with any other value was shared to show the ring (`ring=1`) or is
// mistyped; both must draw the city as a plain link does. The key is
// read-only, so a walk or a camera move never drops it from a shared link.
describe("the neighbour ring key (read-only, ring=off)", () => {
  // Why this test matters: the six neighbour cells are the page's largest
  // download, so the browser's data saver must leave them out; but a link that
  // names the ring was made for that view and has to show it to everyone.
  it("is off with the data saver, unless the link names the ring", () => {
    expect(ringAtBoot("", true)).toBe(false);
    expect(ringAtBoot("?lat=1&lng=2", true)).toBe(false);
    expect(ringAtBoot("?ring=1", true)).toBe(true);
    expect(ringAtBoot("?lat=1&ring=on", true)).toBe(true);
    expect(ringAtBoot("?ring=off", true)).toBe(false);
  });

  it("is on without the key, and only the exact value off turns it off", () => {
    expect(ringAtBoot("", false)).toBe(true);
    expect(ringAtBoot("?lat=1&lng=2", false)).toBe(true);
    expect(ringAtBoot("?ring=off", false)).toBe(false);
    expect(ringAtBoot("?lat=1&ring=off&lng=2", false)).toBe(false);
    for (const other of ["1", "", "0", "on", "OFF", "false", "no"]) {
      expect(ringAtBoot(`?ring=${other}`, false)).toBe(true);
    }
  });

  it("survives every writer untouched", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: -179, max: 179, noNaN: true }),
        (lat, lng) => {
          const written = schemeQuery(
            lightQuery(
              cameraQuery(placeQuery("?ring=off", { position: { lat, lng } }), {
                target: { lat, lng },
                distanceM: 300,
              }),
              null,
            ),
            null,
          );
          expect(ringAtBoot(written, false)).toBe(false);
        },
      ),
    );
  });
});

// Why this test matters: two links must show the same place with the haze
// beginning where the near ground ends and where the far one does. A value the
// ground cannot have would put the haze somewhere no build does.
describe("the haze rim key (read-only, hazerim=)", () => {
  it("takes the near to the far ground's reach and ignores the rest", () => {
    expect(hazeRimAtBoot("?hazerim=2400")).toBe(2400);
    expect(hazeRimAtBoot("?lat=1&hazerim=5568")).toBe(5568);
    for (const other of ["", "?hazerim=", "?hazerim=2399", "?hazerim=5569"]) {
      expect(hazeRimAtBoot(other)).toBeUndefined();
    }
    expect(hazeRimAtBoot("?hazerim=far")).toBeUndefined();
  });
});

// Why this test matters: the static tile host is on in OsmDemo, and `tiles=off`
// is the one way to compare it against the direct Overpass race from a link.
// The knob is read-only: no writer may set or clear it, so a walk keeps it.
describe("the static tiles knob (read-only, tiles=off)", () => {
  it("is on unless the query says tiles=off", () => {
    expect(staticTilesEnabled("")).toBe(true);
    expect(staticTilesEnabled("?lat=1&lng=2")).toBe(true);
    expect(staticTilesEnabled("?tiles=on")).toBe(true);
    expect(staticTilesEnabled("?tiles=off")).toBe(false);
    expect(staticTilesEnabled("?lat=1&tiles=off&lng=2")).toBe(false);
  });

  it("survives every writer untouched", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: -179, max: 179, noNaN: true }),
        (lat, lng) => {
          const written = placeQuery("?tiles=off", { position: { lat, lng } });
          expect(staticTilesEnabled(written)).toBe(false);
          expect(staticTilesEnabled(lightQuery(written, null))).toBe(false);
        },
      ),
    );
  });
});

// The browser suite switches the camera's easing off with `damping=off`, so a
// drag ends where the pointer stops instead of easing on for many frames,
// each a software-rendered repaint. The app keeps its damping by default; and
// because a test reloads and walks with the knob in the link, every writer
// must leave it in place, the camera writer above all.
describe("the camera damping knob (read-only, damping=off)", () => {
  it("is on unless the query says damping=off", () => {
    expect(cameraDampingEnabled("")).toBe(true);
    expect(cameraDampingEnabled("?lat=1&lng=2")).toBe(true);
    expect(cameraDampingEnabled("?damping=on")).toBe(true);
    expect(cameraDampingEnabled("?damping=off")).toBe(false);
    expect(cameraDampingEnabled("?lat=1&damping=off&lng=2")).toBe(false);
  });

  it("survives every writer untouched", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: -179, max: 179, noNaN: true }),
        (lat, lng) => {
          const placed = placeQuery("?damping=off", { position: { lat, lng } });
          expect(cameraDampingEnabled(placed)).toBe(false);
          const aimed = cameraQuery("?damping=off", {
            target: { lat, lng },
            distanceM: 420,
          });
          expect(cameraDampingEnabled(aimed)).toBe(false);
          expect(cameraDampingEnabled(lightQuery(aimed, null))).toBe(false);
          expect(cameraDampingEnabled(schemeQuery(aimed, null))).toBe(false);
        },
      ),
    );
  });
});

// A link names a ground mode, so a look can be shown to someone. An unknown
// name must not blank the ground or stop the page: it boots the default and
// says so once.
describe("the ground mode boot override (read-only, ground=<mode>)", () => {
  it("boots the named mode", () => {
    const warn = vi.fn();
    expect(groundModeAtBoot("?ground=cpu-painted", warn)).toBe("cpu-painted");
    expect(groundModeAtBoot("?lat=1&ground=cpu-ramp", warn)).toBe("cpu-ramp");
    expect(groundModeAtBoot("", warn)).toBe(DEFAULT_GROUND_MODE);
    expect(warn).not.toHaveBeenCalled();
  });

  it("boots the same appearance for a link with a retired GPU mode, unwarned", () => {
    // Links with these names were handed out, and nothing is wrong with them
    // that a user could correct.
    const warn = vi.fn();
    for (const appearance of ["", "-slope", "-ramp", "-painted"]) {
      expect(groundModeAtBoot(`?ground=gpu${appearance}`, warn)).toBe(
        `cpu${appearance}`,
      );
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it("boots the default and warns once for a name it does not know", () => {
    const warn = vi.fn();
    expect(groundModeAtBoot("?ground=painted", warn)).toBe(DEFAULT_GROUND_MODE);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('"painted"');
    const empty = vi.fn();
    expect(groundModeAtBoot("?ground=", empty)).toBe(DEFAULT_GROUND_MODE);
    expect(empty).toHaveBeenCalledTimes(1);
  });
});

// The painted ground's knobs tune a look on a phone from a link. Each is
// read once at boot, so a value the paint would refuse must never reach it:
// a number out of range is clamped, anything else is ignored.
describe("the painted ground knobs (read-only)", () => {
  it("are absent without the keys", () => {
    expect(groundPaintKnobs("?lat=1&lng=2")).toEqual({});
  });

  it("read each knob in range as given", () => {
    expect(
      groundPaintKnobs("?paintoct=2&paintamp=0.05&paintscale=32&paintsun=0.2"),
    ).toEqual({ octaves: 2, amplitude: 0.05, largeCellM: 32, sunWeight: 0.2 });
    expect(groundPaintKnobs("?paintscale=128")).toEqual({ largeCellM: 128 });
  });

  it("clamp a number out of range and round the octaves", () => {
    expect(
      groundPaintKnobs("?paintoct=9&paintamp=1&paintscale=4000&paintsun=-1"),
    ).toEqual({ octaves: 3, amplitude: 0.15, largeCellM: 128, sunWeight: 0 });
    expect(groundPaintKnobs("?paintoct=0&paintscale=1")).toEqual({
      octaves: 1,
      largeCellM: 32,
    });
    expect(groundPaintKnobs("?paintoct=1.6")).toEqual({ octaves: 2 });
  });

  it("ignore junk", () => {
    expect(
      groundPaintKnobs("?paintoct=lots&paintamp=&paintscale=NaN&paintsun=x"),
    ).toEqual({});
  });
});

// Why these tests matter: on a phone the frame time is bound by per-pixel
// work. A 2.4-dpr phone held 60 fps at a cap of 1.5 and dropped to about 40
// at 2, with no visible difference at phone density, so a touch screen gets
// the lower default while a desktop keeps 2. A link's `pr` must still pin
// the cap on either, or a phone can no longer compare 1.5 with 2, and the
// perf log must say which of the three set it.
describe("pixelRatioCap: the pointer kind and `pr` in, the cap out", () => {
  const POINTERS = ["coarse", "fine"] as const;

  it("caps a coarse pointer at 1.5 without pr", () => {
    expect(COARSE_POINTER_PIXEL_RATIO_CAP).toBe(1.5);
    expect(pixelRatioCap("?lat=1&lng=2", "coarse")).toEqual({
      cap: COARSE_POINTER_PIXEL_RATIO_CAP,
      source: "coarse-pointer",
    });
  });

  it("keeps 2 for a fine pointer without pr", () => {
    expect(DEFAULT_PIXEL_RATIO_CAP).toBe(2);
    expect(pixelRatioCap("?lat=1&lng=2", "fine")).toEqual({
      cap: DEFAULT_PIXEL_RATIO_CAP,
      source: "default",
    });
  });

  it("lets pr=2 override the coarse pointer's cap", () => {
    expect(pixelRatioCap("?pr=2", "coarse")).toEqual({ cap: 2, source: "pr" });
  });

  it("reads every pr in range as given, on either pointer", () => {
    for (const pointer of POINTERS) {
      for (const pr of [1, 1.25, 1.5, 1.75, 2]) {
        expect(pixelRatioCap(`?pr=${pr}`, pointer)).toEqual({
          cap: pr,
          source: "pr",
        });
      }
    }
  });

  it("clamps a pr out of range to 1 to 2, still as the link's", () => {
    for (const pointer of POINTERS) {
      expect(pixelRatioCap("?pr=3", pointer)).toEqual({ cap: 2, source: "pr" });
      expect(pixelRatioCap("?pr=0.5", pointer)).toEqual({
        cap: 1,
        source: "pr",
      });
    }
  });

  it("ignores a junk pr and falls back by the pointer", () => {
    for (const junk of ["retina", "", "NaN", "Infinity", "-Infinity"]) {
      expect(pixelRatioCap(`?pr=${junk}`, "coarse")).toEqual({
        cap: COARSE_POINTER_PIXEL_RATIO_CAP,
        source: "coarse-pointer",
      });
      expect(pixelRatioCap(`?pr=${junk}`, "fine")).toEqual({
        cap: DEFAULT_PIXEL_RATIO_CAP,
        source: "default",
      });
    }
  });
});

// A phone measurement pins its view by link: the camera's heading and tilt
// (`cyaw`, `cpitch`) and a hands-off orbit (`orbit`) that makes the page
// draw timed frames without a touch. Each is read once at boot. A mangled
// value must open the default view, never a camera under the ground or a
// spin that does not stop, and each key must work alone, so a link can pin
// the heading and keep the boot tilt.
describe("the camera angle boot overrides (read-only, cyaw and cpitch)", () => {
  it("reads each key alone, and neither without its key", () => {
    expect(parseCameraAngles("")).toEqual({});
    expect(parseCameraAngles("?clat=1&clng=2&cdist=300")).toEqual({});
    expect(parseCameraAngles("?cyaw=90")).toEqual({ yawDeg: 90 });
    expect(parseCameraAngles("?cpitch=45")).toEqual({ pitchDeg: 45 });
    expect(parseCameraAngles("?cyaw=12.5&cpitch=30")).toEqual({
      yawDeg: 12.5,
      pitchDeg: 30,
    });
  });

  it("normalises any finite heading into [0, 360)", () => {
    expect(parseCameraAngles("?cyaw=360")).toEqual({ yawDeg: 0 });
    expect(parseCameraAngles("?cyaw=-90")).toEqual({ yawDeg: 270 });
    expect(parseCameraAngles("?cyaw=725")).toEqual({ yawDeg: 5 });
    // -0 and -360 are north, written as 0, never as -0.
    expect(Object.is(parseCameraAngles("?cyaw=-0").yawDeg, 0)).toBe(true);
    expect(Object.is(parseCameraAngles("?cyaw=-360").yawDeg, 0)).toBe(true);
  });

  it("accepts a tilt from 5 to 89 degrees and ignores any other", () => {
    expect(parseCameraAngles("?cpitch=5")).toEqual({ pitchDeg: 5 });
    expect(parseCameraAngles("?cpitch=89")).toEqual({ pitchDeg: 89 });
    expect(parseCameraAngles("?cpitch=4.9")).toEqual({});
    expect(parseCameraAngles("?cpitch=90")).toEqual({});
    expect(parseCameraAngles("?cpitch=-30")).toEqual({});
  });

  it("ignores blank and non-finite values, keeping the other key", () => {
    expect(parseCameraAngles("?cyaw=&cpitch=40")).toEqual({ pitchDeg: 40 });
    expect(parseCameraAngles("?cyaw=%20&cpitch=")).toEqual({});
    expect(parseCameraAngles("?cyaw=NaN&cpitch=Infinity")).toEqual({});
    expect(parseCameraAngles("?cyaw=north&cpitch=45")).toEqual({
      pitchDeg: 45,
    });
  });
});

describe("the orbit boot override (read-only, orbit=<seconds>)", () => {
  it("accepts 5 to 600 seconds", () => {
    expect(orbitSecondsAtBoot("?orbit=5")).toBe(5);
    expect(orbitSecondsAtBoot("?orbit=45")).toBe(45);
    expect(orbitSecondsAtBoot("?orbit=600")).toBe(600);
    expect(orbitSecondsAtBoot("?orbit=12.5")).toBe(12.5);
  });

  it("ignores anything else", () => {
    for (const value of [
      "",
      "4.9",
      "601",
      "-10",
      "0",
      "NaN",
      "Infinity",
      "on",
    ]) {
      expect(orbitSecondsAtBoot(`?orbit=${value}`)).toBeUndefined();
    }
    expect(orbitSecondsAtBoot("?lat=1&lng=2")).toBeUndefined();
  });
});

describe("the globe's boot keys (read-only, world and zoomrun)", () => {
  // WHY: the whole Earth is the page's normal view. A link without the key, or
  // with a mistyped one, must open it; only `off` gives the city alone.
  it("is `on` for every link but `zoom` and `off`", () => {
    for (const search of ["", "?world", "?world=1", "?world=OFF", "?w=off"]) {
      expect(worldAtBoot(search)).toBe("on");
    }
    expect(worldAtBoot("?world=on")).toBe("on");
    expect(worldAtBoot("?world=zoom")).toBe("zoom");
    expect(worldAtBoot("?world=off")).toBeUndefined();
  });

  it("accepts a run of 20 to 600 seconds and ignores anything else", () => {
    expect(zoomRunSecondsAtBoot("?zoomrun=20")).toBe(20);
    expect(zoomRunSecondsAtBoot("?zoomrun=600")).toBe(600);
    for (const value of ["", "19", "601", "-60", "NaN", "Infinity", "on"]) {
      expect(zoomRunSecondsAtBoot(`?zoomrun=${value}`)).toBeUndefined();
    }
    expect(zoomRunSecondsAtBoot("?world=on")).toBeUndefined();
  });

  // WHY: with the globe around the city there is something to see from far
  // out, so its links name such a camera; without it they still show nothing.
  it("allows a camera up to 100 km away with the globe, and only then", () => {
    const far = "clat=46&clng=7&cdist=30000";
    expect(parseCameraTarget(`?world=zoom&${far}`)?.distanceM).toBe(30_000);
    expect(parseCameraTarget(`?world=on&${far}`)?.distanceM).toBe(30_000);
    expect(parseCameraTarget(`?${far}`)?.distanceM).toBe(30_000);
    expect(parseCameraTarget(`?world=off&${far}`)).toBeUndefined();
    const beyond = `?world=zoom&clat=46&clng=7&cdist=${MAX_WORLD_DISTANCE_M + 1}`;
    expect(parseCameraTarget(beyond)).toBeUndefined();
  });

  // WHY: the page opens on the city alone, and when the globe's code does not
  // load it stays so: a camera 30 km out would show nothing and has no limit
  // that brings it back.
  it("opens a far link within what the city alone draws", () => {
    expect(cityDistanceM(30_000)).toBe(MAX_DISTANCE_M);
    expect(cityDistanceM(MAX_DISTANCE_M)).toBe(MAX_DISTANCE_M);
    expect(cityDistanceM(420)).toBe(420);
  });

  // WHY: the page stands at 4.8 km while the globe loads. Writing that down
  // would take the far view out of a link that is copied or reloaded then.
  it("keeps a far link's distance in the address until it is reached", () => {
    expect(distanceToWriteM(MAX_DISTANCE_M, 30_000)).toBe(30_000);
    // Nearer than the page opened, so something moved the camera.
    expect(distanceToWriteM(2000, 30_000)).toBe(2000);
    // Nothing is pending, or the city alone reaches it.
    expect(distanceToWriteM(MAX_DISTANCE_M, undefined)).toBe(MAX_DISTANCE_M);
    expect(distanceToWriteM(1000, 420)).toBe(1000);
    expect([30_000, MAX_DISTANCE_M, undefined].map(waitsForGlobe)).toEqual([
      true,
      false,
      false,
    ]);
  });

  // WHY: the address must carry the view it shows, or a copied link opens
  // the city from 4.8 km instead of the globe from 30 km.
  it("writes the far distance back with the globe, the short one without", () => {
    const camera = { target: { lat: 46, lng: 7 }, distanceM: 30_000 };
    const written = cameraQuery("?world=zoom", camera);
    expect(parseCameraTarget(written)?.distanceM).toBe(30_000);
    // Without the globe the target must lie in the city it names.
    expect(
      parseCameraTarget(cameraQuery("?world=off&lat=46&lng=7", camera))
        ?.distanceM,
    ).toBe(MAX_DISTANCE_M);
  });
});

describe("the live clouds' boot key (read-only, clouds)", () => {
  // WHY: the live clouds fetch from someone else's service, so only a link
  // that asks for them exactly may make that request.
  it("is on for clouds=live only", () => {
    expect(liveCloudsAtBoot("?clouds=live")).toBe(true);
    expect(liveCloudsAtBoot("?world=zoom&clouds=live")).toBe(true);
    for (const value of ["", "Live", "1", "on", "fixed"]) {
      expect(liveCloudsAtBoot(`?clouds=${value}`)).toBe(false);
    }
    expect(liveCloudsAtBoot("")).toBe(false);
  });
});

describe("the cloud shadows' boot key (read-only, cloudshadow)", () => {
  // WHY: the shadows cost a phone two reads a pixel, so nothing but a link
  // that asks for them may switch them on.
  it("reads the looks 1 to 3, and none for anything else", () => {
    expect(cloudShadowAtBoot("?cloudshadow=1")).toBe(1);
    expect(cloudShadowAtBoot("?cloudshadow=2")).toBe(2);
    expect(cloudShadowAtBoot("?cloudshadow=3")).toBe(3);
    for (const value of ["", "0", "4", "0.5", "on", "-1"]) {
      expect(cloudShadowAtBoot(`?cloudshadow=${value}`)).toBeUndefined();
    }
    expect(cloudShadowAtBoot("")).toBeUndefined();
  });
});

describe("the ground switch boot key (read-only, groundswitch=<seconds>)", () => {
  // WHY: a phone check times the first switch to the painted ground without
  // a touch (a touch stops the orbit), so the link names when; a junk value
  // must not switch at some other time and label the wrong frame.
  it("accepts 0 to 600 seconds into the orbit", () => {
    expect(groundSwitchSecondsAtBoot("?groundswitch=0")).toBe(0);
    expect(groundSwitchSecondsAtBoot("?groundswitch=3")).toBe(3);
    expect(groundSwitchSecondsAtBoot("?groundswitch=12.5")).toBe(12.5);
    expect(groundSwitchSecondsAtBoot("?groundswitch=600")).toBe(600);
  });

  it("ignores anything else", () => {
    for (const value of ["", " ", "-1", "601", "NaN", "Infinity", "on"]) {
      expect(
        groundSwitchSecondsAtBoot(`?groundswitch=${value}`),
      ).toBeUndefined();
    }
    expect(groundSwitchSecondsAtBoot("?orbit=60")).toBeUndefined();
  });
});

// The view keys are never written: a link that pins them keeps them through
// any walk, drag, light or scheme change, so a reload measures the same view.
describe("every writer keeps the read-only view and look keys", () => {
  it("over arbitrary queries and values, in any order of writes", () => {
    const owned = new Set([
      "lat",
      "lng",
      "site",
      "clat",
      "clng",
      "cdist",
      "light",
      "scheme",
    ]);
    const viewKeys = [
      "cyaw",
      "cpitch",
      "orbit",
      "groundswitch",
      "paintevening",
      "world",
      "zoomrun",
    ] as const;
    fc.assert(
      fc.property(
        fc.dictionary(
          fc
            .string()
            .filter(
              (key) =>
                !owned.has(key) &&
                !(viewKeys as readonly string[]).includes(key),
            ),
          fc.string(),
          { maxKeys: 5 },
        ),
        fc.array(fc.string(), { minLength: 7, maxLength: 7 }),
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: -179, max: 179, noNaN: true }),
        fc.shuffledSubarray([0, 1, 2, 3], { minLength: 1 }),
        (other, values, lat, lng, order) => {
          const params = new URLSearchParams(other);
          viewKeys.forEach((key, i) => params.set(key, values[i] ?? ""));
          const writers = [
            (q: string) => placeQuery(q, { position: { lat, lng } }),
            (q: string) =>
              cameraQuery(q, { target: { lat, lng }, distanceM: 300 }),
            (q: string) => lightQuery(q, "v1:gain=1.8"),
            (q: string) => schemeQuery(q, "dusk"),
          ];
          let query = `?${params.toString()}`;
          for (const index of order) query = writers[index]!(query);
          const written = new URLSearchParams(query);
          viewKeys.forEach((key, i) => {
            expect(written.get(key)).toBe(values[i]);
          });
        },
      ),
    );
  });
});
