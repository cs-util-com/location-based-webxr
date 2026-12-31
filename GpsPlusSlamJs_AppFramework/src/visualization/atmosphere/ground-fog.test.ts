import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { AtmosphereHaze, type HazeGroundLayer } from './atmosphere-haze.js';
import {
  createGroundFog,
  type GroundFog,
  type GroundFogEdge,
  type GroundFogLandFrame,
  groundFogShareAt,
} from './ground-fog.js';
import { FOG_EDGE_CELLS, FOG_LAND_CELLS } from './ground-fog-maps.js';

const EDGE: GroundFogEdge = {
  centre: { x: 100, z: -50 },
  halfM: 3000,
  data: new Float32Array(FOG_EDGE_CELLS ** 2),
};
/** Noon's light. */
const light = () => ({
  level: new THREE.Vector3(0.4, 0.4, 0.4),
  sun: new THREE.Vector3(0.35, 0.35, 0.35),
  sunUp: 0.9,
  sunEast: 0,
});
const LAND: Omit<GroundFogLandFrame, 'atMs'> = {
  nearFromWorld: new THREE.Matrix4(),
  lift: new THREE.Vector3(1, 1, 1),
  exposureRatio: 1,
  height: () => 0,
  landDrawn: 1,
};
const uniform = <T>(layer: HazeGroundLayer, name: string) =>
  layer.uniforms[name]!.value as T;
const density = (layer: HazeGroundLayer) =>
  uniform<THREE.Vector3>(layer, 'fogAir').x;

/** Frames 16 ms apart, as a page draws them. */
function frames(
  fog: GroundFog,
  count: number,
  from: number,
  land: Partial<GroundFogLandFrame> = {}
): number {
  let atMs = from;
  for (let i = 0; i < count; i++) {
    atMs += 16;
    fog.follow({ heightM: 100, light });
    fog.matchLand({ ...LAND, ...land, atMs });
  }
  return atMs;
}
/** So long until the land is read and the fog is whole. */
const SETTLED = 200;

describe('groundFogShareAt', () => {
  // WHY: from high up the satellite picture shows the real land; a fog over it
  // would cover what is true.
  it('is whole near the ground and nothing from high up', () => {
    expect(groundFogShareAt(-5)).toBe(1);
    expect(groundFogShareAt(2500)).toBe(1);
    expect(groundFogShareAt(20_000)).toBe(0);
    expect(groundFogShareAt(6000)).toBeGreaterThan(0);
    expect(groundFogShareAt(6000)).toBeLessThan(1);
  });
});

