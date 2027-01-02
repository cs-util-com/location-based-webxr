// @vitest-environment jsdom
/**
 * Why these tests matter: the marks in the room are how a person checks what
 * was measured. They must stand on their places, say what the numbers say,
 * and leave nothing behind.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { UnknownAction } from '@reduxjs/toolkit';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  areaClosed,
  measurementsReducer,
  rayFired,
  retakeStarted,
} from 'gps-plus-slam-app-framework/state/measurements-slice';
import { selectMeasurementsView } from 'gps-plus-slam-app-framework/state/measurements-view';
import {
  pointActions,
  raysAt,
} from 'gps-plus-slam-app-framework/test-utils/measuring-rays';
import { MeasurementVisualizer } from './measurement-visualizer';

// The words of a label are pixels on a canvas; the stub keeps them readable.
const texts = vi.hoisted(() => new Map<unknown, string>());
const disposed = vi.hoisted(() => [] as string[]);
vi.mock('gps-plus-slam-app-framework/visualization/text-sprite', () => ({
  createTextSprite: ({ text }: { text: string }) => {
    const sprite = new THREE.Sprite();
    texts.set(sprite, text);
    const dispose = () => disposed.push(text);
    return { sprite, setText: () => {}, dispose };
  },
}));

const [A, B, C, D]: Vector3[] = [
  [0, 0, -4],
  [2, 0, -4],
  [2, 0, -6],
  [0, 0, -6],
] as const satisfies Vector3[];
const line = (...marks: Vector3[]) => marks.flatMap((m) => pointActions(m));
const viewAfter = (...actions: UnknownAction[]) =>
  selectMeasurementsView({
    measurements: actions.reduce(
      measurementsReducer,
      measurementsReducer(undefined, { type: 'start' })
    ),
  });

let parent: THREE.Group;
let isAiming: boolean;
let visualizer: MeasurementVisualizer;

beforeEach(() => {
  texts.clear();
  disposed.length = 0;
  parent = new THREE.Group();
  isAiming = false;
  // jsdom has no canvas and would say so at every dot.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  visualizer = new MeasurementVisualizer({ parent, isAiming: () => isAiming });
});
afterEach(() => {
  visualizer.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const things = (): THREE.Object3D[] => parent.children[0]?.children ?? [];
const labels = () =>
  things().filter((t): t is THREE.Sprite => texts.has(t) && t.visible);
const words = () => labels().map((l) => texts.get(l));
const dots = () =>
  things().filter(
    (t): t is THREE.Sprite => t instanceof THREE.Sprite && !texts.has(t)
  );

/** Takes a picture from 4 m in front of the marks, as three.js would. */
function takePicture({ isPresenting = false, deviceRatio = 1 } = {}) {
  const camera = new THREE.PerspectiveCamera(60, 400 / 800, 0.1, 100);
  const [x, y, z] = webxrToNUE([1, 1.5, 0]);
  camera.position.set(x, y, z);
  camera.lookAt(...webxrToNUE([1, 0, -5]));
  parent.updateMatrixWorld(true);
  camera.updateMatrixWorld();
  vi.stubGlobal('innerWidth', 400);
  vi.stubGlobal('innerHeight', 800);
  const size = [400 * deviceRatio, 800 * deviceRatio] as const;
  const renderer = {
    xr: { isPresenting },
    getSize: (v: THREE.Vector2) => v.set(...size),
  };
  const hook = things().find((t) => t.renderOrder < 0) as THREE.Mesh;
  (hook.onBeforeRender as (...args: unknown[]) => void)(renderer, null, camera);
  return camera;
}

