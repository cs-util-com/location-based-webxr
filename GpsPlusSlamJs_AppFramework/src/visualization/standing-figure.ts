/**
 * A flat picture of a person or animal that stands in the scene: it turns
 * about its body axis towards the viewer, shows its back from behind, swaps
 * poses, leans, fades, and can cast the shadow the sun would give it.
 *
 * @see standing-figure.ts.md
 */

import * as THREE from 'three';

import type { Vec3 } from './sun-shadow-rig.js';

/** One picture of the figure. The textures stay the caller's. */
export interface FigurePose {
  /** The upright picture, transparent around the figure. */
  readonly front: THREE.Texture;
  /** The same cut-out seen from behind; absent: nothing is drawn there. */
  readonly back?: THREE.Texture;
  /** Shares of the picture, (0, 0) = bottom left; absent: its four corners. */
  readonly outline?: readonly (readonly [number, number])[];
}

export interface StandingFigureOptions {
  /** At least one, all with the same proportions. */
  readonly poses: readonly FigurePose[];
  /** Height of the whole picture, its empty rim included. */
  readonly heightM: number;
  /** Where the feet are, in shares of the picture (default bottom centre). */
  readonly foot?: { readonly x: number; readonly y: number };
  /** Pixels less opaque than this are not drawn (default 0.3). */
  readonly alphaTest?: number;
  /** Speed of the turn per second; absent: turns at once. */
  readonly turnRate?: number;
  readonly roundShadow?: {
    readonly widthM: number;
    readonly depthM: number;
    /** Share of the figure's opacity (default 1). */
    readonly opacity?: number;
  };
  /** Whether a second, unseen picture casts towards `sun` (default false). */
  readonly castsShadow?: boolean;
}

/** One frame. Places and directions are in the axes of `object`'s parent. */
export interface FigureFrame {
  readonly viewer: Vec3;
  /** Direction to the sun; needed only with `castsShadow`. */
  readonly sun?: Vec3;
  /** Time since the last frame (s); absent: no easing in this frame. */
  readonly dtS?: number;
  /** Moves the figure; the round shadow follows x and z only. */
  readonly offset?: Vec3;
  /** Tilt of the body axis: its direction times its angle (rad). */
  readonly lean?: { readonly x: number; readonly z: number };
  /** Sway in the picture's own plane (rad). */
  readonly roll?: number;
  readonly stretch?: { readonly x: number; readonly y: number };
  /** 0 turns about the feet, 1 lies on its outline. */
  readonly rest?: number;
}

export interface StandingFigure {
  /** May be moved; to turn or scale the figure's world, use its parent. */
  readonly object: THREE.Group;
  readonly front: THREE.Mesh;
  readonly back: THREE.Mesh | null;
  /** Where the front looks on the ground plane (rad about up, 0 = +z). */
  readonly yaw: number;
  /** Highest point above the feet (m), for a label. */
  readonly topM: number;
  /**
   * Grows when the cast shadow has to be drawn anew; 0 without a caster, else
   * no two figures share a number. A change of the parent does not count.
   */
  readonly casterVersion: number;
  update(frame: FigureFrame): void;
  /** @throws RangeError for an index outside the list. */
  setPose(index: number, mirrored?: boolean): void;
  /** The round shadow fades like the figure unless `shadow` is given. */
  setOpacity(figure: number, shadow?: number): void;
  dispose(): void;
}

type FigureMesh = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

const SHADOW_HEIGHT_M = 0.015;
const CASTER_ALPHA_TEST = 0.5;
/** Pictures exported at two sizes differ by a rounded pixel. */
const PROPORTION_TOLERANCE = 0.01;
/** Nearer to its axis than this a viewer gives no direction (m). */
const ON_AXIS_M = 1e-6;
/** A lift closer than this to the one that fits the turn is found (m). */
const LIFT_TOLERANCE_M = 1e-5;
const CORNERS = [0, 1].flatMap((x) => [0, 1].map((y) => [x, y] as const));

const UP = new THREE.Vector3(0, 1, 0);
const TOWARDS_VIEWER = new THREE.Vector3(0, 0, 1);

const finiteOr = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isFinite(value) ? value : fallback;

const opacityOf = (value: number): number =>
  Math.min(1, Math.max(0, finiteOr(value, 1)));

function assertPositive(name: string, value: number): void {
  if (!(Number.isFinite(value) && value > 0)) {
    throw new RangeError(`${name} must be finite and positive, got ${value}`);
  }
}

