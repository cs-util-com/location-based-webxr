/**
 * Why this file matters: the atmosphere's tables live in render targets
 * that only a draw fills. A caller that compiled the scene ahead (the
 * demo's globe switch, which swaps every draw for a compile while it
 * builds programs) has left them empty, and their users refill them only
 * when told: the WebGL context restore, or the explicit redraw request.
 * A listener that hears one but not the other leaves a black sky.
 */
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import {
  ATMOSPHERE_REDRAW_EVENT,
  redrawAtmosphereTables,
  WebGlAtmosphereDevice,
} from './atmosphere-luts.js';

const device = () => {
  const canvas = new EventTarget();
  const renderer = {
    domElement: canvas,
    extensions: { has: () => true },
  } as unknown as THREE.WebGLRenderer;
  return { canvas, device: new WebGlAtmosphereDevice(renderer) };
};

describe('WebGlAtmosphereDevice.onContextRestored', () => {
  it('calls back on a context restore and on a redraw request', () => {
    const { canvas, device: d } = device();
    let calls = 0;
    d.onContextRestored(() => (calls += 1));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(calls).toBe(1);
    redrawAtmosphereTables(canvas);
    expect(calls).toBe(2);
    canvas.dispatchEvent(new Event(ATMOSPHERE_REDRAW_EVENT));
    expect(calls).toBe(3);
  });

  it('hears neither after the unsubscribe', () => {
    const { canvas, device: d } = device();
    let calls = 0;
    const stop = d.onContextRestored(() => (calls += 1));
    stop();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    redrawAtmosphereTables(canvas);
    expect(calls).toBe(0);
  });
});
