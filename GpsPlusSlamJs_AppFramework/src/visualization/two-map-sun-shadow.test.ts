/**
 * Tests for the cached two-map sun shadow's controller, with real three.js
 * objects and no renderer.
 *
 * Why this file matters: the city shadow's cost lives in WHEN each map
 * renders. An orbit that renders a map, or a sun step that renders one map
 * twice, is a hitch on every drag; a far light sorted before the sun takes
 * the sun's shadow away entirely; a depth bias that grows with the far
 * plane, or a camera whose projection matrix lags its bounds, shows as
 * acne or holes only in a browser. Each of those is pinned here.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { nearFadeFar, type CityBox } from './shadow-fit.js';
import type { Vec3 } from './sun-shadow-rig.js';
import type { ShadowTier } from './two-map-shadow-rig.js';
import {
  createTwoMapSunShadow,
  type TwoMapShadowInput,
} from './two-map-sun-shadow.js';

const DEG = Math.PI / 180;
const sunAt = (azDeg: number, elDeg: number): Vec3 => [
  Math.cos(elDeg * DEG) * Math.cos(azDeg * DEG),
  Math.sin(elDeg * DEG),
  Math.cos(elDeg * DEG) * Math.sin(azDeg * DEG),
];

const CITY: CityBox = { centre: [0, 0, 0], halfExtentM: 2000, maxHeightM: 80 };

const input = (over: Partial<TwoMapShadowInput> = {}): TwoMapShadowInput => ({
  sunDir: sunAt(200, 30),
  target: [100, 0, -50],
  cameraDistanceM: 200,
  city: CITY,
  casterGeneration: 'build:1',
  ...over,
});

function rig(tier: ShadowTier = 'high', split = false) {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  scene.add(sun, sun.target);
  const shadow = createTwoMapSunShadow({
    sun,
    parent: scene,
    tier,
    options: { split },
  });
  /**
   * Which maps were asked to render since the last call, drawn as three does
   * it: the map is there from the first render on, and the flag cleared.
   */
  const consume = (): [boolean, boolean] => {
    const near = sun.shadow.needsUpdate;
    const far = shadow.farLight?.shadow.needsUpdate ?? false;
    for (const light of [sun, shadow.farLight]) {
      if (light?.shadow.needsUpdate) {
        light.shadow.map ??= new THREE.WebGLRenderTarget(1, 1);
      }
    }
    sun.shadow.needsUpdate = false;
    if (shadow.farLight) shadow.farLight.shadow.needsUpdate = false;
    return [near, far];
  };
  return { scene, sun, shadow, consume };
}

/** How far the light's aim (target toward light) is from `dir`, per axis. */
function aimError(light: THREE.DirectionalLight, dir: Vec3): number {
  const aim = light.position.clone().sub(light.target.position).normalize();
  return Math.max(
    Math.abs(aim.x - dir[0]),
    Math.abs(aim.y - dir[1]),
    Math.abs(aim.z - dir[2])
  );
}

/** The casting directional lights in three's order (scene traversal). */
function castingLights(scene: THREE.Scene): THREE.DirectionalLight[] {
  const out: THREE.DirectionalLight[] = [];
  scene.traverse((o) => {
    if ((o as THREE.DirectionalLight).isDirectionalLight && o.castShadow) {
      out.push(o as THREE.DirectionalLight);
    }
  });
  return out;
}

