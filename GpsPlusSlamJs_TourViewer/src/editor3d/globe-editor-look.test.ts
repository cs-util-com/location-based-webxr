/**
 * Why these tests matter: the editor on the globe view opens at street
 * level looking at the tour, hands the ground from the relief to the globe
 * surface by altitude without blinking at the line, and hides far or
 * crowded objects each frame; each of these is a promise the creator sees
 * at once, and none needs WebGL to check.
 */
import { describe, expect, it } from "vitest";

import { solarPosition } from "gps-plus-slam-app-framework/geo/solar-position";
import {
  WGS84_ELLIPSOID,
  viewPoseEcef,
} from "gps-plus-slam-globe/test-utils/view-pose";

import { metresPerDegreeAt } from "osm-h3/spatial/metres-per-degree";

import {
  GLOBE_EDITOR_LOOK,
  aimView,
  daylightStartMs,
  globeEditorSettings,
  globeHidden,
  lookFromView,
  steppedView,
  streetView,
  viewPoseOf,
  type GlobeObjectOnScreen,
} from "./globe-editor-look.js";

/** The ellipsoid's own factors at 48 degrees, where these views stand. */
const PER_DEG = metresPerDegreeAt(48);

describe("streetView", () => {
  // Why: the first view stands an eye height over the ground, backed off
  // to the south and looking north and down at the tour's centre.
  it("stands back south of the centre at eye height, looking at it", () => {
    const pose = streetView({ lat: 48, lng: 11 }, 515);
    const { backM, eyeM } = GLOBE_EDITOR_LOOK;
    expect((48 - pose.lat) * PER_DEG.north).toBeCloseTo(backM, 3);
    expect(pose.lng).toBe(11);
    expect(pose.altitudeKm * 1000).toBeCloseTo(515 + eyeM, 6);
    expect(pose.headingDeg).toBe(0);
    // Down at the centre's ground: tan(pitch) = eye / back.
    expect(Math.tan((-pose.pitchDeg * Math.PI) / 180)).toBeCloseTo(
      eyeM / backM,
      9,
    );
  });

  it("refuses a place or a ground that is not finite", () => {
    expect(() => streetView({ lat: Number.NaN, lng: 0 }, 0)).toThrow(
      RangeError,
    );
    expect(() => streetView({ lat: 0, lng: 0 }, Infinity)).toThrow(RangeError);
  });
});

describe("globeEditorSettings", () => {
  // Why: the editor's world frame follows the target (else the tour would
  // be drawn 6,400 km from the origin), the sky is drawn and no unfilled
  // pixel is painted magenta.
  it("follows the target with the sky on and no debug colour", () => {
    const s = globeEditorSettings();
    expect(s.worldFrame).toBe(1);
    expect(s.sky).toBe(1);
    expect(s.holeColor).toBe(0);
    expect(s.fovY).toBe(GLOBE_EDITOR_LOOK.fovYDeg);
    expect(globeEditorSettings()).toBe(s);
  });

  // Why: the clouds' wind floor is the link's A/B knob (`cloudWind`); it
  // must reach the view's settings and change nothing else, and a wind
  // that is not a speed must not reach the drift law.
  it("takes the clouds' wind floor and keeps everything else", () => {
    const s = globeEditorSettings({ windMps: 40 });
    expect(s.cloudWindMps).toBe(40);
    expect({ ...s, cloudWindMps: 0 }).toEqual({
      ...globeEditorSettings(),
      cloudWindMps: 0,
    });
    expect(Object.isFrozen(s)).toBe(true);
    for (const bad of [-1, Number.NaN, Infinity]) {
      expect(() => globeEditorSettings({ windMps: bad })).toThrow(RangeError);
    }
  });
});