function assertShare(name: string, value: number): void {
  if (!(value >= 0 && value <= 1)) {
    throw new RangeError(`${name} must be in [0, 1], got ${value}`);
  }
}

/** Width over height of a texture's image. */
function proportionsOf(name: string, texture: THREE.Texture): number {
  const image = texture.image as { width?: number; height?: number } | null;
  const ratio = (image?.width ?? 0) / (image?.height ?? 0);
  if (!(Number.isFinite(ratio) && ratio > 0)) {
    throw new RangeError(`${name} needs a loaded image with a size`);
  }
  return ratio;
}

/** Checks every option; returns the proportions the pictures share. */
function assertOptions(o: StandingFigureOptions): number {
  const first = o.poses[0];
  if (!first) throw new RangeError('poses needs at least one pose');
  const ratio = proportionsOf('poses[0].front', first.front);
  o.poses.forEach((pose, i) => {
    for (const side of ['front', 'back'] as const) {
      const texture = pose[side];
      if (!texture) continue;
      const own = proportionsOf(`poses[${i}].${side}`, texture);
      if (Math.abs(own / ratio - 1) > PROPORTION_TOLERANCE) {
        throw new RangeError(
          `poses[${i}].${side} has other proportions than poses[0].front`
        );
      }
    }
    if (pose.outline?.length === 0) {
      throw new RangeError(`poses[${i}].outline needs at least one point`);
    }
    pose.outline
      ?.flat()
      .forEach((share) => assertShare(`poses[${i}].outline`, share));
  });
  assertPositive('heightM', o.heightM);
  if (o.turnRate !== undefined) assertPositive('turnRate', o.turnRate);
  if (o.roundShadow) {
    assertPositive('roundShadow.widthM', o.roundShadow.widthM);
    assertPositive('roundShadow.depthM', o.roundShadow.depthM);
    assertShare('roundShadow.opacity', o.roundShadow.opacity ?? 1);
  }
  assertShare('foot.x', o.foot?.x ?? 0);
  assertShare('foot.y', o.foot?.y ?? 0);
  assertShare('alphaTest', o.alphaTest ?? 0);
  return ratio;
}

/** The last version given out, over all figures. */
let lastCasterVersion = 0;

let blob: THREE.DataTexture | null = null;

/** The soft dark spot all round shadows share; made once, never disposed. */
function blobTexture(): THREE.DataTexture {
  if (blob) return blob;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / (size / 2) - 1;
    const y = (Math.floor(i / size) + 0.5) / (size / 2) - 1;
    // Full up to 1/16 of the radius, then straight down to 0 at the rim.
    const fall = (Math.hypot(x, y) - 1 / 16) / (15 / 16);
    const alpha = 0.42 * (1 - Math.min(1, Math.max(0, fall)));
    data.set([20, 20, 24, Math.round(alpha * 255)], i * 4);
  }
  blob = new THREE.DataTexture(data, size, size);
  blob.colorSpace = THREE.SRGBColorSpace;
  blob.magFilter = THREE.LinearFilter;
  blob.minFilter = THREE.LinearMipmapLinearFilter;
  blob.generateMipmaps = true;
  blob.needsUpdate = true;
  return blob;
}