describe('MeasurementVisualizer', () => {
  it('puts points on their places and lengths in the middle', () => {
    visualizer.show(viewAfter(...line(A, B)));
    const places = dots().map((d) => d.position.toArray());
    [A, B]
      .map(webxrToNUE)
      .forEach((wanted, i) =>
        wanted.forEach((v, k) => expect(places[i]![k]).toBeCloseTo(v, 6))
      );
    expect(words()).toEqual([expect.stringMatching(/^2\.00 m ± \d cm$/)]);
    const middle = webxrToNUE([1, 0, -4]);
    expect(labels()[0]!.position.x).toBeCloseTo(middle[0], 6);
    expect(labels()[0]!.position.z).toBeCloseTo(middle[2], 6);
  });

  // Why: an area without the name of its size can be read as the other one.
  it('names the size of an area, and gives a crossed one none', () => {
    visualizer.show(viewAfter(...line(A, B, C, D), areaClosed()));
    expect(words()[0]).toBe('Level 4.00 m²');
    visualizer.show(viewAfter(...line(A, C, B, D), areaClosed()));
    expect(words().filter((w) => w!.includes('m²'))).toEqual([]);
  });

  // Why: a length across a move of the tracking must not look like one that
  // can be trusted, and an error of its two points alone would look so.
  it('marks a length that is not certain', () => {
    const later = pointActions(B, { frame: 1 });
    visualizer.show(viewAfter(...line(A), ...later));
    expect(words()).toEqual(['? 2.00 m']);
  });

  it('shows the rays of an open point and the line to it', () => {
    const [r1, r2] = raysAt(B).map((ray) =>
      rayFired({ ray, completesPoint: false })
    );
    visualizer.show(viewAfter(...line(A), r1!));
    expect(dots()).toHaveLength(1);
    visualizer.show(viewAfter(...line(A), r1!, r2!));
    expect(dots()).toHaveLength(2);
    visualizer.show(
      viewAfter(...line(A, B), retakeStarted({ pointId: 'p3' }), r1!)
    );
    expect(dots()).toHaveLength(2);
    expect(words()).toHaveLength(1);
  });

  // Why: seen from the side the labels of short lines lie on each other.
  it('keeps labels apart and clear of the crosshair', () => {
    visualizer.show(viewAfter(...line(A, B, [0, 0, -4.05])));
    takePicture();
    const lift = labels().map((l) => -l.center.y);
    expect(lift[1]! - lift[0]!).toBeCloseTo(1, 9);
    visualizer.show(viewAfter(...line([0, 0, -4.8], [2, 0, -4.8])));
    takePicture();
    expect(labels()[0]!.material.opacity).toBe(1);
    isAiming = true;
    takePicture();
    expect(labels()[0]!.material.opacity).toBeLessThan(1);
  });

  // Why: in an AR session the renderer counts in device pixels, and lines of
  // 4 of those are hairlines on a phone.
  it('keeps the width of a line in pixels of the screen', () => {
    visualizer.show(viewAfter(...line(A, B)));
    const widths = () =>
      things().flatMap((t) => {
        const { material } = t as THREE.Mesh & {
          material: { linewidth?: number; isLineMaterial?: boolean };
        };
        return material.isLineMaterial ? [material.linewidth] : [];
      });
    takePicture();
    expect(widths()).toEqual([7, 4]);
    takePicture({ isPresenting: true, deviceRatio: 3 });
    expect(widths()).toEqual([21, 12]);
  });

  it('keeps the size of points on the screen at any distance', () => {
    visualizer.show(viewAfter(...line(A, C)));
    const camera = takePicture();
    const px = dots().map(
      (d) => (d.scale.y * camera.projectionMatrix.elements[5] * 800) / 2
    );
    expect(px[0]).toBeCloseTo(18, 6);
    expect(px[1]).toBeCloseTo(18, 6);
  });

  // Why: a throw here would keep the whole camera view from being drawn.
  it('never throws into the drawing of the scene', () => {
    visualizer.show(viewAfter(...line(A, B)));
    isAiming = true;
    const broken = new MeasurementVisualizer({
      parent,
      isAiming: () => {
        throw new Error('broken');
      },
    });
    visualizer.dispose();
    broken.show(viewAfter(...line(A, B)));
    expect(() => takePicture()).not.toThrow();
    broken.dispose();
  });

  // Why: a shader that is thrown away and built again at every shot can hold
  // up the picture in the middle of a recording.
  it('keeps its materials from one drawing to the next', () => {
    const materials = () =>
      new Set(
        things().flatMap((t) =>
          t instanceof THREE.Mesh ? [t.material as THREE.Material] : []
        )
      );
    const area = [...line(A, B, C), areaClosed()];
    visualizer.show(viewAfter(...area));
    const before = materials();
    const gone = vi.fn();
    before.forEach((m) => m.addEventListener('dispose', gone));
    visualizer.show(viewAfter(...area));
    expect([...materials()].every((m) => before.has(m))).toBe(true);
    expect(gone).not.toHaveBeenCalled();
    visualizer.dispose();
    expect(gone).toHaveBeenCalledTimes(before.size);
  });

  // Why: it draws again at every shot of a long recording.
  it('keeps labels that did not change and leaves nothing behind', () => {
    visualizer.show(viewAfter(...line(A, B)));
    const [kept] = labels();
    visualizer.show(viewAfter(...line(A, B, C)));
    expect(labels()).toContain(kept);
    expect(disposed).toEqual([]);
    visualizer.show(viewAfter());
    expect(parent.children).toHaveLength(0);
    expect(disposed).toHaveLength(2);
  });
});
