/**
 * The map look's parameters.
 *
 * Why this file matters: the map look is handed to the writers that already
 * write the exposure, the haze and the light, weighted from 0 (today's
 * physical look) to 1. Weight 0 must reproduce today exactly, or every app
 * that adopts the module changes its default scene; a weight that moves a
 * parameter backwards shows as a flicker while the sun passes the blend;
 * and a fill that does not track the sun glows at dusk.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  MAP_LOOK,
  OLD_TOWN_LOOK,
  altitudeBlend,
  checkedMapLook,
  mapLookFill,
  mapLookParameters,
  type MapLook,
} from './map-look.js';

const TODAY = { todayStartRatio: 0.66 };

const hemispheres = (scene: THREE.Scene) =>
  scene.children.filter((c) => c instanceof THREE.HemisphereLight);

describe('MAP_LOOK', () => {
  // The measured constants are the one home other modules import; a stray
  // write would change every app's look at once.
  it('holds the measured constants, frozen', () => {
    expect(MAP_LOOK.exposureOffsetEv.neutral).toBe(2.15);
    expect(MAP_LOOK.exposureOffsetEv.aces).toBeNull();
    expect(MAP_LOOK.fill.skyColour).toBe(0xb8d0f0);
    expect(MAP_LOOK.fill.groundColour).toBe(0x6e5f3e);
    expect(MAP_LOOK.fill.sunRatio).toBe(0.75 / 4.6);
    expect(MAP_LOOK.haze.veilColour).toBe(0xdcdfd6);
    expect(MAP_LOOK.haze.startRatio).toBe(0.55);
    expect(MAP_LOOK.haze.densityKneeWeight).toBe(0.5);
    expect(Object.isFrozen(MAP_LOOK)).toBe(true);
    for (const part of Object.values(MAP_LOOK)) {
      expect(Object.isFrozen(part)).toBe(true);
    }
  });
});

describe('OLD_TOWN_LOOK', () => {
  // A second look is data for the same writers: a mutable one could be
  // written by any app, and one that shared the default's object would move
  // the default when it is tuned.
  it('is a look of its own, frozen like the default', () => {
    expect(Object.keys(OLD_TOWN_LOOK)).toEqual(Object.keys(MAP_LOOK));
    expect(Object.isFrozen(OLD_TOWN_LOOK)).toBe(true);
    for (const key of ['exposureOffsetEv', 'fill', 'haze'] as const) {
      expect(Object.isFrozen(OLD_TOWN_LOOK[key])).toBe(true);
      expect(OLD_TOWN_LOOK[key]).not.toBe(MAP_LOOK[key]);
    }
  });

  // Soft, even daylight is the look's point: more fill under the same sun,
  // so a long shadow stays readable.
  it('fills the shadows more than the default does', () => {
    expect(OLD_TOWN_LOOK.fill.sunRatio).toBeGreaterThan(MAP_LOOK.fill.sunRatio);
  });
});

describe('mapLookParameters', () => {
  // Weight 0 is today's physical look: an app that wires the module in at
  // weight 0 must render what it rendered before.
  it("gives exactly today's parameters at weight 0", () => {
    expect(mapLookParameters(0, 'neutral', TODAY)).toEqual({
      exposureOffsetEv: 0,
      veil: null,
      densityScale: 1,
      hazeStartRatio: 0.66,
    });
  });

  it('gives the full map look at weight 1', () => {
    expect(mapLookParameters(1, 'neutral', TODAY)).toEqual({
      exposureOffsetEv: 2.15,
      veil: { colour: 0xdcdfd6, strength: 1 },
      densityScale: 0,
      hazeStartRatio: 0.55,
    });
  });

  // The near band keeps its colour only once the physical extinction is
  // gone, and it is gone at the knee, not at weight 1.
  it('takes the density scale to 0 by weight 0.5 and keeps it there', () => {
    expect(mapLookParameters(0.25, 'neutral', TODAY).densityScale).toBe(0.5);
    expect(mapLookParameters(0.5, 'neutral', TODAY).densityScale).toBe(0);
    expect(mapLookParameters(0.75, 'neutral', TODAY).densityScale).toBe(0);
  });

  // The fill's intensity has one formula, in mapLookFill; a ratio here
  // would be a second one, and handing it to setIntensity would square it.
  it('leaves the fill ratio to the fill', () => {
    expect(mapLookParameters(0.5, 'neutral', TODAY)).not.toHaveProperty(
      'fillRatio'
    );
  });

  // The globe has no fog start of its own, so the start ratio is optional
  // and comes back only for a caller that gives one.
  it('returns a haze start ratio only for a caller that gives its own', () => {
    const p = mapLookParameters(0.5, 'neutral');
    expect(p).not.toHaveProperty('hazeStartRatio');
    expect(p.densityScale).toBe(0);
    expect(mapLookParameters(0.5, 'neutral', {})).not.toHaveProperty(
      'hazeStartRatio'
    );
  });

  // Both ends exact for any start of the caller's, not only up to rounding:
  // weight 1 is the measured start, whatever the app's own was.
  it.each([0, 0.1, 0.3, 0.66, 0.7, 0.9, 0.123456789])(
    'hits both ends of the start ratio exactly from %s',
    (today) => {
      const opts = { todayStartRatio: today };
      expect(mapLookParameters(0, 'neutral', opts).hazeStartRatio).toBe(today);
      expect(mapLookParameters(1, 'neutral', opts).hazeStartRatio).toBe(0.55);
    }
  );

  it('eases the haze start from today to the map look linearly', () => {
    expect(mapLookParameters(0.5, 'neutral', TODAY).hazeStartRatio).toBeCloseTo(
      (0.66 + 0.55) / 2,
      12
    );
  });

  it('sets the veil strength to the weight, the colour unchanged', () => {
    expect(mapLookParameters(0.3, 'neutral', TODAY).veil).toEqual({
      colour: 0xdcdfd6,
      strength: 0.3,
    });
  });

  // The ACES offset has not been measured: a guessed value would ship a
  // wrong exposure silently, so the curve is refused until it is.
  it('refuses a tone curve whose offset is not measured yet', () => {
    expect(() => mapLookParameters(0.5, 'aces', TODAY)).toThrow(RangeError);
    expect(() => mapLookParameters(0, 'aces', TODAY)).toThrow(RangeError);
  });

  it.each([Number.NaN, -0.01, 1.01, Number.POSITIVE_INFINITY])(
    'refuses the weight %s',
    (w) => {
      expect(() => mapLookParameters(w, 'neutral', TODAY)).toThrow(RangeError);
    }
  );

  it.each([Number.NaN, -0.1, 1, 1.5])("refuses today's start ratio %s", (r) => {
    expect(() =>
      mapLookParameters(0.5, 'neutral', { todayStartRatio: r })
    ).toThrow(RangeError);
  });

  it('refuses an unknown tone curve', () => {
    expect(() => mapLookParameters(0.5, 'agx' as 'neutral', TODAY)).toThrow(
      RangeError
    );
  });
});

describe('mapLookParameters with another look', () => {
  // One function serves every look: a constant still read from the default
  // would mix two looks in one picture.
  it('takes every value from the look it is given', () => {
    const { exposureOffsetEv, haze } = OLD_TOWN_LOOK;
    expect(
      mapLookParameters(1, 'neutral', { ...TODAY, look: OLD_TOWN_LOOK })
    ).toEqual({
      exposureOffsetEv: exposureOffsetEv.neutral,
      veil: { colour: haze.veilColour, strength: 1 },
      densityScale: 0,
      hazeStartRatio: haze.startRatio,
    });
    expect(
      mapLookParameters(0, 'neutral', { ...TODAY, look: OLD_TOWN_LOOK })
    ).toEqual(mapLookParameters(0, 'neutral', TODAY));
    expect(() => mapLookParameters(1, 'aces', { look: OLD_TOWN_LOOK })).toThrow(
      RangeError
    );
  });
});

describe('altitudeBlend', () => {
  // The globe's ground-sky cross-fade, moved here so the near-ground band
  // of the map look uses the same curve.
  it('is 0 at and above the edge, 1 a width below it, smoothstep between', () => {
    const band = { edgeKm: 80, widthKm: 40 };
    expect(altitudeBlend(120, band)).toBe(0);
    expect(altitudeBlend(80, band)).toBe(0);
    expect(altitudeBlend(60, band)).toBeCloseTo(0.5, 12);
    expect(altitudeBlend(40, band)).toBe(1);
    expect(altitudeBlend(0, band)).toBe(1);
  });

  // The globe's own ease of (edge - altitude) / width, bit for bit: the
  // globe swaps its body for this one and must not move a single frame.
  it('matches the globe ease of the band share bit for bit', () => {
    const reference = (km: number, edgeKm: number, widthKm: number) => {
      const x = Math.min(Math.max((edgeKm - km) / widthKm, 0), 1);
      return x * x * (3 - 2 * x);
    };
    for (const [edgeKm, widthKm] of [
      [80, 40],
      [80, 20],
      [3, 2.2],
      [0.7, 0.3],
    ] as const) {
      for (let km = -1; km <= 130; km += 0.0137) {
        expect(
          Object.is(
            altitudeBlend(km, { edgeKm, widthKm }),
            reference(km, edgeKm, widthKm)
          )
        ).toBe(true);
      }
    }
  });

  it.each([
    [Number.NaN, { edgeKm: 80, widthKm: 40 }],
    [10, { edgeKm: 0, widthKm: 1 }],
    [10, { edgeKm: Number.POSITIVE_INFINITY, widthKm: 1 }],
    [10, { edgeKm: 80, widthKm: 0 }],
    [10, { edgeKm: 30, widthKm: 40 }],
    [10, { edgeKm: 80, widthKm: Number.NaN }],
  ])('refuses %s km in %o', (km, band) => {
    expect(() => altitudeBlend(km, band)).toThrow(RangeError);
  });
});

describe('mapLookFill', () => {
  // Until its first weight above 0 the scene is today's, light for light.
  // After that the light stays, dark at weight 0: a light that left and
  // rejoined would recompile every lit material at each crossing of 0.
  it('joins the scene at its first weight above 0 and then stays, dark at 0', () => {
    const scene = new THREE.Scene();
    const fill = mapLookFill(scene);
    expect(fill.light.color.getHex()).toBe(MAP_LOOK.fill.skyColour);
    expect(fill.light.groundColor.getHex()).toBe(MAP_LOOK.fill.groundColour);
    fill.setIntensity(4.6, 0);
    expect(hemispheres(scene)).toHaveLength(0);
    fill.setIntensity(4.6, 1);
    expect(hemispheres(scene)).toEqual([fill.light]);
    fill.setIntensity(4.6, 0);
    expect(hemispheres(scene)).toEqual([fill.light]);
    expect(fill.light.intensity).toBe(0);
    fill.setIntensity(4.6, 0.5);
    expect(hemispheres(scene)).toEqual([fill.light]);
  });

  // The fill is the sky light under the sun: at a fixed ratio it fades
  // with the sun by construction, so dusk never keeps a daylight fill.
  it('keeps its ratio to the sun at every intensity and weight', () => {
    const scene = new THREE.Scene();
    const fill = mapLookFill(scene);
    for (const sun of [0.01, 1, 3.14, 4.6, 12]) {
      for (const w of [0.1, 0.5, 1]) {
        fill.setIntensity(sun, w);
        expect(fill.light.intensity / sun).toBeCloseTo(
          MAP_LOOK.fill.sunRatio * w,
          12
        );
      }
    }
  });

  // A page switches looks at run time with one light: a look's tint that
  // stayed behind would colour the next look's shadows.
  it('takes the colours and the ratio of the look it is given, and gives them back', () => {
    const scene = new THREE.Scene();
    const fill = mapLookFill(scene);
    fill.setIntensity(4, 0.5, OLD_TOWN_LOOK);
    expect(hemispheres(scene)).toEqual([fill.light]);
    expect(fill.light.color.getHex()).toBe(OLD_TOWN_LOOK.fill.skyColour);
    expect(fill.light.groundColor.getHex()).toBe(
      OLD_TOWN_LOOK.fill.groundColour
    );
    expect(fill.light.intensity).toBeCloseTo(
      4 * OLD_TOWN_LOOK.fill.sunRatio * 0.5,
      12
    );
    fill.setIntensity(4, 0.5);
    expect(fill.light.color.getHex()).toBe(MAP_LOOK.fill.skyColour);
    expect(fill.light.groundColor.getHex()).toBe(MAP_LOOK.fill.groundColour);
    expect(hemispheres(scene)).toHaveLength(1);
  });

  it('adds the light once however often it is set', () => {
    const scene = new THREE.Scene();
    const fill = mapLookFill(scene);
    fill.setIntensity(1, 0.5);
    fill.setIntensity(2, 0.7);
    expect(hemispheres(scene)).toHaveLength(1);
  });

  it.each([
    [Number.NaN, 0.5],
    [-1, 0.5],
    [1, -0.1],
    [1, 1.1],
    [1, Number.NaN],
  ])('refuses sun %s at weight %s and changes nothing', (sun, w) => {
    const scene = new THREE.Scene();
    const fill = mapLookFill(scene);
    fill.setIntensity(2, 0.5);
    const before = fill.light.intensity;
    expect(() => fill.setIntensity(sun, w)).toThrow(RangeError);
    expect(fill.light.intensity).toBe(before);
    expect(hemispheres(scene)).toHaveLength(1);
  });

  it('dispose takes the light out of the scene and refuses later sets', () => {
    const scene = new THREE.Scene();
    const fill = mapLookFill(scene);
    fill.setIntensity(2, 1);
    fill.dispose();
    expect(hemispheres(scene)).toHaveLength(0);
    expect(() => fill.setIntensity(2, 1)).toThrow(Error);
    fill.dispose();
  });
});

// Why this test matters: a look is an input of a published entry, so a
// consumer's own can hold any number. Unchecked, a knee of 0 gives a NaN
// density scale and a bad fill ratio a negative or NaN light, both silent.
describe('a look with a value out of range', () => {
  const { fill, haze, exposureOffsetEv } = OLD_TOWN_LOOK;
  const withFill = (part: Partial<MapLook['fill']>): MapLook => ({
    ...OLD_TOWN_LOOK,
    fill: { ...fill, ...part },
  });
  const withHaze = (part: Partial<MapLook['haze']>): MapLook => ({
    ...OLD_TOWN_LOOK,
    haze: { ...haze, ...part },
  });
  const bad: [string, MapLook][] = [
    ['a negative fill ratio', withFill({ sunRatio: -0.1 })],
    ['a fill ratio that is no number', withFill({ sunRatio: Number.NaN })],
    ['an endless fill ratio', withFill({ sunRatio: Infinity })],
    ['a fractional sky colour', withFill({ skyColour: 0.5 })],
    ['a ground colour above white', withFill({ groundColour: 0x1000000 })],
    ['a negative veil colour', withHaze({ veilColour: -1 })],
    ['a haze start below 0', withHaze({ startRatio: -0.1 })],
    ['a haze start at the draw distance', withHaze({ startRatio: 1 })],
    ['a haze start that is no number', withHaze({ startRatio: Number.NaN })],
    ['a density knee of 0', withHaze({ densityKneeWeight: 0 })],
    ['a density knee above 1', withHaze({ densityKneeWeight: 1.1 })],
    ['a knee that is no number', withHaze({ densityKneeWeight: Number.NaN })],
    [
      'an exposure offset that is no number',
      {
        ...OLD_TOWN_LOOK,
        exposureOffsetEv: { ...exposureOffsetEv, neutral: Number.NaN },
      },
    ],
  ];

  it.each(bad)('is refused by the check and both readers: %s', (_, look) => {
    expect(() => checkedMapLook(look)).toThrow(RangeError);
    expect(() => mapLookParameters(0, 'neutral', { look })).toThrow(RangeError);
    const scene = new THREE.Scene();
    const light = mapLookFill(scene);
    expect(() => light.setIntensity(2, 1, look)).toThrow(RangeError);
    expect(light.light.intensity).toBe(0);
    expect(light.light.color.getHex()).toBe(MAP_LOOK.fill.skyColour);
    expect(hemispheres(scene)).toHaveLength(0);
  });

  it.each([MAP_LOOK, OLD_TOWN_LOOK])('is neither shipped look', (look) => {
    expect(checkedMapLook(look)).toBe(look);
  });

  it('is not one at the ends of each range', () => {
    const look: MapLook = {
      exposureOffsetEv: { neutral: 0, aces: null },
      fill: { skyColour: 0, groundColour: 0xffffff, sunRatio: 0 },
      haze: { veilColour: 0xffffff, startRatio: 0, densityKneeWeight: 1 },
    };
    expect(mapLookParameters(0, 'neutral', { look }).densityScale).toBe(1);
    expect(() =>
      mapLookFill(new THREE.Scene()).setIntensity(1, 1, look)
    ).not.toThrow();
  });
});
