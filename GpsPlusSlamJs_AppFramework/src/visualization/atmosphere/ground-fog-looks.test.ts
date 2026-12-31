import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { glslFloat } from '../../utils/glsl-float.js';
import { FOG_LAND_FOLLOWS_FROM_M, FOG_LAND_HALF_M } from './ground-fog-land.js';
import {
  GROUND_FOG_DRIFT,
  GROUND_FOG_ENDS,
  GROUND_FOG_LOOKS,
  GROUND_FOG_STEPS,
  groundFogChoice,
  groundFogCoverAt,
  groundFogGlsl,
  groundFogLight,
} from './ground-fog-looks.js';

const luma = ({ x, y, z }: THREE.Vector3) =>
  0.2126 * x + 0.7152 * y + 0.0722 * z;

describe('groundFogLight', () => {
  const sky = new THREE.Vector3(0.02, 0.03, 0.06);
  const at = (deg: number) => {
    const up = Math.sin((deg * Math.PI) / 180);
    const sun = new THREE.Vector3(0.35, 0.2, 0.1);
    const level = sky.clone().addScaledVector(sun, Math.max(0, up));
    return {
      level,
      light: groundFogLight({ level, sun, sunUp: up }, new THREE.Vector3()),
    };
  };

  // WHY THIS TEST MATTERS. At a low sun the air high above is still lit while
  // the ground is nearly dark. Fog in that air's colour glowed at the city's
  // edge; it lies on the ground, so it may only be as bright as the ground's
  // own light makes it, plus the little a flat sun gives to upright drops.
  it('follows the light on the ground down to sunset, and gets warmer', () => {
    for (const deg of [60, 30, 20]) {
      const { level, light } = at(deg);
      expect(luma(light) / luma(level), String(deg)).toBeLessThan(1.25);
      expect(luma(light) / luma(level), String(deg)).toBeGreaterThan(0.99);
    }
    for (const deg of [10, 5, 2, 0.5, 0]) {
      const { level, light } = at(deg);
      expect(luma(light) / luma(level), String(deg)).toBeLessThan(2.5);
    }
    const warmth = (v: THREE.Vector3) => v.x / v.z;
    // Warm to the eye too: the fog's bluish white must not turn it grey.
    expect(warmth(at(5).light)).toBeGreaterThan(1.6 * warmth(at(5).level));
    // No sun, no light of its own.
    const night = at(-6);
    expect(night.light.toArray()).toEqual(night.level.toArray());
  });
});

describe("the fog's colour by day", () => {
  // WHY THIS TEST MATTERS. Fog is white by day whatever the light's own tone:
  // drops scatter every colour alike and the eye takes daylight for white. With
  // the sun's cream or a sky the page could not read, the banks glowed yellow.
  it('is white from 21 degrees of sun on, in a warm light too', () => {
    const sun = new THREE.Vector3(0.4, 0.34, 0.24);
    for (const deg of [21, 30, 45, 65, 90]) {
      const up = Math.sin((deg * Math.PI) / 180);
      const level = sun.clone().multiplyScalar(up);
      const light = groundFogLight(
        { level, sun, sunUp: up },
        new THREE.Vector3()
      );
      expect(light.x / light.z, String(deg)).toBeLessThan(1.1);
      expect(luma(light), String(deg)).toBeCloseTo(luma(level), 5);
    }
  });
});

describe('groundFogCoverAt', () => {
  const at = (deg: number, sunEast: number) =>
    groundFogCoverAt(0.5, {
      sunUp: Math.sin((deg * Math.PI) / 180),
      sunEast: sunEast * Math.cos((deg * Math.PI) / 180),
    });

  // WHY THIS TEST MATTERS. Ground fog under a high summer sun looks wrong, and
  // none at all would show the city's edge again: few banks, never no banks.
  it('has most banks in the morning and few at a summer noon', () => {
    const morning = at(12, 1);
    const evening = at(12, -1);
    const summerNoon = at(64, 0);
    const winterNoon = at(16, 0);
    expect(morning).toBeGreaterThan(1.2 * evening);
    expect(evening).toBeCloseTo(0.5);
    expect(winterNoon).toBeCloseTo(0.5);
    expect(summerNoon).toBeLessThan(0.7 * winterNoon);
    expect(summerNoon).toBeGreaterThan(0.5 * winterNoon);
  });

  // WHY: the page's clock can run. A step in the cover would make banks jump.
  it('changes without a step through a day', () => {
    let before = at(0, 1);
    for (let hour = 0; hour <= 180; hour++) {
      const way = (hour * Math.PI) / 180;
      const now = groundFogCoverAt(0.5, {
        sunUp: Math.sin(way) * 0.9,
        sunEast: Math.cos(way),
      });
      expect(Math.abs(now - before), String(hour)).toBeLessThan(0.02);
      before = now;
    }
  });
});