describe("globeHidden", () => {
  const knobs = { hidePx: 3, crowdPx: 24, fovYDeg: 50, viewportPx: 900 };
  const station = (
    id: string,
    distanceM: number,
    x: number,
    y = 100,
  ): GlobeObjectOnScreen => ({
    id,
    kind: "station",
    radiusM: 10,
    distanceM,
    screen: { x, y },
  });
  const none = { stations: new Set<string>(), codes: new Set<string>() };

  it("hides an object too small on screen, and shows it again near", () => {
    // 10 m at 1,000 km: far under 3 px.
    const far = globeHidden([station("a", 1e6, 0)], none, knobs, null);
    expect([...far.stations]).toEqual(["a"]);
    const near = globeHidden([station("a", 100, 0)], far, knobs, null);
    expect(near.stations.size).toBe(0);
  });

  // Why: the size rule's hysteresis is kept across frames through `was`:
  // an object hidden last frame needs half again the threshold to show.
  it("keeps a hidden object hidden inside the band", () => {
    const focal = 900 / (2 * Math.tan((25 * Math.PI) / 180));
    // The distance at which a 10 m radius covers `px` on screen.
    const at = (px: number) => (2 * 10 * focal) / px;
    const hidden = { stations: new Set(["a"]), codes: new Set<string>() };
    expect(
      globeHidden([station("a", at(4), 0)], hidden, knobs, null).stations.has(
        "a",
      ),
    ).toBe(true);
    expect(
      globeHidden([station("a", at(4), 0)], none, knobs, null).stations.has(
        "a",
      ),
    ).toBe(false);
  });

  it("hides a code by its own size, apart from the stations", () => {
    const code: GlobeObjectOnScreen = {
      id: "c1",
      kind: "code",
      radiusM: 0.1,
      distanceM: 5000,
      screen: { x: 0, y: 0 },
    };
    const out = globeHidden([code, station("a", 100, 400)], none, knobs, null);
    expect([...out.codes]).toEqual(["c1"]);
    expect(out.stations.size).toBe(0);
  });

  // Why: two stations a few pixels apart both hide (the owner's rule), the
  // selected one never does, and one hidden by size is no one's neighbour.
  it("hides crowded stations, never the selected one", () => {
    const pins = [
      station("a", 100, 0),
      station("b", 100, 10),
      station("c", 100, 500),
    ];
    expect([...globeHidden(pins, none, knobs, null).stations].sort()).toEqual([
      "a",
      "b",
    ]);
    expect([...globeHidden(pins, none, knobs, "a").stations]).toEqual(["b"]);
    const tiny = [station("a", 100, 0), station("b", 1e7, 10)];
    expect([...globeHidden(tiny, none, knobs, null).stations]).toEqual(["b"]);
  });

  it("never hides the selected station by size, nor one behind the camera by crowding", () => {
    expect(
      globeHidden([station("a", 1e7, 0)], none, knobs, "a").stations.size,
    ).toBe(0);
    const behind: GlobeObjectOnScreen = {
      ...station("b", 100, 0),
      screen: null,
    };
    expect(
      globeHidden([station("a", 100, 0), behind], none, knobs, null).stations
        .size,
    ).toBe(0);
  });
});

describe("aimView", () => {
  // Why: a flight to a station or Frame looks down at it from the south,
  // far enough to fit it: the camera's line of sight passes through it.
  it("looks down at the place from the south, farther for a larger one", () => {
    const { aimPitchDeg, backM } = GLOBE_EDITOR_LOOK;
    const near = aimView({ lat: 48, lng: 11 }, 520, 1);
    const far = aimView({ lat: 48, lng: 11 }, 520, 100);
    for (const pose of [near, far]) {
      expect(pose.pitchDeg).toBe(aimPitchDeg);
      expect(pose.headingDeg).toBe(0);
      const backOff = (48 - pose.lat) * PER_DEG.north;
      const up = pose.altitudeKm * 1000 - 520;
      // On the line of sight: up / back = tan(-pitch).
      expect(up / backOff).toBeCloseTo(
        Math.tan((-aimPitchDeg * Math.PI) / 180),
        6,
      );
      expect(Math.hypot(up, backOff)).toBeGreaterThanOrEqual(backM - 1e-9);
    }
    expect(far.altitudeKm).toBeGreaterThan(near.altitudeKm);
  });

  it("refuses a radius or a height that is not finite", () => {
    expect(() => aimView({ lat: 0, lng: 0 }, 0, Number.NaN)).toThrow(
      RangeError,
    );
    expect(() => aimView({ lat: 0, lng: 0 }, Infinity, 1)).toThrow(RangeError);
  });
});