describe('createGroundFog', () => {
  // WHY THIS TEST MATTERS. The fog's limit is the drawn city: with none it must
  // be off, or a page that is still loading stands in fog.
  it('needs a city, and its land', () => {
    const fog = createGroundFog('m4');
    let atMs = frames(fog, SETTLED, 0);
    expect(density(fog.near)).toBe(0);
    fog.setEdge(EDGE);
    atMs = frames(fog, 5, atMs);
    expect(density(fog.near)).toBe(0);
    atMs = frames(fog, SETTLED, atMs);
    expect(fog.share()).toBe(1);
    expect(density(fog.near)).toBeCloseTo(1 / 60);
    expect(density(fog.globe)).toBe(density(fog.near));
    fog.setEdge(undefined);
    frames(fog, 1, atMs);
    expect(density(fog.near)).toBe(0);
    fog.dispose();
  });

  // WHY THIS TEST MATTERS. The scene with the wide land can fail, or not be
  // drawn (a camera picture behind the city, a page without a globe). The fog
  // then stood at full strength over a land that nobody had read. Off in such
  // a frame, from the first one on, and it comes back.
  it('is off in every frame without the land around the city', () => {
    const fog = createGroundFog('m2');
    fog.setEdge(EDGE);
    fog.follow({ heightM: 100, light });
    expect(density(fog.near)).toBe(0);
    const atMs = frames(fog, SETTLED, 0);
    expect(density(fog.near)).toBeGreaterThan(0);
    fog.follow({ heightM: 100, light });
    expect(density(fog.near)).toBe(0);
    frames(fog, 1, atMs);
    expect(density(fog.near)).toBeGreaterThan(0);
    fog.dispose();
  });

  // WHY THIS TEST MATTERS. On a first visit the heights come in for a minute
  // or two. The fog may neither stand before them nor jump when they arrive.
  it('comes in without a jump while the land arrives in pieces', () => {
    const fog = createGroundFog('m4');
    fog.setEdge(EDGE);
    let atMs = 0;
    let before = 0;
    const biggest = (count: number, land: Partial<GroundFogLandFrame>) => {
      let most = 0;
      for (let i = 0; i < count; i++) {
        atMs = frames(fog, 1, atMs, land);
        most = Math.max(most, Math.abs(fog.share() - before));
        before = fog.share();
      }
      return most;
    };
    expect(biggest(100, { height: () => undefined })).toBe(0);
    fog.landChanged();
    expect(biggest(SETTLED, { height: () => 30 })).toBeLessThan(0.03);
    fog.landChanged();
    expect(biggest(SETTLED, { height: () => 500 })).toBe(0);
    expect(before).toBe(1);
    // The relief's own fade is followed as it is.
    expect(biggest(1, { landDrawn: 0.98 })).toBeCloseTo(0.02);
    fog.dispose();
  });

  // WHY THIS TEST MATTERS. From high up no fog shows, and a page that starts
  // there would read the whole land for nothing. It must be read when the camera
  // comes down, and the fog must then come in as it does at the start.
  it('reads no land from too high up, and reads it on the way down', () => {
    const fog = createGroundFog('m4');
    fog.setEdge(EDGE);
    let asked = 0;
    const height = () => {
      asked += 1;
      return 30;
    };
    const at = (heightM: number, atMs: number) => {
      fog.follow({ heightM, light });
      fog.matchLand({ ...LAND, height, atMs });
    };
    let atMs = 0;
    for (let i = 0; i < SETTLED; i++) at(13_000, (atMs += 16));
    expect(asked).toBe(0);
    let before = 0;
    for (let i = 0; i < SETTLED; i++) {
      at(2000, (atMs += 16));
      expect(fog.share() - before).toBeLessThan(0.03);
      before = fog.share();
    }
    expect(asked).toBe(FOG_LAND_CELLS ** 2);
    expect(before).toBe(1);
    fog.dispose();
  });

  it('forgets the land when the scene moves to another place', () => {
    // WHY: the heights of one city under another are a wrong land.
    const fog = createGroundFog('m4');
    fog.setEdge(EDGE);
    const atMs = frames(fog, SETTLED, 0);
    fog.placeChanged();
    frames(fog, 1, atMs);
    expect(fog.share()).toBe(0);
    fog.dispose();
  });

  // WHY THIS TEST MATTERS. The fog's colour is the light on the ground. The
  // scene around the city has an exposure of its own, and at a low sun the
  // city's ground is lit up beside it: without both, one fog has two
  // brightnesses and a line where the scenes meet.
  it('is equally bright in both scenes', () => {
    const fog = createGroundFog('m4');
    fog.setEdge(EDGE);
    const side = {
      ...LAND,
      atMs: 16,
      lift: new THREE.Vector3(2, 3, 4),
      exposureRatio: 0.5,
    };
    fog.follow({ heightM: 100, light });
    const plain = uniform<THREE.Vector3>(fog.near, 'fogLight').clone();
    expect(plain.x).toBeCloseTo(0.4);
    // Twice in one frame must not light it up twice.
    fog.matchLand(side);
    fog.matchLand(side);
    expect(uniform<THREE.Vector3>(fog.near, 'fogLight').z).toBeCloseTo(
      4 * plain.z
    );
    expect(uniform<THREE.Vector3>(fog.globe, 'fogLight').z).toBeCloseTo(
      2 * plain.z
    );
    fog.dispose();
  });

  // WHY: the two scenes of a frame share one drift and one map, or a bank breaks
  // at the line between them; each reads them from its own world.
  it('shows both scenes one fog, each from its own world', () => {
    const fog = createGroundFog('m2');
    for (const name of ['fogMaps', 'fogAir', 'fogMix', 'fogEdge', 'fogLand']) {
      expect(fog.globe.uniforms[name], name).toBe(fog.near.uniforms[name]);
    }
    expect(fog.globe.uniforms['fogTime']).toBe(fog.near.uniforms['fogTime']);
    fog.setEdge(EDGE);
    const nearFromWorld = new THREE.Matrix4().makeTranslation(1, 2, 3);
    frames(fog, 1, 0, { nearFromWorld });
    expect(uniform(fog.globe, 'fogFrom')).toEqual(nearFromWorld);
    expect(uniform(fog.near, 'fogFrom')).toEqual(new THREE.Matrix4());
    fog.dispose();
  });

  it('has more banks in the morning than at noon', () => {
    // WHY: the hour has to reach the shader.
    const fog = createGroundFog('m4');
    fog.setEdge(EDGE);
    const cover = (sunUp: number, sunEast: number) => {
      fog.follow({
        heightM: 100,
        light: () => ({ ...light(), sunUp, sunEast }),
      });
      return uniform<THREE.Vector4>(fog.near, 'fogMix').z;
    };
    expect(cover(0.2, 0.9)).toBeGreaterThan(cover(0.95, 0));
    fog.dispose();
  });

  /** The drift after frames at these times, ms, in seconds. */
  const driftedS = (times: readonly number[], still = false) => {
    const fog = createGroundFog('m4', { still });
    for (const atMs of times) fog.drift(atMs);
    const seconds = uniform<number>(fog.near, 'fogTime');
    expect(uniform(fog.globe, 'fogTime')).toBe(seconds);
    fog.dispose();
    return seconds;
  };
  const steady = (perSecond: number, seconds: number, from = 5000) =>
    Array.from(
      { length: perSecond * seconds + 1 },
      (_, i) => from + (i * 1000) / perSecond
    );

  // WHY: the banks' speed is in metres a second, however often a page draws.
  it('drifts with the clock at 10 and at 60 frames a second', () => {
    for (const perSecond of [10, 60]) {
      expect(driftedS(steady(perSecond, 4)), String(perSecond)).toBeCloseTo(4);
    }
  });

  // WHY THIS TEST MATTERS. A page may draw no frame for minutes. By its clock
  // the banks would then stand kilometres away in the next one.
  it('goes on from where it stood after a rest', () => {
    const before = steady(60, 1);
    const last = before.at(-1)!;
    const step = driftedS([...before, last + 60_000]) - driftedS(before);
    expect(step).toBeGreaterThan(0);
    // A quarter of a second, but for rounding.
    expect(step).toBeLessThan(0.2501);
    // The first frame of a page that is open for long is no rest either.
    expect(driftedS([3_600_000])).toBe(0);
  });

  it('never drifts back', () => {
    // WHY: a clock that steps back would make every bank jump.
    expect(driftedS([5000, 5100, 4000, 4100])).toBeCloseTo(0.2);
  });

  // WHY: a visitor who asked for less motion must not get drifting fog.
  it('stands for less motion', () => {
    expect(driftedS(steady(10, 4), true)).toBe(0);
  });

  // WHY: a wrong edge must not leave the city before it in the picture, and a
  // number that is none would black out the ground.
  it('refuses a wrong edge and is off after it', () => {
    const fog = createGroundFog('m4');
    fog.setEdge(EDGE);
    const atMs = frames(fog, SETTLED, 0);
    for (const wrong of [
      { ...EDGE, halfM: 0 },
      { ...EDGE, halfM: NaN },
      { ...EDGE, centre: { x: Infinity, z: 0 } },
      { ...EDGE, data: new Float32Array(3) },
    ]) {
      expect(() => fog.setEdge(wrong)).toThrow(RangeError);
    }
    frames(fog, 1, atMs);
    expect(fog.share()).toBe(0);
    fog.dispose();
  });

  it('asks for no light when nothing is drawn', () => {
    // WHY: it is worked out from the whole scene, in every frame.
    const fog = createGroundFog('m4');
    const asked = vi.fn(light);
    fog.follow({ heightM: 100, light: asked });
    fog.setEdge(EDGE);
    fog.follow({ heightM: 50_000, light: asked });
    expect(asked).not.toHaveBeenCalled();
    fog.follow({ heightM: 100, light: asked });
    expect(asked).toHaveBeenCalledTimes(1);
    fog.dispose();
  });
});