describe('groundFogChoice', () => {
  // WHY THIS TEST MATTERS. The fog is part of the page: a link without the key,
  // or with a value that is gone, shows the default. Only `off` takes it away.
  it('is m4 but for m2 and off', () => {
    expect(groundFogChoice('off')).toBeUndefined();
    expect(groundFogChoice('m2')).toBe('m2');
    for (const asked of [
      null,
      undefined,
      '',
      'm4',
      'm1',
      'a',
      '1',
      '0',
      'OFF',
      'toString',
    ]) {
      expect(groundFogChoice(asked), String(asked)).toBe('m4');
    }
  });

  it('names a look for each key', () => {
    // WHY: a link names a look by its key.
    expect(Object.keys(GROUND_FOG_LOOKS).sort()).toEqual(['m2', 'm4']);
  });
});

describe('groundFogGlsl', () => {
  const code = (steps: number) =>
    groundFogGlsl(steps).replace(/\/\*[^]*?\*\/|\/\/.*$/gm, '');

  // WHY THIS TEST MATTERS. Every lit material carries this text, and the
  // globe's relief already reads 15 textures beside it. A second one here is one more
  // than many phones have.
  it('reads one texture', () => {
    for (const steps of Object.values(GROUND_FOG_STEPS)) {
      expect(code(steps).match(/uniform\s+sampler\w+/g)).toHaveLength(1);
    }
  });

  // WHY THIS TEST MATTERS. The land is known only as far as its map goes. Fog
  // beyond it has no valley to lie in: from far up it was a flat grey pattern to
  // the horizon with the map's square cut out of it. So it ends in a circle that
  // stays inside the map once the map has followed the city. After a jump of 3 to
  // 5 km that takes about 27 frames, and until then the map's rim can cut it.
  it('ends in a circle inside the map of the land', () => {
    const { fromM, toM } = GROUND_FOG_ENDS;
    expect(fromM).toBeLessThan(toM);
    // The map's own rim, 8 % of its width, is no land either.
    expect(toM + FOG_LAND_FOLLOWS_FROM_M).toBeLessThanOrEqual(
      FOG_LAND_HALF_M * (1 - 2 * 0.08)
    );
    const body = code(3).split('vec3 atmGroundLayer(')[1]!;
    // A circle around the city, not around the map or the eye.
    expect(body).toContain('length(seen.xz - fogEdge.xy)');
    const leaves = body.indexOf('if (known <= 0.0) return surface;');
    expect(leaves).toBeGreaterThan(-1);
    expect(leaves).toBeLessThan(body.indexOf('fogLandAt'));
    // Both ways out that have fog take the circle's share.
    expect(body.match(/return mix\(surface, .*, known\);/g)).toHaveLength(2);
  });

  // WHY: a fragment inside the city, and every one with the fog off, must leave
  // before the costly part. And a lower quality that took as many steps would
  // be no help on a slow phone.
  it('leaves early where there is no fog, and takes fewer steps in light', () => {
    const body = code(3).split('vec3 atmGroundLayer(')[1]!;
    // A lookup that finds nothing gives -1, which would come first as well.
    expect(body).toContain('fogAir.x <= 0.0');
    expect(body).toContain('beyond <= 0.0');
    expect(body.indexOf('fogAir.x <= 0.0')).toBeLessThan(
      body.indexOf('fogBeyond')
    );
    expect(body.indexOf('beyond <= 0.0')).toBeLessThan(
      body.indexOf('fogLandAt')
    );
    expect(GROUND_FOG_STEPS.light).toBeLessThan(GROUND_FOG_STEPS.full);
    expect(code(1)).toMatch(/i < 1\.50*; i/);
    expect(code(3)).toMatch(/i < 3\.50*; i/);
  });

  // WHY THIS TEST MATTERS. A bank is kilometres wide and seen from kilometres
  // away. At the speed of a real wind it moves less than a pixel a second, and
  // the fog looks painted on.
  it('drifts so fast that it is seen from 10 km, the gaps another way', () => {
    // A lens of 50 degrees on a picture 900 pixels high.
    const pixelM = (2 * 10_000 * Math.tan((25 * Math.PI) / 180)) / 900;
    expect(pixelM).toBeCloseTo(10, 0);
    const banks = new THREE.Vector2(...GROUND_FOG_DRIFT.banks);
    const gaps = new THREE.Vector2(...GROUND_FOG_DRIFT.gaps);
    // A wind's speed gives 0.4 and seems to stand; the pace above 1 is a taste.
    expect(banks.length() / pixelM).toBeGreaterThan(1);
    // More than a right angle apart: the banks come and go as they drift.
    expect(banks.dot(gaps)).toBeLessThan(0);
  });

  it('takes both speeds from the one constant', () => {
    // WHY: a number left in the shader would make a change of it do nothing.
    const drifts = code(3).match(/vec2\([^)]*\) \* fogTime/g);
    const text = ([x, z]: readonly [number, number]) =>
      `vec2(${glslFloat(x)}, ${glslFloat(z)}) * fogTime`;
    expect(drifts).toEqual([
      text(GROUND_FOG_DRIFT.gaps),
      text(GROUND_FOG_DRIFT.banks),
    ]);
    // A pattern moves with its speed only when the drift is taken off the place.
    expect(code(3)).not.toMatch(/xz \+ vec2\([^)]*\) \* fogTime/);
  });
});