/** @throws RangeError naming the option that is out of range. */
export function createStandingFigure(
  options: StandingFigureOptions
): StandingFigure {
  const ratio = assertOptions(options);
  const { poses, heightM, turnRate, roundShadow } = options;
  const widthM = heightM * ratio;
  const foot = options.foot ?? { x: 0.5, y: 0 };
  const cut = options.alphaTest ?? 0.3;

  const object = new THREE.Group();
  object.name = 'standing-figure';
  /** Carries the two sides; its origin is the feet. */
  const stand = new THREE.Group();
  object.add(stand);

  const geometry = new THREE.PlaneGeometry(widthM, heightM);
  geometry.translate((0.5 - foot.x) * widthM, (0.5 - foot.y) * heightM, 0);

  const add = (
    parent: THREE.Group,
    name: string,
    shape: THREE.PlaneGeometry,
    look: THREE.MeshBasicMaterialParameters
  ): FigureMesh => {
    const mesh = new THREE.Mesh(shape, new THREE.MeshBasicMaterial(look));
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };
  const addSide = (name: string, map: THREE.Texture, side: THREE.Side) =>
    add(stand, name, geometry, { map, side, transparent: true });

  const front = addSide('figure-front', poses[0]!.front, THREE.FrontSide);
  const anyBack = poses.find((pose) => pose.back)?.back;
  const back = anyBack ? addSide('figure-back', anyBack, THREE.BackSide) : null;
  const shadow = roundShadow
    ? add(
        object,
        'figure-shadow',
        new THREE.PlaneGeometry(roundShadow.widthM, roundShadow.depthM),
        { map: blobTexture(), transparent: true, depthWrite: false }
      )
    : null;
  shadow?.rotateX(-Math.PI / 2);
  const caster = options.castsShadow
    ? add(object, 'figure-caster', geometry, {
        map: poses[0]!.front,
        colorWrite: false,
        depthWrite: false,
        alphaTest: CASTER_ALPHA_TEST,
        // Three draws a one-sided plane into the map from behind only, and
        // the sun looks at the front of this one.
        side: THREE.DoubleSide,
      })
    : null;
  if (caster) {
    caster.castShadow = true;
    caster.raycast = () => undefined; // a tap never means what nobody sees
  }

  let pose = poses[0]!;
  let mirror = 1;
  let figureOpacity = 1;
  let shadowOpacity = 1;
  const offset = new THREE.Vector3();
  const tilt = new THREE.Quaternion();
  let roll = 0;
  let stretchX = 1;
  let stretchY = 1;
  let rest = 0;
  /** Turns about the body axis; null until a viewer (the sun) was beside it. */
  let turn: number | null = null;
  let sunTurn: number | null = null;
  let sunUp = false;
  let topM = 0;
  let casterVersion = 0;
  let casterState = '';
  let disposed = false;
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();

  /** The turn about the axis that faces `direction`, or null along the axis. */
  const turnTo = (direction: THREE.Vector3): number | null => {
    const d = direction.applyQuaternion(q.copy(tilt).invert());
    const beside = Math.hypot(d.x, d.z);
    return Number.isFinite(beside) && beside > ON_AXIS_M
      ? Math.atan2(d.x, d.z)
      : null;
  };

  /** Puts one holder in the posture; returns its highest point over the feet. */
  const place = (holder: THREE.Object3D, about: number): number => {
    holder.quaternion
      .copy(tilt)
      .multiply(q.setFromAxisAngle(UP, about))
      .multiply(q.setFromAxisAngle(TOWARDS_VIEWER, roll));
    holder.scale.set(mirror * stretchX, stretchY, 1);
    let low = Infinity;
    let high = -Infinity;
    for (const [x, y] of pose.outline ?? CORNERS) {
      v.set((x - foot.x) * widthM, (y - foot.y) * heightM, 0);
      const { y: up } = v
        .multiply(holder.scale)
        .applyQuaternion(holder.quaternion);
      low = Math.min(low, up);
      high = Math.max(high, up);
    }
    holder.position.copy(offset);
    holder.position.y -= rest * low;
    return high - rest * low;
  };

  const placeCaster = (): void => {
    if (!caster) return;
    caster.visible = sunUp && figureOpacity > 0;
    place(caster, sunTurn ?? 0);
    const { position, quaternion, scale } = caster;
    const state = caster.visible
      ? [poses.indexOf(pose), ...object.position, ...position].join() +
        [...quaternion, ...scale].join()
      : '';
    if (state !== casterState) casterVersion = ++lastCasterVersion;
    casterState = state;
  };

  const placeAll = (): void => {
    topM = place(stand, turn ?? 0);
    shadow?.position.set(offset.x, SHADOW_HEIGHT_M, offset.z);
    placeCaster();
  };

  const fade = (mesh: FigureMesh | null, opacity: number, alphaTest = 0) => {
    if (!mesh) return;
    mesh.material.opacity = opacity;
    mesh.material.alphaTest = alphaTest * opacity;
    mesh.visible = opacity > 0;
  };

  const showFade = (): void => {
    fade(front, figureOpacity, cut);
    fade(back, figureOpacity, cut);
    if (back && !pose.back) back.visible = false;
    fade(shadow, shadowOpacity * (roundShadow?.opacity ?? 1));
  };

  const show = (mesh: FigureMesh | null, map: THREE.Texture | undefined) => {
    if (!mesh || !map || mesh.material.map === map) return;
    mesh.material.map = map;
    mesh.material.needsUpdate = true;
  };

  const setPosture = (frame: FigureFrame): void => {
    const [x = 0, y = 0, z = 0] = frame.offset ?? [];
    offset.set(finiteOr(x, 0), finiteOr(y, 0), finiteOr(z, 0));
    const leanX = finiteOr(frame.lean?.x, 0);
    const leanZ = finiteOr(frame.lean?.z, 0);
    v.set(leanZ, 0, -leanX).normalize();
    tilt.setFromAxisAngle(v, Math.hypot(leanX, leanZ));
    roll = finiteOr(frame.roll, 0);
    stretchX = finiteOr(frame.stretch?.x, 1);
    stretchY = finiteOr(frame.stretch?.y, 1);
    rest = finiteOr(frame.rest, 0);
  };

  /** The turn about the axis that faces a viewer, with the feet at `origin`. */
  const turnFrom = (viewer: FigureFrame['viewer'], origin: THREE.Vector3) =>
    turnTo(
      v
        .set(...viewer)
        .sub(object.position)
        .sub(origin)
    );

  /**
   * The turn that faces the viewer from where the figure then rests. Turning a
   * leaning figure changes its lowest point and so its lift. The stretched
   * diagonal bounds that lift, even with roll and an off-centre foot.
   */
  const turnAtRest = (
    viewer: FigureFrame['viewer'],
    first: number
  ): number | null => {
    const limit = rest * Math.hypot(widthM * stretchX, heightM * stretchY);
    let target: number | null = first;
    let y = offset.y;
    let lower = y - limit;
    let upper = y + limit;
    for (let i = 0; i < 24 && target !== null; i++) {
      place(stand, target);
      const next = stand.position.y;
      if (Math.abs(next - y) < LIFT_TOLERANCE_M) break;
      if (next > y) lower = y;
      else upper = y;
      // Try four direct lifts. Near the axis they can oscillate or
      // converge slowly, so halve the remaining interval instead.
      y = i < 4 && next > lower && next < upper ? next : (lower + upper) / 2;
      stand.position.y = y;
      target = turnFrom(viewer, stand.position);
    }
    return target;
  };

  const turnToViewer = (frame: FigureFrame): void => {
    let target = turnFrom(frame.viewer, offset);
    const leans = tilt.x !== 0 || tilt.z !== 0;
    if (target !== null && rest > 0 && leans) {
      target = turnAtRest(frame.viewer, target);
    }
    if (target === null) return;
    if (turn === null || !turnRate || frame.dtS === undefined) {
      turn = target;
    } else {
      const off = target - turn;
      const step =
        1 - Math.exp(-Math.max(0, finiteOr(frame.dtS, 0)) * turnRate);
      turn += Math.atan2(Math.sin(off), Math.cos(off)) * step;
    }
  };

  showFade();
  placeAll();

  return {
    object,
    front,
    back,
    get yaw() {
      const about = turn ?? 0;
      v.set(Math.sin(about), 0, Math.cos(about)).applyQuaternion(tilt);
      // Lying flat it looks straight up or down: the turn alone is left.
      return Math.hypot(v.x, v.z) > ON_AXIS_M ? Math.atan2(v.x, v.z) : about;
    },
    get topM() {
      return topM;
    },
    get casterVersion() {
      return casterVersion;
    },
    update(frame) {
      if (disposed) return;
      setPosture(frame);
      turnToViewer(frame);
      sunUp =
        frame.sun !== undefined &&
        frame.sun.every(Number.isFinite) &&
        frame.sun[1] > 0;
      if (sunUp) sunTurn = turnTo(v.set(...frame.sun!)) ?? sunTurn;
      placeAll();
    },
    setPose(index, mirrored = false) {
      const next = poses[index];
      if (!next) {
        throw new RangeError(`no pose ${index}, there are ${poses.length}`);
      }
      pose = next;
      mirror = mirrored ? -1 : 1;
      show(front, pose.front);
      show(back, pose.back);
      show(caster, pose.front);
      showFade();
      placeAll();
    },
    setOpacity(figure, shadowShare = figure) {
      figureOpacity = opacityOf(figure);
      shadowOpacity = opacityOf(shadowShare);
      showFade();
      placeCaster();
    },
    dispose() {
      disposed = true;
      for (const mesh of [front, back, shadow, caster]) {
        mesh?.geometry.dispose();
        mesh?.material.dispose();
      }
    },
  };
}
