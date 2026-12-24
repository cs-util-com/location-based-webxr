/**
 * The `?lat=&lng=` override.
 *
 * WHY THESE TESTS MATTER. Every branch below used to live inside `main.ts`,
 * which is DOM wiring and has no unit tests, and the e2e suite only ever passes
 * a valid pair. So the entire guard was unreachable by the gate — it could have
 * been deleted wholesale and everything would have stayed green.
 *
 * That mattered, because one branch was wrong: **`Number('')` is `0`, not
 * `NaN`**, so the literal form the README advertises (`?lat=&lng=`) passed the
 * finiteness check, passed the range check, and opened the demo at 0°N 0°E — a
 * point in the Gulf of Guinea with no OSM data, which presents as "the demo is
 * broken" rather than as "your URL was empty".
 */

import {
  afterEach,
  beforeEach,
  describe,
  it,
  expect,
  vi,
  type MockInstance,
} from "vitest";
import { CORPUS_SITES, distanceMetres } from "osm-h3";

import { PICKER_PLACES, placeById } from "./picker-places.js";
import { DEFAULT_START, parseStartPosition } from "./start-position.js";
import {
  MAX_DISTANCE_M,
  parseCameraAngles,
  parseCameraTarget,
} from "./url-state.js";
import { OUTER_RING } from "./worker/outer-heights.js";

function parseStartView(search: string) {
  return {
    start: parseStartPosition(search),
    camera: parseCameraTarget(search),
    angles: parseCameraAngles(search),
  };
}

describe("the city and camera at boot", () => {
  const view = "clat=46.97630&clng=7.75056&cyaw=45&cdist=900&cpitch=30";
  const target = { lat: 46.9763, lng: 7.75056 };
  const camera = { target, distanceM: 900 };
  const angles = { yawDeg: 45, pitchDeg: 30 };

  it.each([
    ["lat=46.9822&Ing=7.7769", "lng"],
    ["lng=7.7769", "lat"],
  ])("loads the target and warns once for %s missing %s", (pair, missing) => {
    // Why this test matters: a typo in either key can leave the city on another continent.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      expect.soft(parseStartView(`?${pair}&${view}`)).toEqual({
        start: target,
        camera,
        angles,
      });
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(missing),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps the default start for an address without the globe that names no place", () => {
    // Why this test matters: the app writes camera keys into a bare address
    // before any place key, so a reload of that address must not move the user
    // to wherever the view was looking.
    const nearDefault = "world=off&clat=40.7700&clng=-73.9700&cdist=900";
    expect(parseStartPosition(`?${nearDefault}`)).toEqual(DEFAULT_START);
  });

  it("opens the city where a globe link looks when it names no place", () => {
    // Why this test matters: with the globe every target can be seen, so such
    // a link showed bare land in one country and loaded the city in another.
    const camera = "clat=46.97630&clng=7.75056&cdist=3000";
    const target = { lat: 46.9763, lng: 7.75056 };
    for (const world of ["", "world=zoom&", "world=on&"]) {
      expect(parseStartPosition(`?${world}${camera}`)).toEqual(target);
    }
    // A camera that cannot be used names nothing.
    expect(parseStartPosition("?world=on&clat=46.97&cdist=3000")).toEqual(
      DEFAULT_START,
    );
  });

  it("keeps a panned globe view beyond the city limits", () => {
    // Why this test matters: panning moves the target without moving the place.
    const place = { lat: 46.98, lng: 7.78 };
    const far = "lat=46.98&lng=7.78&clat=47.1&clng=7.78&cdist=";
    const farTarget = { lat: 47.1, lng: 7.78 };
    expect(parseCameraTarget(`?world=zoom&${far}30000`)).toEqual({
      target: farTarget,
      distanceM: 30000,
    });
    expect(parseCameraTarget(`?world=off&${far}30000`)).toBeUndefined();
    // A shorter distance isolates the target limit from the city distance cap.
    const tilted = `${far}3000&cyaw=45&cpitch=30`;
    for (const world of ["", "world=zoom&", "world=on&"]) {
      expect(parseStartView(`?${world}${tilted}`)).toEqual({
        start: place,
        camera: { target: farTarget, distanceM: 3000 },
        angles,
      });
    }
    expect(parseStartView(`?world=off&${tilted}`)).toEqual({
      start: place,
      camera: undefined,
      angles: {},
    });
  });

  it("warns only when exactly one coordinate has a finite value", () => {
    // Why this test matters: a blank half needs a warning but two blanks are harmless.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      parseStartPosition("?lat=51&lng=7");
      parseStartPosition("?site=porto-ribeira");
      parseStartPosition("");
      parseStartPosition("?lat=&lng=");
      expect(warn).not.toHaveBeenCalled();
      expect(parseStartPosition("?lat=46.98&lng=")).toEqual(DEFAULT_START);
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("lng"),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("opens the default view when the target is thousands of kilometres away", () => {
    // Why this test matters: stale angles and distance must go with a stale target.
    expect(
      parseStartView(`?world=off&lat=40.7677&lng=-73.9807&${view}`),
    ).toEqual({
      start: { lat: 40.7677, lng: -73.9807 },
      camera: undefined,
      angles: {},
    });
  });

  it("drops the angles of an unusable place whose camera is refused", () => {
    // Why this test matters: an unusable place lets the target supply the
    // start only when the camera is usable; otherwise the city loads at
    // DEFAULT_START, an ocean from this target, and stale angles would turn a
    // default view toward nothing. MAX_DISTANCE_M (4,800 m) decides which, so
    // both sides of it are here.
    const keys = "clat=2&clng=3&cyaw=45&cpitch=30";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      for (const place of ["lat=&lng=", "lat=1", "site=atlantis"]) {
        for (const cdist of [
          `cdist=${MAX_DISTANCE_M + 1}`,
          "cdist=",
          "debug=1",
        ]) {
          expect(
            parseStartView(`?world=off&${place}&${keys}&${cdist}`),
          ).toEqual({
            start: DEFAULT_START,
            camera: undefined,
            angles: {},
          });
        }
        expect(
          parseStartView(`?world=off&${place}&${keys}&cdist=${MAX_DISTANCE_M}`),
        ).toEqual({
          start: { lat: 2, lng: 3 },
          camera: { target: { lat: 2, lng: 3 }, distanceM: MAX_DISTANCE_M },
          angles: { yawDeg: 45, pitchDeg: 30 },
        });
      }
    } finally {
      warn.mockRestore();
    }
  });

  it("keeps the in-city view until the target crosses the outer ground limit", () => {
    // Why this test matters: a valid offset must survive even near the edge of
    // the city. The two places sit on either side of OUTER_RING.extentM
    // (5,568 m) from the target, asserted here so the limit cannot move unseen.
    const nearEdge = { lat: 47.0263, lng: 7.75056 };
    const pastEdge = { lat: 47.0273, lng: 7.75056 };
    expect(distanceMetres(nearEdge, target)).toBeLessThan(OUTER_RING.extentM);
    expect(distanceMetres(pastEdge, target)).toBeGreaterThan(
      OUTER_RING.extentM,
    );
    expect(parseStartView(`?world=off&lat=46.9822&lng=7.7769&${view}`)).toEqual(
      {
        start: { lat: 46.9822, lng: 7.7769 },
        camera,
        angles,
      },
    );
    expect(
      parseStartView(`?world=off&lat=47.0263&lng=7.75056&${view}`).camera,
    ).toEqual(camera);
    expect(
      parseStartView(`?world=off&lat=47.0273&lng=7.75056&${view}`).camera,
    ).toBeUndefined();
  });
});