describe('the haze with a ground layer', () => {
  const compile = (haze: AtmosphereHaze) => {
    const material = new THREE.MeshStandardMaterial();
    haze.apply(material);
    const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
    const shader = {
      vertexShader,
      fragmentShader,
      uniforms: THREE.UniformsUtils.clone(uniforms),
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return { shader, key: material.customProgramCacheKey() };
  };

  // WHY THIS TEST MATTERS. The layer is an option: a page without it must keep
  // the program it had, and one with it must not share that program's key, or
  // three would draw one of the two with the other's shader. And it lies on the
  // ground, under the air: mixed in after the air it would keep its brightness
  // from any height, which is what makes a low fog glow at a low sun.
  it('is compiled in only when given, under a key of its own, before the air', () => {
    const keys = new Set<string>();
    for (const alongView of [false, true]) {
      const plain = compile(
        new AtmosphereHaze({ visibilityKm: 45, alongView })
      );
      keys.add(plain.key);
      expect(plain.shader.fragmentShader).not.toMatch(/atmGroundLayer|fogMaps/);
      for (const quality of ['full', 'light'] as const) {
        const fog = createGroundFog('m4', { quality });
        const { shader, key } = compile(
          new AtmosphereHaze({
            visibilityKm: 45,
            alongView,
            groundLayer: fog.near,
          })
        );
        keys.add(key);
        expect(shader.fragmentShader).toContain(fog.near.glsl);
        expect(shader.fragmentShader).toMatch(
          /gl_FragColor\.rgb = atmGroundLayer\([\s\S]*gl_FragColor\.rgb = gl_FragColor\.rgb \* atmHazeKeep/
        );
        expect(shader.uniforms['fogAir']).toBe(fog.near.uniforms['fogAir']);
        fog.dispose();
      }
    }
    expect(keys.size).toBe(6);
  });
});
