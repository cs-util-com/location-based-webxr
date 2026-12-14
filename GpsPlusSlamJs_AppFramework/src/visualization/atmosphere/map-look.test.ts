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
  altitudeBlend,
  mapLookFill,
  mapLookParameters,
} from './map-look.js';

const TODAY = { todayStartRatio: 0.66 };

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

describe('mapLookParameters', () => {
  // Weight 0 is today's physical look: an app that wires the module in at
  // weight 0 must render what it rendered before.
  it("gives exactly today's parameters at weight 0", () => {
    expect(mapLookParameters(0, 'neutral', TODAY)).toEqual({
      exposureOffsetEv: 0,
      fillRatio: 0,
      veil: null,
      densityScale: 1,
      hazeStartRatio: 0.66,
    });
  });

  it('gives the full map look at weight 1', () => {
    expect(mapLookParameters(1, 'neutral', TODAY)).toEqual({
      exposureOffsetEv: 2.15,
      fillRatio: 0.75 / 4.6,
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

  // The function only computes: each parameter goes to the writer that
  // already writes it, so it must not touch a scene it might be handed.
  it('writes nothing: a scene passed through is unchanged', () => {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x123456, 100, 200);
    const material = new THREE.MeshStandardMaterial();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    const before = JSON.stringify(scene.toJSON());
    const fog = scene.fog;
    const args = [0.7, 'neutral', TODAY] as const;
    const unsafe = mapLookParameters as unknown as (
      ...a: readonly unknown[]
    ) => unknown;
    unsafe(...args, scene);
    expect(scene.fog).toBe(fog);
    expect(JSON.stringify(scene.toJSON())).toBe(before);
    expect(material.version).toBe(0);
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
  const hemispheres = (scene: THREE.Scene) =>
    scene.children.filter((c) => c instanceof THREE.HemisphereLight);

  it('is one hemisphere light in the map look colours, absent at weight 0', () => {
    const scene = new THREE.Scene();
    const fill = mapLookFill(scene);
    expect(hemispheres(scene)).toHaveLength(0);
    expect(fill.light.color.getHex()).toBe(MAP_LOOK.fill.skyColour);
    expect(fill.light.groundColor.getHex()).toBe(MAP_LOOK.fill.groundColour);
    fill.setIntensity(4.6, 1);
    expect(hemispheres(scene)).toEqual([fill.light]);
    fill.setIntensity(4.6, 0);
    expect(hemispheres(scene)).toHaveLength(0);
    expect(fill.light.intensity).toBe(0);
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