describe("a valid override", () => {
  it("is used", () => {
    expect(parseStartPosition("?lat=50.9231&lng=6.9445")).toEqual({
      lat: 50.9231,
      lng: 6.9445,
    });
  });

  it("accepts negatives and zero when they are written out", () => {
    // `0` is a legitimate coordinate — the fix must reject EMPTY, not falsy.
    expect(parseStartPosition("?lat=0&lng=0")).toEqual({ lat: 0, lng: 0 });
    expect(parseStartPosition("?lat=-33.87&lng=-58.38")).toEqual({
      lat: -33.87,
      lng: -58.38,
    });
  });

  it("ignores unrelated parameters", () => {
    expect(parseStartPosition("?debug=1&lat=51&lng=7&x=y")).toEqual({
      lat: 51,
      lng: 7,
    });
  });
});

/**
 * Several branches below warn about a half pair; the spy keeps those warnings
 * out of the test output, and one test reads what they say.
 */
function silenceWarnings() {
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    warn.mockRestore();
  });
  return () => warn;
}

describe("Null Island — the bug this module was extracted to expose", () => {
  silenceWarnings();

  it("does NOT treat an empty pair as 0,0", () => {
    // `?lat=&lng=` is the literal form the README advertises. `Number('')` is
    // `0` and finite, so before the emptiness check this returned {0,0} and the
    // demo opened in the Gulf of Guinea with no data and no error.
    expect(parseStartPosition("?lat=&lng=")).toEqual(DEFAULT_START);
  });

  it("does NOT treat whitespace as 0,0 either", () => {
    // `Number(' ')` is also 0, so trimming has to happen before the numeric
    // conversion rather than being left to it.
    expect(parseStartPosition("?lat=%20&lng=%20")).toEqual(DEFAULT_START);
  });

  it("rejects an empty half even when the other half is valid", () => {
    expect(parseStartPosition("?lat=51&lng=")).toEqual(DEFAULT_START);
    expect(parseStartPosition("?lat=&lng=7")).toEqual(DEFAULT_START);
  });
});