describe("lookFromView", () => {
  // Why: "Look from the viewpoint" in the globe view stands the eye at
  // the viewpoint and turns it toward where the picture hangs; a heading
  // or a pitch read the wrong way round would show the creator the
  // picture's back, or the sky.
  it("stands at the viewpoint, heading and tilting toward the point it looks at", () => {
    const at = { lat: 48, lng: 11, heightM: 501.6 };
    const metresEast = 6 / PER_DEG.east;
    const east = lookFromView(at, {
      lat: 48,
      lng: 11 + metresEast,
      heightM: 500.6,
    });
    expect(east.lat).toBe(48);
    expect(east.lng).toBe(11);
    expect(east.altitudeKm).toBeCloseTo(0.5016, 6);
    expect(east.headingDeg).toBeCloseTo(90, 6);
    expect(east.pitchDeg).toBeCloseTo((Math.atan2(-1, 6) * 180) / Math.PI, 3);
    const south = lookFromView(at, {
      lat: 48 - 6 / PER_DEG.north,
      lng: 11,
      heightM: 503.6,
    });
    expect(south.headingDeg).toBeCloseTo(180, 6);
    expect(south.pitchDeg).toBeGreaterThan(0);
  });

  it("looks north level at a point straight above or below, and refuses a place not finite", () => {
    const at = { lat: 48, lng: 11, heightM: 500 };
    expect(lookFromView(at, { ...at, heightM: 510 }).headingDeg).toBe(0);
    expect(() => lookFromView({ ...at, lat: NaN }, at)).toThrow(RangeError);
    expect(() => lookFromView(at, { ...at, heightM: Infinity })).toThrow(
      RangeError,
    );
  });
});

describe("viewPoseOf", () => {
  // Why: the shell's compass and tilt, North up and Top view read the
  // camera back as a view; read back, a placed view is the view placed.
  it("reads back the view a camera was placed at", () => {
    for (const view of [
      { lat: 48.1, lng: 11.6, altitudeKm: 0.52, headingDeg: 0, pitchDeg: -3 },
      { lat: -33.9, lng: 151.2, altitudeKm: 2, headingDeg: 135, pitchDeg: -60 },
      { lat: 10, lng: -70, altitudeKm: 30, headingDeg: 270, pitchDeg: 10 },
    ]) {
      const back = viewPoseOf(
        WGS84_ELLIPSOID,
        viewPoseEcef(WGS84_ELLIPSOID, view),
      );
      expect(back.lat).toBeCloseTo(view.lat, 9);
      expect(back.lng).toBeCloseTo(view.lng, 9);
      expect(back.altitudeKm).toBeCloseTo(view.altitudeKm, 6);
      expect(back.headingDeg).toBeCloseTo(view.headingDeg, 6);
      expect(back.pitchDeg).toBeCloseTo(view.pitchDeg, 6);
    }
  });

  // Why: straight down the line of sight has no heading, but the view
  // still has one: it turns the picture about the line of sight (the
  // approach falls straight down with the street's heading). Read back as
  // 0, a step, Top view or North up taken mid-fall would snap the picture
  // to north up.
  it("reads the heading straight down from the turn of the picture", () => {
    for (const pitchDeg of [-90, 90]) {
      const back = viewPoseOf(
        WGS84_ELLIPSOID,
        viewPoseEcef(WGS84_ELLIPSOID, {
          lat: 48.1,
          lng: 11.6,
          altitudeKm: 800,
          headingDeg: 135,
          pitchDeg,
        }),
      );
      expect(back.headingDeg).toBeCloseTo(135, 6);
      expect(back.pitchDeg).toBeCloseTo(pitchDeg, 6);
    }
  });

  it("gives a heading in [0, 360)", () => {
    const back = viewPoseOf(
      WGS84_ELLIPSOID,
      viewPoseEcef(WGS84_ELLIPSOID, {
        lat: 0,
        lng: 0,
        altitudeKm: 1,
        headingDeg: -90,
        pitchDeg: 0,
      }),
    );
    expect(back.headingDeg).toBeCloseTo(270, 6);
  });
});