describe('createTwoMapSunShadow: when maps render', () => {
  it('renders both maps once for a sun step, and nothing for the same state', () => {
    const { shadow, consume } = rig();
    shadow.update(input());
    expect(consume()).toEqual([true, true]);
    shadow.update(input());
    expect(consume()).toEqual([false, false]);
    shadow.update(input({ sunDir: sunAt(200, 31) }));
    expect(consume()).toEqual([true, true]);
    expect(shadow.renders).toBe(4);
  });

  it('with split frames renders near now and far in the next frame', () => {
    const { shadow, consume } = rig('high', true);
    expect(shadow.update(input()).again).toBe(true);
    expect(consume()).toEqual([true, false]);
    expect(shadow.update(input()).again).toBe(false);
    expect(consume()).toEqual([false, true]);
    shadow.update(input());
    expect(consume()).toEqual([false, false]);
  });

  it('renders nothing for an orbit inside the near square', () => {
    const { shadow, consume } = rig();
    shadow.update(input());
    consume();
    // Orbiting turns the camera around the same target at the same distance.
    for (let i = 0; i < 10; i += 1) {
      shadow.update(input());
      expect(consume()).toEqual([false, false]);
    }
  });

  it('renders only the near map for a pan past the re-centre threshold or a zoom step', () => {
    const { shadow, consume } = rig();
    shadow.update(input());
    consume();
    // R is 240 m at 200 m; the default re-centre is a quarter of R.
    shadow.update(input({ target: [100 + 30, 0, -50] }));
    expect(consume()).toEqual([false, false]);
    shadow.update(input({ target: [100 + 80, 0, -50] }));
    expect(consume()).toEqual([true, false]);
    shadow.update(input({ target: [180, 0, -50], cameraDistanceM: 300 }));
    expect(consume()).toEqual([true, false]);
  });

  it('re-renders the far map for any move of the city centre', () => {
    const { shadow, consume } = rig();
    shadow.update(input());
    consume();
    // 100 m is far below a quarter of the city's 2000 m half extent.
    shadow.update(input({ city: { ...CITY, centre: [100, 0, 0] } }));
    expect(consume()).toEqual([false, true]);
  });

  it('with split frames never starves the far map under continuous sun steps', () => {
    const { shadow, consume } = rig('high', true);
    let farRenders = 0;
    let nearRenders = 0;
    for (let i = 0; i < 12; i += 1) {
      shadow.update(input({ sunDir: sunAt(200, 30 + i) }));
      const [near, far] = consume();
      // A deferred map must not render anyway (with an empty fit).
      expect(near && far).toBe(false);
      if (far) farRenders += 1;
      if (near) nearRenders += 1;
    }
    // Both want a render every frame; they must take turns.
    expect(farRenders).toBe(6);
    expect(nearRenders).toBe(6);
    expect(shadow.renders).toBe(12);
  });

  // A re-anchor moves the city box in any axis, the height too (a lower
  // ground); the one-map tier keys its only map on the box as well.
  it('re-renders the whole-city map for a vertical move or a low-tier re-anchor', () => {
    const high = rig();
    high.shadow.update(input());
    high.consume();
    high.shadow.update(input({ city: { ...CITY, centre: [0, -12, 0] } }));
    expect(high.consume()).toEqual([false, true]);
    high.shadow.update(input({ city: { ...CITY, centre: [0, -12.004, 0] } }));
    expect(high.consume()).toEqual([false, false]);

    const low = rig('low');
    low.shadow.update(input());
    low.consume();
    low.shadow.update(input({ city: { ...CITY, centre: [100, 0, 0] } }));
    expect(low.consume()).toEqual([true, false]);
    low.shadow.update(input({ city: { ...CITY, maxHeightM: 120 } }));
    expect(low.consume()).toEqual([true, false]);
  });

  it('renders both maps for a caster change', () => {
    const { shadow, consume } = rig();
    shadow.update(input());
    consume();
    shadow.update(input({ casterGeneration: 'build:2' }));
    expect(consume()).toEqual([true, true]);
  });

  // Why this matters: a page opened at night had two casting lights and no
  // map at all, WebGL then refuses every draw of a lit material, and the
  // whole city was black.
  it('gives every casting light a map once when it starts below the floor', () => {
    for (const tier of ['low', 'phone', 'high'] as const) {
      const { shadow, consume, sun } = rig(tier);
      const night = input({ sunDir: sunAt(200, -15) });
      const two = shadow.farLight !== undefined;
      shadow.update(night);
      expect(consume()).toEqual([true, two]);
      shadow.update(night);
      expect(consume()).toEqual([false, false]);
      // Not a render of the rule: the first sun above the floor still is one.
      expect(shadow.renders).toBe(0);
      expect(sun.shadow.intensity).toBe(0);
      shadow.update(input());
      expect(consume()).toEqual([true, two]);
    }
  });
});

// Why this matters: a page opened at night had two casting lights and no
// map at all, WebGL then refuses every draw of a lit material, and the
// whole city was black.
it('gives every casting light a map once when it starts below the floor', () => {
  for (const tier of ['low', 'phone', 'high'] as const) {
    const { shadow, consume, sun } = rig(tier);
    const night = input({ sunDir: sunAt(200, -15) });
    const two = shadow.farLight !== undefined;
    shadow.update(night);
    expect(consume()).toEqual([true, two]);
    shadow.update(night);
    expect(consume()).toEqual([false, false]);
    // Not a render of the rule: the first sun above the floor still is one.
    expect(shadow.renders).toBe(0);
    expect(sun.shadow.intensity).toBe(0);
    shadow.update(input());
    expect(consume()).toEqual([true, two]);
  }
});

