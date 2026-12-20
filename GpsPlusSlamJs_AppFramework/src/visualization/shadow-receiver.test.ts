import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createShadowPlane } from './shadow-receiver.js';

describe('createShadowPlane', () => {
  // A receiver that draws only the shadow, never casts, has no fog, and
  // sits in front of the coplanar ground layers.
  it('receives only, with the opacity, no fog and a polygon offset', () => {
    const plane = createShadowPlane(25, 0.42);
    const material = plane.material as THREE.ShadowMaterial;
    expect(material).toBeInstanceOf(THREE.ShadowMaterial);
    expect(material.opacity).toBe(0.42);
    expect(material.fog).toBe(false);
    expect(material.polygonOffset).toBe(true);
    expect(material.polygonOffsetFactor).toBeLessThan(0);
    expect(plane.receiveShadow).toBe(true);
    expect(plane.castShadow).toBe(false);
    plane.geometry.computeBoundingBox();
    const box = plane.geometry.boundingBox!;
    expect(box.max.x).toBeCloseTo(25, 9);
    expect(box.max.y - box.min.y).toBeLessThan(1e-9);
  });

  // Invalid dimensions or opacity would reach the renderer silently.
  it('refuses a bad size or opacity', () => {
    expect(() => createShadowPlane(0, 0.4)).toThrow(RangeError);
    expect(() => createShadowPlane(25, 1.2)).toThrow(RangeError);
    expect(() => createShadowPlane(25, Number.NaN)).toThrow(RangeError);
  });
});
