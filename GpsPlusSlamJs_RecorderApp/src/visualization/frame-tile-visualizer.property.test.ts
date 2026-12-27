/**
 * The bound on the tiles' picture memory, for every way a tile can get a
 * picture.
 *
 * Why this test matters: live, a replay from start to end and a jump create
 * and drop tiles in different orders. The bound is one number for all of
 * them, so any mix of the visualizer's calls must keep it, and no picture may
 * stay on the graphics card without a tile that shows it. Add a call here
 * when the visualizer gets another way to create a tile.
 *
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as THREE from 'three';
import type { ArImageCapture } from 'gps-plus-slam-app-framework/core';
import { createCountingRenderer } from '../test-utils/counting-webgl';
import { FrameTileVisualizer } from './frame-tile-visualizer';

const gpus: ReturnType<typeof createCountingRenderer>[] = [];
afterEach(() => {
  for (const gpu of gpus.splice(0)) gpu.renderer.dispose();
});

const picture = (): THREE.Texture => {
  const texture = new THREE.Texture({ width: 8, height: 16 });
  texture.needsUpdate = true;
  return texture;
};

const callArb = fc.record({
  kind: fc.constantFrom('add', 'place', 'loadNext', 'show', 'clear'),
  image: fc.nat(12),
});

describe('FrameTileVisualizer (property)', () => {
  it('never holds more pictures than maxTiles, whatever the order of calls', () => {
    const gpu = createCountingRenderer();
    gpus.push(gpu);
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.array(callArb, { maxLength: 60 }),
        (maxTiles, calls) => {
          const scene = new THREE.Scene();
          const visualizer = new FrameTileVisualizer(scene, { maxTiles });
          const frame = (image: number): ArImageCapture => ({
            imageFile: `f${image}`,
            position: [image % 4, 0, image],
            rotation: [0, 0, 0, 1],
            screenRotation: 0,
          });
          for (const { kind, image } of calls) {
            if (kind === 'add') visualizer.addTile(frame(image), picture());
            if (kind === 'place') visualizer.placeFrame(frame(image));
            if (kind === 'show') visualizer.showTile(`f${image}`, picture());
            if (kind === 'clear') visualizer.clear();
            if (kind === 'loadNext') {
              const next = visualizer.nextToLoad(new Set());
              if (next) visualizer.showTile(next.imageFile, picture());
            }
            gpu.drawAll(scene);
            expect(visualizer.getCount()).toBeLessThanOrEqual(maxTiles);
            expect(gpu.textures()).toBe(visualizer.getCount());
          }
          visualizer.dispose();
          expect(gpu.textures()).toBe(0);
          expect(gpu.geometries()).toBe(0);
        }
      )
    );
  });
});