describe('createTwoMapSunShadow: the sun ramp, the floor and the horizon', () => {
  it('requests no map below the floor, keeps the program key, and aims along the sun', () => {
    const { sun, shadow, scene, consume } = rig();
    shadow.update(input());
    consume();
    const before = castingLights(scene).length;
    for (const el of [1.5, 0, -6]) {
      const dir = sunAt(200, el);
      shadow.update(input({ sunDir: dir }));
      expect(consume()).toEqual([false, false]);
      expect(sun.shadow.intensity).toBe(0);
      expect(castingLights(scene)).toHaveLength(before);
      const aim = sun.position.clone().sub(sun.target.position).normalize();
      expect(aim.x).toBeCloseTo(dir[0], 9);
      expect(aim.y).toBeCloseTo(dir[1], 9);
      expect(aim.z).toBeCloseTo(dir[2], 9);
    }
    shadow.update(input({ sunDir: sunAt(200, 5) }));
    expect(sun.shadow.intensity).toBeCloseTo(0.5, 9);
    expect(consume()).toEqual([true, true]);
  });
});

describe('createTwoMapSunShadow: the lights', () => {
  it.each<ShadowTier>(['low', 'phone', 'high'])(
    'makes the sun light 0 and shadow 0 in tier %s',
    (tier) => {
      const { scene, sun, shadow } = rig(tier);
      const lights = castingLights(scene);
      expect(lights[0]).toBe(sun);
      expect(lights).toHaveLength(tier === 'low' ? 1 : 2);
      expect(shadow.farLight === undefined).toBe(tier === 'low');
    }
  );

  it('pins the depth bias to 0 on both lights for any distance', () => {
    const { sun, shadow } = rig();
    for (const maxHeightM of [0, 80, 500]) {
      shadow.update(
        input({
          city: { ...CITY, maxHeightM },
          casterGeneration: `h${maxHeightM}`,
        })
      );
      expect(sun.shadow.bias).toBe(0);
      expect(shadow.farLight?.shadow.bias).toBe(0);
    }
  });

  it("matches each shadow camera's projection matrix to its bounds", () => {
    const { sun, shadow } = rig();
    shadow.update(input());
    for (const light of [sun, shadow.farLight!]) {
      const camera = light.shadow.camera;
      const expected = new THREE.Matrix4().makeOrthographic(
        camera.left,
        camera.right,
        camera.top,
        camera.bottom,
        camera.near,
        camera.far
      );
      expect(camera.projectionMatrix.elements).toEqual(expected.elements);
    }
    // The near far plane starts the fade 0.9 R past the centre.
    const D = sun.position.distanceTo(sun.target.position);
    expect(sun.shadow.camera.far).toBeCloseTo(nearFadeFar(D, 240, 0.9), 6);
    expect(sun.shadow.camera.right).toBe(240);
    expect(shadow.farLight!.shadow.camera.right).toBe(CITY.halfExtentM);
  });

  it('refuses a sun that is not a child of the parent', () => {
    const sun = new THREE.DirectionalLight();
    expect(() =>
      createTwoMapSunShadow({ sun, parent: new THREE.Scene(), tier: 'high' })
    ).toThrow(RangeError);
  });
});

