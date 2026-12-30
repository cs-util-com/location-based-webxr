/**
 * Why these tests matter: a ray beside the crosshair measures another spot
 * than the one the person aims at, and nothing in the numbers shows it. The
 * camera of three.js is the independent answer.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { webxrToNUE, type Vector3 } from 'gps-plus-slam-app-framework/core';
import { centreRay, screenPlacer, sightOf } from './sight';

/** A phone held at an angle, with the middle of its lens off the middle. */
function camera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(1, 1.6, 2);
  cam.rotation.set(-0.4, 0.7, 0.2, 'YXZ');
  cam.updateMatrixWorld();
  cam.projectionMatrix.makePerspective(-0.04, 0.06, 0.1, -0.07, 0.1, 100);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  return cam;
}
const sight = (cam: THREE.PerspectiveCamera) =>
  sightOf({
    transform: { matrix: cam.matrixWorld.elements },
    projectionMatrix: cam.projectionMatrix.elements,
  });

describe('sight', () => {
  it('gives the ray through the middle of the screen', () => {
    const cam = camera();
    const { origin, direction } = centreRay(sight(cam));
    const seen = new THREE.Vector3(0, 0, 0.5).unproject(cam);
    const wanted = seen.sub(cam.position).normalize();
    expect(origin).toEqual([1, 1.6, 2]);
    direction.forEach((v, i) => expect(v).toBeCloseTo(wanted.getComponent(i)));
    const axis = cam.getWorldDirection(new THREE.Vector3());
    expect(axis.angleTo(wanted)).toBeGreaterThan(0.05);
  });

  // Why: what the crosshair is on, and what a tap means, both rest on this.
  it('finds a place on the screen, and none behind the camera', () => {
    const cam = camera();
    const toScreen = screenPlacer(sight(cam), { width: 400, height: 800 });
    const ahead = new THREE.Vector3(0.1, 0.2, -3).applyMatrix4(cam.matrixWorld);
    const wanted = ahead.clone().project(cam);
    const at = toScreen(webxrToNUE(ahead.toArray()))!;
    expect(at.x).toBeCloseTo(((wanted.x + 1) / 2) * 400, 3);
    expect(at.y).toBeCloseTo(((1 - wanted.y) / 2) * 800, 3);
    const behind = new THREE.Vector3(0, 0, 1).applyMatrix4(cam.matrixWorld);
    expect(toScreen(webxrToNUE(behind.toArray() as Vector3))).toBeNull();
  });
});