describe("the other rejection branches, none of which had a test", () => {
  const warnSpy = silenceWarnings();

  it("falls back when the parameters are absent", () => {
    expect(parseStartPosition("")).toEqual(DEFAULT_START);
    expect(parseStartPosition("?debug=1")).toEqual(DEFAULT_START);
  });

  it("requires BOTH parameters", () => {
    // Half an override would mix a URL latitude with a default longitude and
    // land somewhere nobody asked for.
    expect(parseStartPosition("?lat=51")).toEqual(DEFAULT_START);
    expect(parseStartPosition("?lng=7")).toEqual(DEFAULT_START);
  });

  it("falls back on non-numeric values", () => {
    expect(parseStartPosition("?lat=north&lng=east")).toEqual(DEFAULT_START);
    expect(parseStartPosition("?lat=NaN&lng=7")).toEqual(DEFAULT_START);
    expect(parseStartPosition("?lat=Infinity&lng=7")).toEqual(DEFAULT_START);
  });

  it("names the invalid key when a non-numeric value spoils the pair", () => {
    // Why this test matters: `NaN` parses as a word, not a number, so the
    // warning must point at `lat`, the key the link got wrong.
    parseStartPosition("?lat=NaN&lng=7");
    expect(warnSpy()).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("lat"),
    );
  });

  it("falls back on out-of-range coordinates", () => {
    expect(parseStartPosition("?lat=91&lng=7")).toEqual(DEFAULT_START);
    expect(parseStartPosition("?lat=51&lng=181")).toEqual(DEFAULT_START);
  });
});

describe("?site= — the rule that replaces the shared table (DEC-R6b-1)", () => {
  /**
   * WHY THIS BLOCK IS THE MOST IMPORTANT ONE IN THE FILE.
   *
   * Round 7 split the picker list from `CORPUS_SITES`, and DEC-R4-11's warning
   * about two lists drifting has not expired: the cost of drift is that the
   * places a human can reach stop being the places the suite covers. The
   * replacement guarantee is REACHABILITY — every corpus site must stay
   * visitable — and it is enforced here and nowhere else.
   *
   * Reachability rather than dropdown membership keeps the picker curated
   * while ensuring every corpus site remains visitable via `?site=<id>`.
   */

  it("reaches EVERY corpus site — the anti-drift guarantee", () => {
    for (const site of CORPUS_SITES) {
      expect(
        parseStartPosition(`?site=${site.id}`),
        `corpus site ${site.id} is not reachable`,
      ).toEqual(site.position);
    }
  });

  it("reaches every place the picker offers", () => {
    for (const place of PICKER_PLACES) {
      expect(parseStartPosition(`?site=${place.id}`)).toEqual(place.position);
    }
  });

  it("reaches the three places the dropdown deliberately drops", () => {
    // The whole point of separating REACHABLE from LISTED: these are gone from
    // the picker but must not become unvisitable, or their fixtures describe a
    // place nobody can look at.
    expect(parseStartPosition("?site=sylt-westerland")).toEqual({
      lat: 54.907,
      lng: 8.2985,
    });
    expect(parseStartPosition("?site=heidelberg-altstadt")).toEqual({
      lat: 49.4118,
      lng: 8.7106,
    });
    expect(parseStartPosition("?site=berlin-alexanderplatz")).toEqual({
      lat: 52.5219,
      lng: 13.4132,
    });
  });

  it("falls back on an unknown id rather than throwing", () => {
    // A stale bookmark must not be an error page.
    expect(parseStartPosition("?site=atlantis")).toEqual(DEFAULT_START);
    expect(parseStartPosition("?site=")).toEqual(DEFAULT_START);
  });

  it("lets an explicit ?lat=&lng= win over ?site=", () => {
    // The coordinate pair is the more specific override, and the e2e suite
    // depends on it: `AT_FIXTURE` must land on the fixture whatever else is in
    // the URL.
    expect(
      parseStartPosition("?site=tokyo-shinjuku&lat=50.9231&lng=6.9445"),
    ).toEqual({ lat: 50.9231, lng: 6.9445 });
  });

  it("falls back to ?site= when the coordinate pair is empty", () => {
    // `?lat=&lng=` means "no override given" (the Null Island bug above), so a
    // site alongside it is still the user's intent.
    expect(parseStartPosition("?lat=&lng=&site=porto-ribeira")).toEqual(
      placeById("porto-ribeira")?.position,
    );
  });
});

describe("DEFAULT_START (DEC-R6b-3)", () => {
  it("is Manhattan at the Central Park edge, and it is the picker's first entry", () => {
    // The default moved from Cologne in round 7. Asserting it against
    // `PICKER_PLACES[0]` rather than a literal keeps the two from drifting —
    // "the first entry in the list is not where you are" was the specific
    // defect DEC-R6b-3 rejected.
    expect(DEFAULT_START).toEqual(PICKER_PLACES[0]?.position);
    expect(PICKER_PLACES[0]?.id).toBe("manhattan-central-park");
  });
});