describe('createTwoMapSunShadow: release, restore, tiers and dispose', () => {
  it('release frees both maps and renders nothing until restore, then once', () => {
    const { sun, shadow, consume } = rig();
    shadow.update(input());
    consume();
    const disposed: string[] = [];
    for (const [name, light] of [
      ['near', sun],
      ['far', shadow.farLight!],
    ] as const) {
      const map = new THREE.WebGLRenderTarget(2, 2);
      map.dispose = () => {
        disposed.push(name);
      };
      light.shadow.map = map;
    }
    shadow.release();
    expect(disposed.sort()).toEqual(['far', 'near']);
    expect(sun.shadow.map).toBeNull();
    shadow.update(input({ sunDir: sunAt(200, 40) }));
    expect(consume()).toEqual([false, false]);
    shadow.restore();
    shadow.update(input({ sunDir: sunAt(200, 40) }));
    expect(consume()).toEqual([true, true]);
    shadow.update(input({ sunDir: sunAt(200, 40) }));
    expect(consume()).toEqual([false, false]);
  });

  it('setTier off stops casting and removes the far light; a tier brings them back', () => {
    const { scene, sun, shadow } = rig();
    shadow.setTier('off');
    expect(castingLights(scene)).toHaveLength(0);
    expect(scene.children.some((c) => c.name === 'two-map far shadow')).toBe(
      false
    );
    expect(shadow.update(input())).toEqual({
      near: false,
      far: false,
      again: false,
    });
    shadow.setTier('low');
    expect(castingLights(scene)).toEqual([sun]);
    shadow.update(input());
    expect(sun.shadow.camera.right).toBe(CITY.halfExtentM);
    shadow.setTier('high');
    expect(castingLights(scene)[0]).toBe(sun);
    expect(castingLights(scene)).toHaveLength(2);
  });

  it('setTier off leaves the light along the newest sun, and keeps it following', () => {
    const { sun, shadow } = rig();
    shadow.update(input({ sunDir: sunAt(120, 50) }));
    const evening = sunAt(260, 12);
    shadow.update(input({ sunDir: evening }));
    shadow.setTier('off');
    expect(aimError(sun, evening)).toBeLessThan(1e-9);
    const later = sunAt(275, 4);
    shadow.update(input({ sunDir: later }));
    expect(aimError(sun, later)).toBeLessThan(1e-9);
  });

  // Released is hands-off: the view is suspended and draws nothing, so a
  // light move or a strength write would only be undone by restore; while
  // released the shadow must draw nothing from the freed (empty) maps.
  it('touches nothing while released, and restore re-aims and renders at once', () => {
    const { sun, shadow, consume } = rig();
    shadow.update(input());
    consume();
    shadow.release();
    expect(sun.shadow.intensity).toBe(0);
    const before = sun.position.toArray();
    const later = sunAt(250, 20);
    expect(shadow.update(input({ sunDir: later }))).toEqual({
      near: false,
      far: false,
      again: false,
    });
    expect(sun.position.toArray()).toEqual(before);
    expect(sun.shadow.intensity).toBe(0);
    expect(consume()).toEqual([false, false]);
    shadow.restore();
    expect(aimError(sun, later)).toBeLessThan(1e-9);
    expect(sun.shadow.intensity).toBe(1);
    expect(consume()).toEqual([true, true]);
    // A second restore is a no-op.
    shadow.restore();
    expect(consume()).toEqual([false, false]);
  });

  it('keeps a tier switched while released at intensity 0', () => {
    const { sun, shadow, consume } = rig();
    shadow.update(input());
    shadow.release();
    shadow.setTier('low');
    expect(sun.shadow.intensity).toBe(0);
    shadow.update(input());
    expect(consume()).toEqual([false, false]);
    shadow.restore();
    expect(sun.shadow.camera.right).toBe(CITY.halfExtentM);
  });

  it('dispose leaves the light along the newest sun', () => {
    const { sun, shadow } = rig();
    shadow.update(input({ sunDir: sunAt(120, 50) }));
    const evening = sunAt(260, 12);
    shadow.update(input({ sunDir: evening }));
    shadow.dispose();
    expect(aimError(sun, evening)).toBeLessThan(1e-9);
  });

  it('dispose restores the sun and stops for good', () => {
    const { scene, sun, shadow } = rig();
    shadow.update(input());
    shadow.dispose();
    expect(sun.castShadow).toBe(false);
    expect(sun.shadow.intensity).toBe(1);
    expect(castingLights(scene)).toHaveLength(0);
    shadow.restore();
    shadow.setTier('high');
    expect(shadow.update(input()).near).toBe(false);
    expect(castingLights(scene)).toHaveLength(0);
  });

  it('refuses a non-finite input', () => {
    const { shadow } = rig();
    expect(() => shadow.update(input({ target: [Number.NaN, 0, 0] }))).toThrow(
      RangeError
    );
    expect(() => shadow.update(input({ cameraDistanceM: 0 }))).toThrow(
      RangeError
    );
  });

  // A short vector reads as a low sun: the shadow would fade out silently.
  it('refuses a sun direction that is not a unit vector', () => {
    const { shadow } = rig();
    expect(() => shadow.update(input({ sunDir: [0, 0.5, 0] }))).toThrow(
      RangeError
    );
    expect(() => shadow.update(input({ sunDir: [0, 0, 0] }))).toThrow(
      RangeError
    );
  });

  // With no margin the caster distance can equal R and the pose throws for
  // a high sun, deep inside a frame; refuse it where it is configured.
  it('refuses a margin that is not > 0', () => {
    for (const marginM of [0, -1, Number.NaN]) {
      const scene = new THREE.Scene();
      const sun = new THREE.DirectionalLight();
      scene.add(sun);
      expect(() =>
        createTwoMapSunShadow({
          sun,
          parent: scene,
          tier: 'high',
          options: { marginM },
        })
      ).toThrow(RangeError);
    }
  });
});
