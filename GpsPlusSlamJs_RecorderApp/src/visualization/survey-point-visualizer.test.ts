// @vitest-environment jsdom
/**
 * Why these tests matter: the symbol tells the user where to search and the
 * label for what. A label on the wrong symbol sends them after a stone
 * where a bolt is.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  calcRelativeCoordsInMeters,
  validateLicenseKey,
} from 'gps-plus-slam-app-framework/core';
import { COMMUNITY_LICENSE_KEY } from 'gps-plus-slam-app-framework/licensing';
import {
  SurveyPointVisualizer,
  surveyPointLabel,
} from './survey-point-visualizer';

validateLicenseKey(COMMUNITY_LICENSE_KEY);

const ZERO = { lat: 50, lon: 9 };
const DEG_PER_M = 1 / 111_320;
/** A mark this many meters north of the zero. */
const north = (id: string, meters: number, more = {}) => ({
  id,
  lat: 50 + meters * DEG_PER_M,
  lon: 9,
  markCode: 1000,
  ...more,
});
const AT_ZERO = { x: 0, z: 0 };

let scene: THREE.Scene;
let visualizer: SurveyPointVisualizer;
const label = () => scene.getObjectByName('survey-point-label');

beforeEach(() => {
  scene = new THREE.Scene();
  visualizer = new SurveyPointVisualizer(scene);
});

describe('the symbols', () => {
  // Why: the tip marks the point, at the ground height.
  it('stand at their points on the given height, in magenta', () => {
    const point = north('a', 30);
    visualizer.sync({
      points: [point],
      zero: ZERO,
      groundY: 98.5,
      camera: AT_ZERO,
    });
    const mesh = scene.getObjectByName('survey-point-a') as THREE.Mesh;
    const [x, y, z] = calcRelativeCoordsInMeters(ZERO, point, 98.5, 0);
    expect(mesh.position.toArray()).toEqual([x, y, z]);
    expect(y).toBeCloseTo(98.5, 6);
    expect((mesh.material as THREE.MeshBasicMaterial).color.getHex()).toBe(
      0xff00ff
    );
  });

  // Why: what stays behind would mark nothing.
  it('are all gone after clear, the label included', () => {
    const view = { zero: ZERO, groundY: 0, camera: AT_ZERO };
    visualizer.sync({ points: [north('a', 1)], ...view });
    expect(scene.children).toHaveLength(2);
    visualizer.clear();
    expect(scene.children).toHaveLength(0);
    visualizer.sync({ points: [north('a', 1)], ...view });
    expect(scene.children).toHaveLength(2);
  });
});

describe('the label', () => {
  const sync = (
    points: ReturnType<typeof north>[],
    camera: { x: number; z: number } = AT_ZERO
  ) => visualizer.sync({ points, zero: ZERO, groundY: 0, camera });

  // Why: only the nearest symbol in reach is the one being searched for.
  it('stands above the nearest symbol within 20 m only', () => {
    sync([north('far', 15), north('near', 5)]);
    expect(label()?.position.x).toBeCloseTo(5, 1);
    expect(label()?.position.y).toBeGreaterThan(0.5);
    sync([north('far', 15), north('near', 5)], { x: 14, z: 0 });
    expect(label()?.position.x).toBeCloseTo(15, 0);
    sync([north('far', 21)]);
    expect(label()).toBeUndefined();
    sync([north('far', 19)]);
    expect(label()).toBeDefined();
  });

  // Why: height differs with every phone and slope and says nothing about
  // which mark is meant; east and west count like north and south.
  it('measures seen from above, in both directions', () => {
    sync([north('a', 5)], { x: 5, z: 21 });
    expect(label()).toBeUndefined();
    sync([north('a', 5)], { x: 5, z: 19 });
    expect(label()).toBeDefined();
  });

  // Why: an accuracy the register does not state must not be claimed.
  it('names the kind and the accuracy, or the kind alone', () => {
    expect(
      surveyPointLabel(north('a', 0, { markCode: 1110, accuracyCode: 2100 }))
    ).toBe('Boundary stone, surveyed to 3 cm');
    expect(surveyPointLabel(north('a', 0))).toBe('Boundary mark');
    expect(surveyPointLabel(north('a', 0, { accuracyCode: 9998 }))).toBe(
      'Boundary mark'
    );
  });
});
