/**
 * Tests for the standing figure.
 *
 * Why this file matters: two kinds of app draw people as flat pictures that
 * stand in the scene. Both share their textures between figures and show
 * them over a camera image, where a figure that shows its edge, floats, or
 * breaks another figure's picture is seen at once.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { createStandingFigure } from './standing-figure.js';
import type { FigureFrame, StandingFigureOptions } from './standing-figure.js';

const picture = (width = 100, height = 200): THREE.Texture =>
  new THREE.Texture({ width, height } as unknown as HTMLImageElement);

const figureOf = (over: Partial<StandingFigureOptions> = {}) =>
  createStandingFigure({ poses: [{ front: picture() }], heightM: 2, ...over });

const materialOf = (mesh: THREE.Mesh): THREE.MeshBasicMaterial =>
  mesh.material as THREE.MeshBasicMaterial;

const meshesOf = (object: THREE.Object3D): THREE.Mesh[] => {
  const meshes: THREE.Mesh[] = [];
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o as THREE.Mesh);
  });
  return meshes;
};

const casterOf = (object: THREE.Object3D): THREE.Mesh =>
  meshesOf(object).find((m) => m.castShadow)!;

const shadowOf = (object: THREE.Object3D): THREE.Mesh =>
  object.getObjectByName('figure-shadow') as THREE.Mesh;

const NORTH_EAST: FigureFrame = { viewer: [3, 1, 4] };

describe('the turn', () => {
  // Why this test matters: straight above a figure, or with a lost camera
  // pose, there is no direction to turn to; a jump to 0 would be seen.
  it('keeps its direction for a viewer on the axis and for one that is no place', () => {
    const figure = figureOf();
    figure.update(NORTH_EAST);
    const before = figure.yaw;
    expect(before).toBeCloseTo(Math.atan2(3, 4), 12);
    figure.update({ viewer: [0, 5, 0] });
    figure.update({ viewer: [Number.NaN, 1, 2] });
    figure.update({ viewer: [1, 1, Number.POSITIVE_INFINITY] });
    expect(figure.yaw).toBe(before);
  });

  // A bad clock sample must not snap an eased turn to the new heading.
  it('keeps its yaw for an infinite time step', () => {
    const figure = figureOf({ turnRate: 4 });
    figure.update(NORTH_EAST);
    const before = figure.yaw;
    figure.update({ viewer: [5, 1, 0], dtS: Infinity });
    expect(figure.yaw).toBe(before);
  });

  // Near the leaned axis the lift can move the viewer across the front plane.
  it('faces the viewer from the lifted feet even near the leaned axis', () => {
    const figure = figureOf();
    const viewer = [0, 1.6, 2] as const;
    for (const [angle, degrees, rest] of [
      [0.92, 1, 1],
      [0.92, 1, 0.5],
      [1.01, 2, 1],
    ]) {
      const bearing = (degrees * Math.PI) / 180;
      const lean = {
        x: angle * Math.sin(bearing),
        z: angle * Math.cos(bearing),
      };
      figure.update({ viewer, lean, rest });
      const feet = figure.front.getWorldPosition(new THREE.Vector3());
      const normal = figure.front.getWorldDirection(new THREE.Vector3());
      const axis = new THREE.Vector3(0, 1, 0).transformDirection(
        figure.front.matrixWorld
      );
      const best = new THREE.Vector3(...viewer).sub(feet).projectOnPlane(axis);
      expect(normal.angleTo(best)).toBeLessThan(0.001);
    }
  });

  // Why this test matters: the speed of a turn must not depend on the frame
  // rate of the phone.
  it('ends two half steps where one whole step ends', () => {
    const whole = figureOf({ turnRate: 4 });
    const halves = figureOf({ turnRate: 4 });
    for (const f of [whole, halves]) f.update({ viewer: [0, 1, 5], dtS: 0.1 });
    expect(whole.yaw).toBe(0); // the first update turns at once
    whole.update({ viewer: [5, 1, 0], dtS: 0.1 });
    halves.update({ viewer: [5, 1, 0], dtS: 0.05 });
    halves.update({ viewer: [5, 1, 0], dtS: 0.05 });
    expect(whole.yaw).toBeCloseTo((Math.PI / 2) * (1 - Math.exp(-0.4)), 12);
    expect(halves.yaw).toBeCloseTo(whole.yaw, 12);
  });

  // Why this test matters: a label or a companion lines up with `yaw`; for a
  // leaning figure the turn about its tilted axis is another angle.
  it('reports where the front of a leaning figure looks', () => {
    const figure = figureOf();
    figure.update({ ...NORTH_EAST, lean: { x: 0.6, z: 0 } });
    figure.object.updateMatrixWorld(true);
    const looks = new THREE.Vector3(0, 0, 1).transformDirection(
      figure.front.matrixWorld
    );
    expect(figure.yaw).toBeCloseTo(Math.atan2(looks.x, looks.z), 12);
  });

  // Why this test matters: an eased turn over the back must take the short
  // way round, and a frame without a step must land at once (a figure that
  // has just been placed).
  it('turns the short way round, and at once in a frame without a time step', () => {
    const figure = figureOf({ turnRate: 4 });
    figure.update({ viewer: [0.5, 1, -5] });
    figure.update({ viewer: [-0.5, 1, -5], dtS: 0.1 });
    expect(Math.cos(figure.yaw)).toBeLessThan(-0.99);
    figure.update({ viewer: [5, 1, 0] });
    expect(figure.yaw).toBeCloseTo(Math.PI / 2, 12);
    figure.update({ viewer: [0, 1, 5], dtS: Number.NaN });
    expect(figure.yaw).toBeCloseTo(Math.PI / 2, 12);
  });

  // Why this test matters: the app moves the figure by its group, and gives
  // the viewer in the same coordinates.
  it('looks from where its group and its offset put it', () => {
    const figure = figureOf();
    figure.object.position.set(10, 0, 10);
    figure.update({ viewer: [13, 1, 10], offset: [0, 0, 3] });
    expect(figure.yaw).toBeCloseTo(Math.atan2(3, -3), 12);
  });
});

describe('the pictures', () => {
  // Why this test matters: many figures are drawn from one loaded picture; one
  // that goes must not take the picture of the others along.
  it('shares a texture between figures and never changes or disposes it', () => {
    const front = picture();
    const back = picture();
    const disposed = vi.fn();
    front.addEventListener('dispose', disposed);
    back.addEventListener('dispose', disposed);
    const a = figureOf({ poses: [{ front, back }] });
    const b = figureOf({ poses: [{ front, back }] });
    a.setPose(0, true);
    a.update(NORTH_EAST);
    a.dispose();
    expect(disposed).not.toHaveBeenCalled();
    for (const texture of [front, back]) {
      expect(texture.repeat.toArray()).toEqual([1, 1]);
      expect(texture.offset.toArray()).toEqual([0, 0]);
    }
    expect(materialOf(b.front).map).toBe(front);
    expect(materialOf(b.back!).map).toBe(back);
  });

  // Why this test matters: front and back are one cut-out; if the back were
  // turned or mirrored by itself, the outline would jump when he is passed.
  it.each([false, true])(
    'shows the same column at a place from the front and from behind (mirrored: %s)',
    (mirrored) => {
      const figure = figureOf({
        poses: [{ front: picture(), back: picture() }],
      });
      figure.setPose(0, mirrored);
      figure.update({ viewer: [0, 1, 5] });
      figure.object.updateMatrixWorld(true);
      const hit = (z: number) => {
        const hits = new THREE.Raycaster(
          new THREE.Vector3(0.2, 1, z),
          new THREE.Vector3(0, 0, -Math.sign(z))
        ).intersectObject(figure.object);
        expect(hits).toHaveLength(1);
        return hits[0]!;
      };
      const front = hit(5);
      const back = hit(-5);
      expect(front.object).toBe(figure.front);
      expect(back.object).toBe(figure.back);
      expect(front.uv!.x).toBeCloseTo(mirrored ? 0.3 : 0.7, 9);
      expect(back.uv!.x).toBeCloseTo(front.uv!.x, 9);
    }
  );

  // Why this test matters: a pose without a back must not show the back of
  // the pose before it.
  it('swaps front and back with the pose, and draws nothing behind a pose without a back', () => {
    const poses = [
      { front: picture(), back: picture() },
      { front: picture(50, 100) },
    ];
    const figure = figureOf({ poses });
    figure.setPose(1);
    expect(materialOf(figure.front).map).toBe(poses[1]!.front);
    expect(figure.back!.visible).toBe(false);
    figure.setPose(0);
    expect(materialOf(figure.back!).map).toBe(poses[0]!.back);
    expect(figure.back!.visible).toBe(true);
    expect(figureOf().back).toBeNull();
  });

  // Why this test matters: with a fixed cut a fading figure loses its soft
  // edge first and then vanishes at once.
  it('scales the cut with the opacity, and hides at 0', () => {
    const figure = figureOf({
      alphaTest: 0.5,
      roundShadow: { widthM: 1, depthM: 0.5, opacity: 0.8 },
    });
    figure.setOpacity(0.2);
    expect(materialOf(figure.front).opacity).toBe(0.2);
    expect(materialOf(figure.front).alphaTest).toBeCloseTo(0.1, 12);
    expect(materialOf(shadowOf(figure.object)).opacity).toBeCloseTo(0.16, 12);
    figure.setOpacity(0, 0.5);
    expect(figure.front.visible).toBe(false);
    expect(shadowOf(figure.object).visible).toBe(true);
    expect(materialOf(shadowOf(figure.object)).opacity).toBeCloseTo(0.4, 12);
    figure.setOpacity(Number.NaN);
    expect(figure.front.visible).toBe(true);
    expect(materialOf(figure.front).opacity).toBe(1);
  });
});

describe('the posture', () => {
  // Why this test matters: a label sits on the highest point, which is the
  // figure's own when the picture has an empty rim.
  it('knows its highest point above the feet', () => {
    const foot = { x: 0.5, y: 0.1 };
    expect(figureOf({ foot }).topM).toBeCloseTo(1.8, 12);
    const outline = [
      [0.4, 0.1],
      [0.6, 0.1],
      [0.5, 0.9],
    ] as const;
    const figure = figureOf({ foot, poses: [{ front: picture(), outline }] });
    expect(figure.topM).toBeCloseTo(1.6, 12);
    figure.update({ ...NORTH_EAST, offset: [0, 3, 0] });
    expect(figure.topM).toBeCloseTo(1.6, 12);
    figure.update({ ...NORTH_EAST, stretch: { x: 1, y: 0.5 } });
    expect(figure.topM).toBeCloseTo(0.8, 12);
  });

  // Why this test matters: the round shadow is the contact with the ground; it
  // must stay there while the figure hops.
  it('keeps the round shadow on the ground under the figure', () => {
    const figure = figureOf({ roundShadow: { widthM: 1, depthM: 0.5 } });
    figure.update({ ...NORTH_EAST, offset: [1, 2, 3] });
    expect(shadowOf(figure.object).position.toArray()).toEqual([1, 0.015, 3]);
    const other = figureOf({ roundShadow: { widthM: 2, depthM: 2 } });
    const map = materialOf(shadowOf(figure.object)).map!;
    expect(materialOf(shadowOf(other.object)).map).toBe(map);
    const disposed = vi.fn();
    map.addEventListener('dispose', disposed);
    figure.dispose();
    expect(disposed).not.toHaveBeenCalled();
    const { data } = map.image as { data: Uint8Array };
    const alpha = (x: number, y: number) => data[(y * 64 + x) * 4 + 3];
    expect(alpha(32, 32)).toBe(107);
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(63, 32)).toBeLessThan(4);
    expect([...data.slice(0, 3)]).toEqual([20, 20, 24]);
  });

  // Why this test matters: a frame may carry a lost pose; one bad number in
  // the matrices would hide the figure for good.
  it('takes any per-frame value without throwing or losing its place', () => {
    const figure = figureOf({ castsShadow: true, turnRate: 4 });
    const bad = Number.NaN;
    figure.update({
      viewer: [bad, bad, bad],
      sun: [bad, 1, 0],
      dtS: -1,
      offset: [bad, 0, 1],
      lean: { x: bad, z: 0 },
      roll: bad,
      stretch: { x: bad, y: bad },
      rest: bad,
    });
    figure.object.updateMatrixWorld(true);
    expect(figure.front.matrixWorld.elements.every(Number.isFinite)).toBe(true);
    expect(casterOf(figure.object).visible).toBe(false);
  });

  // Why this test matters: a frame already under way must not bring a figure
  // back that the app has thrown away.
  it('frees its own geometries and materials, and then ignores updates', () => {
    const figure = figureOf({
      castsShadow: true,
      roundShadow: { widthM: 1, depthM: 1 },
      poses: [{ front: picture(), back: picture() }],
    });
    figure.update(NORTH_EAST);
    const disposed = new Set<unknown>();
    const note = (e: { target: unknown }) => disposed.add(e.target);
    for (const mesh of meshesOf(figure.object)) {
      mesh.geometry.addEventListener('dispose', note);
      materialOf(mesh).addEventListener('dispose', note);
    }
    const yaw = figure.yaw;
    figure.dispose();
    // Two geometries (picture and shadow) and four materials.
    expect(disposed.size).toBe(6);
    figure.update({ viewer: [-5, 0, 0] });
    expect(figure.yaw).toBe(yaw);
  });
});

describe('the cast shadow', () => {
  const sun = [1, 1, 0] as const;

  // Why this test matters: a shadow is drawn anew only when the app hears of a
  // change; a viewer who walks round must not cost a map each frame, and a
  // figure that moves must not leave its shadow behind.
  it('grows its version with what the sun sees, not with the viewer', () => {
    const figure = figureOf({
      castsShadow: true,
      poses: [{ front: picture() }, { front: picture() }],
    });
    const frame: FigureFrame = { viewer: [3, 1, 4], sun };
    figure.update(frame);
    let last = figure.casterVersion;
    expect(last).toBeGreaterThan(0);
    figure.update({ ...frame, viewer: [-3, 2, 1] });
    expect(figure.casterVersion).toBe(last);
    const grows = (change: () => void, what: string): void => {
      change();
      expect(figure.casterVersion, what).toBeGreaterThan(last);
      last = figure.casterVersion;
    };
    grows(() => figure.setPose(1), 'pose');
    grows(() => figure.setPose(1, true), 'mirrored');
    grows(() => figure.update({ ...frame, lean: { x: 0.2, z: 0 } }), 'lean');
    grows(() => figure.update({ ...frame, offset: [0, 0, 1] }), 'offset');
    grows(
      () => figure.update({ ...frame, stretch: { x: 1, y: 2 } }),
      'stretch'
    );
    grows(() => figure.update({ ...frame, sun: [0, 1, 1] }), 'sun');
    grows(() => figure.update(frame), 'sun back');
    grows(() => {
      figure.object.position.x = 2;
      figure.update(frame);
    }, 'object moved');
    grows(() => figure.setOpacity(0), 'hidden');
    figure.update({ ...frame, lean: { x: 0.5, z: 0 } });
    expect(figure.casterVersion).toBe(last);
    grows(() => figure.setOpacity(0.5), 'shown');
    grows(() => figure.update({ viewer: [3, 1, 4] }), 'no sun');
  });

  // Why this test matters: an app joins the versions into one key for the shadow
  // map. Were a new figure to start at the number of the one it replaces, the
  // key would stay the same and the old figure's shadow would stay on the ground.
  it('never gives two figures the same version', () => {
    const [first, second] = [1, 2].map(() => {
      const figure = figureOf({ castsShadow: true });
      figure.update({ ...NORTH_EAST, sun });
      return figure.casterVersion;
    });
    expect(second).toBeGreaterThan(first!);
  });

  // Why this test matters: the shadow must have the figure's shape as the sun
  // sees it. A plane seen by the light from its front is culled in three's
  // shadow pass unless both sides are drawn.
  it('turns a second, unseen picture to the sun', () => {
    const figure = figureOf({ castsShadow: true });
    const caster = casterOf(figure.object);
    figure.update({ viewer: [0, 1, 5], sun });
    figure.object.updateMatrixWorld(true);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(
      caster.matrixWorld
    );
    expect(normal.x).toBeCloseTo(1, 12);
    expect(figure.yaw).toBe(0);
    const material = materialOf(caster);
    expect([material.colorWrite, material.depthWrite]).toEqual([false, false]);
    expect(material.alphaTest).toBe(0.5);
    expect(material.side).toBe(THREE.DoubleSide);
    // A tap goes to the picture, not to the thing nobody sees.
    const tap = new THREE.Raycaster(
      new THREE.Vector3(5, 1, 0),
      new THREE.Vector3(-1, 0, 0)
    );
    expect(tap.intersectObject(caster)).toEqual([]);
    for (const down of [[1, 0, 0], [1, -0.1, 0], undefined] as const) {
      figure.update({ viewer: [0, 1, 5], sun: down });
      expect(caster.visible).toBe(false);
    }
  });

  // Why this test matters: an app without a sun shadow must not pay for one.
  it('casts nothing unless asked to', () => {
    const figure = figureOf({ roundShadow: { widthM: 1, depthM: 1 } });
    figure.update({ ...NORTH_EAST, sun });
    expect(meshesOf(figure.object).some((m) => m.castShadow)).toBe(false);
    expect(figure.casterVersion).toBe(0);
  });
});

describe('refusals', () => {
  const ring = { widthM: 1, depthM: 1 };
  const cut = (x: number) => [{ front: picture(), outline: [[x, 0]] as const }];
  // Why this test matters: a wrong option shows as an invisible or distorted
  // figure, far from the place that set it; the error names the option.
  it.each<[string, Partial<StandingFigureOptions>]>([
    ['poses', { poses: [] }],
    ['front', { poses: [{ front: new THREE.Texture() }] }],
    ['back', { poses: [{ front: picture(), back: picture(0, 5) }] }],
    ['proportions', { poses: [{ front: picture() }, { front: picture(200) }] }],
    ['proportions', { poses: [{ front: picture(), back: picture(200) }] }],
    ['outline', { poses: cut(1.5) }],
    ['outline', { poses: [{ front: picture(), outline: [] }] }],
    ['heightM', { heightM: 0 }],
    ['heightM', { heightM: Number.NaN }],
    ['turnRate', { turnRate: -1 }],
    ['turnRate', { turnRate: Number.POSITIVE_INFINITY }],
    ['widthM', { roundShadow: { ...ring, widthM: 0 } }],
    ['depthM', { roundShadow: { ...ring, depthM: Number.NaN } }],
    ['roundShadow.opacity', { roundShadow: { ...ring, opacity: 2 } }],
    ['foot.x', { foot: { x: -0.1, y: 0 } }],
    ['foot.y', { foot: { x: 0.5, y: Number.NaN } }],
    ['alphaTest', { alphaTest: 1.1 }],
  ])('names %s', (name, options) => {
    expect(() => figureOf(options)).toThrow(RangeError);
    expect(() => figureOf(options)).toThrow(name);
  });

  // Why this test matters: a pose that is not there would leave the old one on
  // show without a word.
  it('refuses a pose that is not in the list', () => {
    const figure = figureOf();
    for (const index of [-1, 1, 0.5, Number.NaN]) {
      expect(() => figure.setPose(index)).toThrow(RangeError);
    }
  });
});
