/**
 * Property tests for the standing figure's turn and for how it rests on the
 * ground.
 *
 * Why this file matters: the turn mixes a tilted axis, a sway, a mirrored
 * scale and a lift. Each looks right from the one side it was tried from; the
 * claims below hold from every side.
 */
import fc from 'fast-check';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createStandingFigure } from './standing-figure.js';

const picture = (): THREE.Texture =>
  new THREE.Texture({ width: 100, height: 200 } as unknown as HTMLImageElement);

const num = (min: number, max: number) => fc.double({ min, max, noNaN: true });

const vec = (span: number) =>
  fc.tuple(num(-span, span), num(-span, span), num(-span, span));

const leanArb = fc.record({ x: num(-1.5, 1.5), z: num(-1.5, 1.5) });

const share = num(0, 1);

/** The world place of a point of the picture, given in shares of it. */
function placeOf(mesh: THREE.Mesh, u: number, v: number): THREE.Vector3 {
  mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox!;
  mesh.updateWorldMatrix(true, false);
  return new THREE.Vector3(
    min.x + u * (max.x - min.x),
    min.y + v * (max.y - min.y),
    0
  ).applyMatrix4(mesh.matrixWorld);
}

// Geometry is stored in single precision, so a place is right to about 1e-7.

describe('the turn, from any side', () => {
  // Why this test matters: a flat picture is right only when no other turn
  // about its axis would show it better, and it may not slide while turning.
  it('looks as far as it can towards the viewer, and keeps its foot in place', () => {
    fc.assert(
      fc.property(
        vec(20),
        vec(5),
        vec(5),
        leanArb,
        num(-1, 1),
        share,
        share,
        fc.boolean(),
        (viewer, at, offset, lean, roll, x, y, mirrored) => {
          const figure = createStandingFigure({
            poses: [{ front: picture() }],
            heightM: 1.8,
            foot: { x, y },
          });
          figure.setPose(0, mirrored);
          figure.object.position.set(...at);
          const feet = new THREE.Vector3(...at).add(
            new THREE.Vector3(...offset)
          );
          const angle = Math.hypot(lean.x, lean.z);
          const axis = new THREE.Vector3(0, 1, 0);
          if (angle > 0) {
            axis.set(
              (Math.sin(angle) * lean.x) / angle,
              Math.cos(angle),
              (Math.sin(angle) * lean.z) / angle
            );
          }
          const beside = new THREE.Vector3(...viewer)
            .sub(feet)
            .projectOnPlane(axis);
          fc.pre(beside.length() > 1e-3);

          figure.update({ viewer, offset, lean, roll });

          expect(placeOf(figure.front, x, y).distanceTo(feet)).toBeLessThan(
            1e-6
          );
          const normal = new THREE.Vector3(0, 0, 1).transformDirection(
            figure.front.matrixWorld
          );
          expect(normal.dot(beside.normalize())).toBeCloseTo(1, 9);
        }
      )
    );
  });

  // Why this test matters: an app sets other things by this angle (a stage, a
  // label), so it has to be the plain heading of the viewer.
  it('reports the heading of the viewer while upright', () => {
    fc.assert(
      fc.property(num(-50, 50), num(-50, 50), num(-50, 50), (x, y, z) => {
        fc.pre(Math.hypot(x, z) > 1e-3);
        const figure = createStandingFigure({
          poses: [{ front: picture() }],
          heightM: 1.8,
        });
        figure.update({ viewer: [x, y, z] });
        const off = figure.yaw - Math.atan2(x, z);
        expect(Math.cos(off)).toBeCloseTo(1, 12);
        expect(Math.sin(off)).toBeCloseTo(0, 12);
      })
    );
  });
});

describe('the rest on the outline', () => {
  // Why this test matters: a figure that tips over must come to lie on the
  // ground, neither in it nor above it, and its shadow must touch it there.
  it('puts the lowest point of the outline on the ground, for the picture and for what casts', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(share, share), { minLength: 1, maxLength: 8 }),
        vec(20),
        fc.tuple(num(-1, 1), num(0.05, 1), num(-1, 1)),
        leanArb,
        num(-3, 3),
        fc.boolean(),
        (outline, viewer, sun, lean, roll, mirrored) => {
          const figure = createStandingFigure({
            poses: [{ front: picture(), outline }],
            heightM: 1.8,
            foot: { x: 0.4, y: 0.05 },
            castsShadow: true,
          });
          figure.setPose(0, mirrored);
          figure.update({
            viewer,
            sun,
            lean,
            roll,
            stretch: { x: 1.2, y: 0.9 },
            rest: 1,
          });
          const casters: THREE.Mesh[] = [];
          figure.object.traverse((o) => {
            if (o.castShadow) casters.push(o as THREE.Mesh);
          });
          expect(casters).toHaveLength(1);
          for (const mesh of [figure.front, ...casters]) {
            const heights = outline.map(([u, v]) => placeOf(mesh, u, v).y);
            expect(Math.min(...heights)).toBeCloseTo(0, 6);
          }
        }
      )
    );
  });
});