describe("steppedView", () => {
  // Why: on the globe the arrows with nothing selected step the camera
  // (the routing table's "camera-step"); a step must turn about the spot
  // where the camera stands, move along the line of sight's heading at
  // the same altitude, and scale with the height so a step from high up
  // is not a crawl.
  const at = {
    lat: 48,
    lng: 11,
    altitudeKm: 0.52,
    headingDeg: 90,
    pitchDeg: -20,
  };
  const { turnStepDeg, moveShare, moveMinM } = GLOBE_EDITOR_LOOK;

  it("turns by the step, wrapping the heading into [0, 360)", () => {
    expect(steppedView(at, "ArrowRight", 10).headingDeg).toBe(90 + turnStepDeg);
    expect(
      steppedView({ ...at, headingDeg: 5 }, "ArrowLeft", 10).headingDeg,
    ).toBeCloseTo(360 + 5 - turnStepDeg, 9);
    const turned = steppedView(at, "ArrowLeft", 10);
    expect([
      turned.lat,
      turned.lng,
      turned.altitudeKm,
      turned.pitchDeg,
    ]).toEqual([at.lat, at.lng, at.altitudeKm, at.pitchDeg]);
  });

  it("moves forward and back along the heading, by a share of the height", () => {
    for (const aboveM of [0.5, 20, 400, 30_000]) {
      const stepM = Math.max(moveMinM, moveShare * aboveM);
      const ahead = steppedView(at, "ArrowUp", aboveM);
      const back = steppedView(at, "ArrowDown", aboveM);
      const eastM = (p: { lng: number }) => (p.lng - at.lng) * PER_DEG.east;
      expect(eastM(ahead)).toBeCloseTo(stepM, 6);
      expect(eastM(back)).toBeCloseTo(-stepM, 6);
      expect(ahead.lat).toBeCloseTo(at.lat, 12);
      expect(ahead.altitudeKm).toBe(at.altitudeKm);
      expect(ahead.headingDeg).toBe(at.headingDeg);
    }
    const north = steppedView({ ...at, headingDeg: 0 }, "ArrowUp", 100);
    expect((north.lat - at.lat) * PER_DEG.north).toBeCloseTo(
      moveShare * 100,
      6,
    );
  });

  it("keeps the longitude at a pole, where a degree of it has no length", () => {
    // Why: dividing the step by almost nothing gives billions of degrees, so
    // the camera would turn up at an arbitrary place.
    for (const lat of [90, -90]) {
      expect(steppedView({ ...at, lat }, "ArrowUp", 100).lng).toBe(at.lng);
    }
  });

  it("refuses a height that is not finite or below zero", () => {
    expect(() => steppedView(at, "ArrowUp", Number.NaN)).toThrow(RangeError);
    expect(() => steppedView(at, "ArrowUp", -1)).toThrow(RangeError);
  });
});

describe("daylightStartMs", () => {
  // Why: the editor opens in daylight whatever the hour (the owner's
  // default), so the clock is held at the tour's solar noon; a sun below
  // the horizon there would mean the instant is wrong, at any longitude.
  const now = Date.UTC(2026, 9, 30, 21, 47);

  it("is 12:00 UTC at Greenwich and moves 4 minutes a degree", () => {
    expect(daylightStartMs(now, 0)).toBe(Date.UTC(2026, 9, 30, 12));
    expect(daylightStartMs(now, 15)).toBe(Date.UTC(2026, 9, 30, 11));
    expect(daylightStartMs(now, -90)).toBe(Date.UTC(2026, 9, 30, 18));
  });

  it("puts the sun high over the tour at any longitude and season", () => {
    for (const lng of [-179, -120, -45, 0, 11.57, 77, 151, 180]) {
      for (const month of [0, 3, 6, 9]) {
        const at = daylightStartMs(Date.UTC(2026, month, 15, 3), lng);
        // At 48 N the noon sun stands at least 18 deg up in December.
        const sun = solarPosition(at, 48, lng);
        expect(
          sun.elevationRad / (Math.PI / 180),
          `${lng} ${month}`,
        ).toBeGreaterThan(15);
      }
    }
  });

  it("refuses a time or a longitude out of range", () => {
    expect(() => daylightStartMs(Number.NaN, 0)).toThrow(RangeError);
    expect(() => daylightStartMs(now, 181)).toThrow(RangeError);
    expect(() => daylightStartMs(now, Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
  });
});
