/**
 * Property tests for the subtree visibility predicate.
 *
 * Why these tests matter: the predicate's one promise is "never a false
 * out": if any triangle of a counted renderable is drawn in a view, the
 * anchor is reported in view, so a re-placement can never be seen. The
 * oracle here is independent of the predicate's spheres: it clips every
 * drawn triangle (as three would place it: skinning through
 * `getVertexPosition`, instances through their matrices, sprite quads
 * through the sprite shader's corner formula) against each exact view
 * frustum (margin 0), while the predicate runs at a margin of 0, the
 * recommended 5 deg or any value in [0, 30): a wider view may only add "in"
 * answers, so a side the margin narrows by mistake shows up as a false
 * "out". Scenes mix boxes under sheared hierarchies, sprites
 * (world-scaled and constant-size, any `center`), instanced meshes (with
 * sheared instance matrices),
 * skinned meshes with posed, scaled and morphed bones, merged model roots,
 * hidden and opted-out parts and layers, seen through one user camera or
 * one or two XR sub-cameras with random (also off-axis) projections.
 */

import fc from 'fast-check';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createAnchorBoundsCache,
  createAnchorView,
  ignoreForAnchorVisibility,
  isAnchorInView,
  mergeForAnchorBounds,
  updateAnchorView,
  type AnchorBoundsCache,
  type XrCameraSource,
} from './anchor-visibility';

// ---------------------------------------------------------------------------
// Generators

const num = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true, noDefaultInfinity: true });
const vec3 = (r: number) => fc.tuple(num(-r, r), num(-r, r), num(-r, r));
const euler = vec3(Math.PI);
const scale3 = fc.tuple(num(0.3, 3), num(0.3, 3), num(0.3, 3));
const layer = fc.constantFrom(0, 0, 0, 0, 1, 2);
const visible = fc.constantFrom(true, true, true, true, true, true, false);
const ignored = fc.constantFrom(
  false,
  false,
  false,
  false,
  false,
  false,
  false,
  false,
  false,
  true
);

/** The predicate's margin: none, the recommended one, or any up to 30 deg. */
const marginArb = fc.oneof(
  fc.constant(0),
  fc.constant(5),
  fc.double({ min: 0, max: 30, maxExcluded: true, noNaN: true })
);

const viewArb = fc.record({
  pos: vec3(25),
  rot: euler,
  fovDeg: num(30, 110),
  aspect: num(0.5, 2),
  near: num(0.05, 1),
  far: num(5, 300),
  // Off-axis skew of the side planes, as a fraction of the half-width.
  skew: fc.tuple(num(-0.4, 0.4), num(-0.4, 0.4)),
  layers: fc.constantFrom(1, 0b011, 0b101, 0b111),
});

const common = { visible, ignored, layer, groupVisible: visible };

const partArb = fc.oneof(
  fc.record({
    kind: fc.constant('box' as const),
    size: fc.tuple(num(0.05, 6), num(0.05, 6), num(0.05, 6)),
    offset: vec3(3),
    pos: vec3(30),
    rot: euler,
    scale: scale3,
    groupRot: euler,
    groupScale: scale3,
    // Optional morph targets, raised after the build: several at once and
    // outside [0, 1], relative or absolute.
    morph: fc.option(
      fc.record({
        seed: fc.integer({ min: 1, max: 1e6 }),
        size: num(0, 12),
        influences: fc.tuple(num(-1, 2.5), num(-1, 2.5)),
        relative: fc.boolean(),
      }),
      { nil: null }
    ),
    ...common,
  }),
  fc.record({
    kind: fc.constant('sprite' as const),
    pos: vec3(30),
    scale: fc.tuple(num(0.02, 5), num(0.02, 5)),
    center: fc.tuple(num(0, 1), num(0, 1)),
    rotation: num(-Math.PI, Math.PI),
    attenuation: fc.boolean(),
    groupRot: euler,
    groupScale: scale3,
    ...common,
  }),
  fc.record({
    kind: fc.constant('instanced' as const),
    pos: vec3(20),
    // `shear`: a rotation applied before the scale, which shears the
    // instance matrix (a non-uniform scale between two rotations).
    instances: fc.array(
      fc.record({ pos: vec3(15), rot: euler, scale: scale3, shear: euler }),
      { minLength: 1, maxLength: 4 }
    ),
    moved: fc.array(
      fc.record({ pos: vec3(15), rot: euler, scale: scale3, shear: euler }),
      { minLength: 4, maxLength: 4 }
    ),
    groupRot: euler,
    groupScale: scale3,
    ...common,
  }),
  fc.record({
    kind: fc.constant('skinned' as const),
    pos: vec3(25),
    size: fc.tuple(num(0.2, 3), num(0.5, 6), num(0.2, 3)),
    bones: fc.array(
      fc.record({
        pos: vec3(1.5),
        rot: euler,
        scale: fc.tuple(num(0.4, 3), num(0.4, 3), num(0.4, 3)),
      }),
      {
        minLength: 3,
        maxLength: 3,
      }
    ),
    morph: fc.record({
      seed: fc.integer({ min: 1, max: 1e6 }),
      size: num(0, 2),
      influence: num(0, 1),
    }),
    groupRot: euler,
    groupScale: scale3,
    ...common,
  }),
  fc.record({
    kind: fc.constant('mergeRoot' as const),
    pos: vec3(25),
    rot: euler,
    movedPos: vec3(25),
    boxes: fc.array(
      fc.record({
        size: vec3(2).map((v) => v.map((x) => Math.abs(x) + 0.05)),
        pos: vec3(4),
        rot: euler,
      }),
      {
        minLength: 1,
        maxLength: 4,
      }
    ),
    groupRot: euler,
    groupScale: fc.constant([1, 1, 1] as [number, number, number]),
    ...common,
  })
);

type PartSpec = typeof partArb extends fc.Arbitrary<infer T> ? T : never;

const sceneArb = (maxParts: number) =>
  fc.record({
    worldPos: vec3(1000),
    worldRot: euler,
    parentPos: vec3(40),
    parentRot: euler,
    anchorPos: vec3(20),
    anchorRot: euler,
    originPos: vec3(10),
    originRot: euler,
    xr: fc.constantFrom(0, 1, 2),
    views: fc.array(viewArb, { minLength: 2, maxLength: 2 }),
    parts: fc.array(partArb, { minLength: 1, maxLength: maxParts }),
  });

type SceneSpec = typeof sceneArb extends (n: number) => fc.Arbitrary<infer T>
  ? T
  : never;

// ---------------------------------------------------------------------------
// Scene building

interface BuiltScene {
  scene: THREE.Scene;
  world: THREE.Group;
  anchor: THREE.Group;
  camera: THREE.PerspectiveCamera;
  xr: XrCameraSource | null;
  /** Post-build changes the predicate's cache follows live (bones, morphs, visibility). */
  mutateLive: () => void;
  /** Post-build changes only a fresh traversal sees (moved instances, moved model roots). */
  mutateStructure: () => void;
}

function applyTRS(
  o: THREE.Object3D,
  pos: number[],
  rot: number[],
  scale?: number[]
): void {
  o.position.set(pos[0]!, pos[1]!, pos[2]);
  o.rotation.set(rot[0]!, rot[1]!, rot[2]!);
  if (scale) o.scale.set(scale[0]!, scale[1]!, scale[2]);
}

function projectionFor(v: SceneSpec['views'][number]): THREE.Matrix4 {
  const halfH = v.near * Math.tan(THREE.MathUtils.degToRad(v.fovDeg) / 2);
  const halfW = halfH * v.aspect;
  const dx = v.skew[0] * halfW;
  const dy = v.skew[1] * halfH;
  return new THREE.Matrix4().makePerspective(
    -halfW + dx,
    halfW + dx,
    halfH + dy,
    -halfH + dy,
    v.near,
    v.far
  );
}

/** Deterministic pseudo-random numbers in [-1, 1] for morph deltas. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

function skinnedPart(spec: Extract<PartSpec, { kind: 'skinned' }>): {
  mesh: THREE.SkinnedMesh;
  pose: () => void;
} {
  const [w, h, d] = spec.size;
  const geometry = new THREE.BoxGeometry(w, h, d, 1, 4, 1);
  const position = geometry.getAttribute('position');
  const count = position.count;
  const indices: number[] = [];
  const weights: number[] = [];
  const boneY = [-h / 2, 0, h / 2];
  for (let i = 0; i < count; i += 1) {
    const y = position.getY(i);
    const t = (y + h / 2) / h; // 0..1 along the chain
    const lo = t < 0.5 ? 0 : 1;
    const f = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5;
    indices.push(lo, lo + 1, 0, 0);
    weights.push(1 - f, f, 0, 0);
  }
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(indices, 4)
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(weights, 4)
  );
  const rnd = lcg(spec.morph.seed);
  const deltas = new Float32Array(count * 3).map(() => rnd() * spec.morph.size);
  geometry.morphAttributes.position = [new THREE.BufferAttribute(deltas, 3)];
  geometry.morphTargetsRelative = true;
  const mesh = new THREE.SkinnedMesh(geometry);
  const bones = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()];
  bones[0]!.position.set(0, boneY[0]!, 0);
  bones[1]!.position.set(0, boneY[1]! - boneY[0]!, 0);
  bones[2]!.position.set(0, boneY[2]! - boneY[1]!, 0);
  bones[0]!.add(bones[1]!);
  bones[1]!.add(bones[2]!);
  mesh.add(bones[0]!);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.morphTargetInfluences![0] = 0;
  const pose = () => {
    spec.bones.forEach((b, i) => {
      const bone = bones[i]!;
      bone.position
        .set(0, i === 0 ? boneY[0]! : boneY[i]! - boneY[i - 1]!, 0)
        .add(new THREE.Vector3(...b.pos));
      bone.rotation.set(b.rot[0], b.rot[1], b.rot[2]);
      bone.scale.set(b.scale[0], b.scale[1], b.scale[2]);
    });
    mesh.morphTargetInfluences![0] = spec.morph.influence;
  };
  return { mesh, pose };
}

/** One generated part, with its live and structural mutations registered. */
function buildPart(
  part: PartSpec,
  live: (() => void)[],
  structural: (() => void)[]
): THREE.Object3D {
  let object: THREE.Object3D;
  if (part.kind === 'box') {
    const geometry = new THREE.BoxGeometry(...part.size).translate(
      ...part.offset
    );
    const morph = part.morph;
    if (morph) {
      const position = geometry.getAttribute('position');
      const rnd = lcg(morph.seed);
      geometry.morphAttributes.position = morph.influences.map(() => {
        const values = new Float32Array(position.count * 3).map(
          () => rnd() * morph.size
        );
        if (!morph.relative) {
          for (let i = 0; i < values.length; i += 1) {
            values[i] = values[i]! + (position.array[i] as number);
          }
        }
        return new THREE.BufferAttribute(values, 3);
      });
      geometry.morphTargetsRelative = morph.relative;
    }
    const mesh = new THREE.Mesh(geometry);
    applyTRS(mesh, part.pos, part.rot, part.scale);
    if (morph) {
      live.push(() =>
        morph.influences.forEach((w, i) => {
          mesh.morphTargetInfluences![i] = w;
        })
      );
    }
    object = mesh;
  } else if (part.kind === 'sprite') {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        sizeAttenuation: part.attenuation,
        rotation: part.rotation,
      })
    );
    sprite.position.set(...part.pos);
    sprite.scale.set(part.scale[0], part.scale[1], 1);
    sprite.center.set(part.center[0], part.center[1]);
    object = sprite;
  } else if (part.kind === 'instanced') {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      undefined,
      part.instances.length
    );
    const m = new THREE.Matrix4();
    const shear = new THREE.Matrix4();
    const setAll = (list: typeof part.instances) =>
      part.instances.forEach((_, i) => {
        const t = list[i]!;
        m.compose(
          new THREE.Vector3(...t.pos),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rot)),
          new THREE.Vector3(...t.scale)
        );
        m.multiply(shear.makeRotationFromEuler(new THREE.Euler(...t.shear)));
        mesh.setMatrixAt(i, m);
      });
    setAll(part.instances);
    mesh.position.set(...part.pos);
    structural.push(() => setAll(part.moved));
    object = mesh;
  } else if (part.kind === 'skinned') {
    const { mesh, pose } = skinnedPart(part);
    mesh.position.set(...part.pos);
    live.push(pose);
    object = mesh;
  } else {
    const root = new THREE.Group();
    applyTRS(root, part.pos, part.rot);
    for (const box of part.boxes) {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(box.size[0], box.size[1], box.size[2])
      );
      applyTRS(mesh, box.pos, box.rot);
      mesh.layers.set(part.layer);
      root.add(mesh);
    }
    mergeForAnchorBounds(root);
    structural.push(() => root.position.set(...part.movedPos));
    object = root;
  }
  return object;
}

/**
 * A linear map put between the world and the anchor parent: a turn, a
 * non-uniform scale, then another turn (a shear when the turns differ).
 */
interface ChainStretch {
  readonly rot: number[];
  readonly scale: number[];
  readonly shear: number[];
}

/**
 * Evenly spread over [min, max]. `fc.double` is even over the doubles
 * themselves, most of which lie near 0, so its angles are mostly about 0
 * and its turns mostly about the axes, where an inverse matrix has zeros
 * that hide a wrong element.
 */
const spread = (min: number, max: number) =>
  fc
    .integer({ min: 0, max: 1_000_000 })
    .map((i) => min + ((max - min) * i) / 1_000_000);
const spreadEuler = fc.tuple(
  spread(-Math.PI, Math.PI),
  spread(-Math.PI, Math.PI),
  spread(-Math.PI, Math.PI)
);
const spreadChainArb = fc.record({
  rot: spreadEuler,
  scale: fc.tuple(spread(0.3, 3), spread(0.3, 3), spread(0.3, 3)),
  shear: spreadEuler,
});

function buildScene(spec: SceneSpec, chain?: ChainStretch | null): BuiltScene {
  const scene = new THREE.Scene();
  const world = new THREE.Group();
  scene.add(world);
  const parent = new THREE.Group();
  applyTRS(parent, spec.parentPos, spec.parentRot);
  if (chain) {
    const outer = new THREE.Group();
    applyTRS(outer, [0, 0, 0], chain.rot, chain.scale);
    const inner = new THREE.Group();
    applyTRS(inner, [0, 0, 0], chain.shear);
    world.add(outer);
    outer.add(inner);
    inner.add(parent);
  } else {
    world.add(parent);
  }
  const anchor = new THREE.Group();
  applyTRS(anchor, spec.anchorPos, spec.anchorRot);
  parent.add(anchor);

  const origin = new THREE.Group();
  applyTRS(origin, spec.originPos, spec.originRot);
  world.add(origin);
  const camera = new THREE.PerspectiveCamera();
  const v0 = spec.views[0]!;
  applyTRS(camera, v0.pos, v0.rot);
  camera.projectionMatrix.copy(projectionFor(v0));
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.layers.mask = v0.layers;
  origin.add(camera);

  let xr: XrCameraSource | null = null;
  if (spec.xr > 0) {
    const subs = spec.views.slice(0, spec.xr).map((v) => {
      const sub = new THREE.PerspectiveCamera();
      applyTRS(sub, v.pos, v.rot);
      sub.updateMatrix();
      sub.projectionMatrix.copy(projectionFor(v));
      sub.layers.mask = v.layers;
      return sub;
    });
    xr = { isPresenting: true, getCamera: () => ({ cameras: subs }) };
  }

  const live: (() => void)[] = [];
  const structural: (() => void)[] = [];
  for (const part of spec.parts) {
    const group = new THREE.Group();
    group.rotation.set(part.groupRot[0], part.groupRot[1], part.groupRot[2]);
    group.scale.set(part.groupScale[0], part.groupScale[1], part.groupScale[2]);
    anchor.add(group);
    const object = buildPart(part, live, structural);
    object.layers.set(part.layer);
    if (part.ignored) ignoreForAnchorVisibility(object);
    group.add(object);
    // Visibility flips happen after the build: the cache reads them live.
    live.push(() => {
      object.visible = part.visible;
      group.visible = part.groupVisible;
    });
  }
  applyTRS(world, spec.worldPos, spec.worldRot);
  scene.updateMatrixWorld(true);
  return {
    scene,
    world,
    anchor,
    camera,
    xr,
    mutateLive: () => live.forEach((f) => f()),
    mutateStructure: () => structural.forEach((f) => f()),
  };
}

// ---------------------------------------------------------------------------
// Oracle: clip every drawn triangle against each exact view frustum

interface OracleView {
  frustum: THREE.Frustum;
  worldToView: THREE.Matrix4;
  layers: number;
}

function oracleViews(built: BuiltScene): OracleView[] {
  const cams: {
    worldFromView: THREE.Matrix4;
    projection: THREE.Matrix4;
    layers: number;
  }[] = [];
  if (built.xr) {
    for (const sub of built.xr.getCamera().cameras) {
      cams.push({
        worldFromView: new THREE.Matrix4().multiplyMatrices(
          built.camera.parent!.matrixWorld,
          sub.matrix
        ),
        projection: sub.projectionMatrix,
        layers: sub.layers.mask,
      });
    }
  } else {
    cams.push({
      worldFromView: built.camera.matrixWorld.clone(),
      projection: built.camera.projectionMatrix,
      layers: built.camera.layers.mask,
    });
  }
  return cams.map((c) => ({
    frustum: new THREE.Frustum().setFromProjectionMatrix(c.projection),
    worldToView: c.worldFromView.clone().invert(),
    layers: c.layers,
  }));
}

const CLIP_EPS = 1e-6;

/** Whether the triangle (view space) keeps any part inside the frustum shrunk by CLIP_EPS. */
function triangleInside(
  frustum: THREE.Frustum,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3
): boolean {
  let poly = [a, b, c];
  for (const plane of frustum.planes) {
    const next: THREE.Vector3[] = [];
    for (let i = 0; i < poly.length; i += 1) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const dp = plane.distanceToPoint(p) - CLIP_EPS;
      const dq = plane.distanceToPoint(q) - CLIP_EPS;
      if (dp >= 0) next.push(p);
      if (dp >= 0 !== dq >= 0) next.push(p.clone().lerp(q, dp / (dp - dq)));
    }
    poly = next;
    if (poly.length === 0) return false;
  }
  return true;
}

function drawnChain(object: THREE.Object3D, anchor: THREE.Object3D): boolean {
  let insideAnchor = true;
  for (let n: THREE.Object3D | null = object; n; n = n.parent) {
    if (!n.visible) return false;
    if (insideAnchor && n.userData.anchorVisibility === 'ignore') return false;
    if (n === anchor) insideAnchor = false;
  }
  return true;
}

function meshTriangles(
  mesh: THREE.Mesh,
  emit: (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => boolean
): boolean {
  const geometry = mesh.geometry;
  const index = geometry.getIndex();
  const count = index ? index.count : geometry.getAttribute('position').count;
  const instanced = (mesh as THREE.InstancedMesh).isInstancedMesh
    ? (mesh as THREE.InstancedMesh)
    : null;
  const instanceCount = instanced ? instanced.count : 1;
  const im = new THREE.Matrix4();
  const world = new THREE.Matrix4();
  const at = (i: number): number => (index ? index.getX(i) : i);
  const corner = (vi: number) => {
    const v = new THREE.Vector3();
    mesh.getVertexPosition(vi, v); // morphs and skinning, as three draws them
    return v.applyMatrix4(world);
  };
  for (let k = 0; k < instanceCount; k += 1) {
    if (instanced) {
      instanced.getMatrixAt(k, im);
      world.multiplyMatrices(mesh.matrixWorld, im);
    } else world.copy(mesh.matrixWorld);
    for (let t = 0; t + 2 < count; t += 3) {
      if (emit(corner(at(t)), corner(at(t + 1)), corner(at(t + 2)))) {
        return true;
      }
    }
  }
  return false;
}

function spriteDrawn(sprite: THREE.Sprite, view: OracleView): boolean {
  // three's sprite vertex shader, corner by corner.
  const mv = new THREE.Matrix4().multiplyMatrices(
    view.worldToView,
    sprite.matrixWorld
  );
  const mvPos = new THREE.Vector3().setFromMatrixPosition(mv);
  const e = sprite.matrixWorld.elements;
  let sx = Math.hypot(e[0], e[1], e[2]);
  let sy = Math.hypot(e[4], e[5], e[6]);
  const material = sprite.material;
  if (!material.sizeAttenuation) {
    sx *= -mvPos.z;
    sy *= -mvPos.z;
  }
  const cos = Math.cos(material.rotation);
  const sin = Math.sin(material.rotation);
  const corners = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ].map(([px, py]) => {
    const ax = (px! - (sprite.center.x - 0.5)) * sx;
    const ay = (py! - (sprite.center.y - 0.5)) * sy;
    return new THREE.Vector3(
      mvPos.x + cos * ax - sin * ay,
      mvPos.y + sin * ax + cos * ay,
      mvPos.z
    );
  });
  return (
    triangleInside(view.frustum, corners[0]!, corners[1]!, corners[2]!) ||
    triangleInside(view.frustum, corners[0]!, corners[2]!, corners[3]!)
  );
}

function oracleInView(built: BuiltScene): boolean {
  built.scene.updateMatrixWorld(true);
  return drawnUnder(built.anchor, oracleViews(built));
}

/** Whether three draws any part under `anchor` in any of `views`. */
function drawnUnder(anchor: THREE.Object3D, views: OracleView[]): boolean {
  let drawn = false;
  anchor.traverse((o) => {
    if (drawn) return;
    const r = o as THREE.Mesh & { isSprite?: boolean };
    if (!r.isMesh && !r.isSprite) return;
    if (!drawnChain(o, anchor)) return;
    drawn = views.some((view) => drawnInView(r, view));
  });
  return drawn;
}

function drawnInView(
  r: THREE.Mesh & { isSprite?: boolean },
  view: OracleView
): boolean {
  if ((r.layers.mask & view.layers) === 0) return false;
  if (r.isSprite) return spriteDrawn(r as unknown as THREE.Sprite, view);
  return meshTriangles(r, (a, b, c) =>
    triangleInside(
      view.frustum,
      a.applyMatrix4(view.worldToView),
      b.applyMatrix4(view.worldToView),
      c.applyMatrix4(view.worldToView)
    )
  );
}

function predicate(
  built: BuiltScene,
  cache: AnchorBoundsCache,
  fresh: boolean,
  marginDeg = 0
): boolean {
  built.scene.updateMatrixWorld(true);
  const view = updateAnchorView(createAnchorView(), built.camera, built.xr);
  return isAnchorInView(view, built.anchor, {
    marginDeg,
    cache,
    fresh,
    nowMs: 0,
  });
}

// ---------------------------------------------------------------------------

/** Smallest share of generated scenes that must draw something (see the measurement below). */
const NON_VACUOUS_SHARE = 0.1;

describe('anchor-visibility properties', () => {
  it('never a false "out" on a fresh traversal, whatever changed since the cache was built', () => {
    let drawn = 0;
    let runs = 0;
    // A stretched chain above the parent in part of the runs: every bound
    // carried into the anchor's or the parent's frame then rests on the
    // stretch of an inverse world matrix, which a rigid chain keeps at 1.
    fc.assert(
      fc.property(
        sceneArb(48),
        fc.option(spreadChainArb, { nil: null }),
        marginArb,
        (spec, chain, marginDeg) => {
          const built = buildScene(spec, chain);
          const cache = createAnchorBoundsCache();
          predicate(built, cache, false); // build at the bind pose
          built.mutateLive();
          built.mutateStructure();
          runs += 1;
          const truth = oracleInView(built);
          if (truth) drawn += 1;
          const said = predicate(built, cache, true, marginDeg);
          expect(truth && !said, 'a drawn subtree tested out').toBe(false);
        }
      ),
      { numRuns: 150 }
    );
    // Not vacuous: a fair share of the scenes draw something. Measured over
    // 24 fast-check seeds with the chain drawn: 31-50 of 150 drawn (mean 39,
    // sd about 4), and 31-49 (mean 38) in the cache property below; the
    // floor of 10 % sits 6 sd below the mean and still fails a generator
    // that has stopped drawing.
    expect(drawn).toBeGreaterThan(runs * NON_VACUOUS_SHARE);
  });

  it('never a false "out" from the cache, across the changes it follows live', () => {
    let drawn = 0;
    let runs = 0;
    // Bones posed and scaled, morph influences, visibility toggled: all
    // after the build, none announced. At most 24 parts, so no merging.
    // Above the parent, a stretched chain in part of the runs, as above.
    fc.assert(
      fc.property(
        sceneArb(24),
        fc.option(spreadChainArb, { nil: null }),
        marginArb,
        (spec, chain, marginDeg) => {
          const built = buildScene(spec, chain);
          const cache = createAnchorBoundsCache();
          predicate(built, cache, false, marginDeg);
          built.mutateLive();
          runs += 1;
          const truth = oracleInView(built);
          if (truth) drawn += 1;
          const said = predicate(built, cache, false, marginDeg);
          expect(truth && !said, 'a drawn subtree tested out').toBe(false);
        }
      ),
      { numRuns: 150 }
    );
    expect(drawn).toBeGreaterThan(runs * NON_VACUOUS_SHARE);
  });

  it('a part just inside any side plane of any view is in at any margin', () => {
    // Random scenes rarely put the only drawn part right at a side plane,
    // so the properties above cannot see a side that the margin narrows
    // instead of widening. Here a 1 mm part sits within 0.5 % of one side,
    // inside, of a random (also off-axis) view at a random depth.
    fc.assert(
      fc.property(
        viewArb,
        fc.constantFrom('left', 'right', 'bottom', 'top'),
        num(0, 1),
        num(0.001, 0.005),
        num(0.2, 0.8),
        marginArb,
        (v, side, depthT, inset, along, marginDeg) => {
          const halfH =
            v.near * Math.tan(THREE.MathUtils.degToRad(v.fovDeg) / 2);
          const halfW = halfH * v.aspect;
          const dx = v.skew[0] * halfW;
          const dy = v.skew[1] * halfH;
          // Side tangents (per metre of depth) of projectionFor's frustum.
          const l = (-halfW + dx) / v.near;
          const r = (halfW + dx) / v.near;
          const b = (-halfH + dy) / v.near;
          const t = (halfH + dy) / v.near;
          const lerp = (lo: number, hi: number, f: number) =>
            lo + (hi - lo) * f;
          let tx = lerp(l, r, along);
          let ty = lerp(b, t, along);
          if (side === 'left') tx = lerp(l, r, inset);
          if (side === 'right') tx = lerp(r, l, inset);
          if (side === 'bottom') ty = lerp(b, t, inset);
          if (side === 'top') ty = lerp(t, b, inset);
          const depth = lerp(v.near * 2, v.far * 0.9, depthT);
          const camera = new THREE.PerspectiveCamera();
          applyTRS(camera, v.pos, v.rot);
          camera.projectionMatrix.copy(projectionFor(v));
          const scene = new THREE.Scene();
          const anchor = new THREE.Group();
          scene.add(anchor, camera);
          scene.updateMatrixWorld(true);
          const part = new THREE.Mesh(new THREE.SphereGeometry(0.001, 4, 2));
          part.position
            .set(tx * depth, ty * depth, -depth)
            .applyMatrix4(camera.matrixWorld);
          anchor.add(part);
          scene.updateMatrixWorld(true);
          const view = updateAnchorView(createAnchorView(), camera);
          expect(
            isAnchorInView(view, anchor, {
              marginDeg,
              cache: createAnchorBoundsCache(),
              nowMs: 0,
            }),
            `${side} at margin ${marginDeg}`
          ).toBe(true);
        }
      ),
      { numRuns: 200 }
    );
  });

  it('a rigid move of everything above the anchor parent and the camera leaves the answer unchanged', () => {
    // Why: the answer is computed in the anchor's parent frame, so moving
    // the world above it must not change it, for a rigid chain and for one
    // with non-uniform scale or shear between the world and the parent.
    fc.assert(
      fc.property(
        sceneArb(12),
        fc.option(spreadChainArb, { nil: null }),
        vec3(5000),
        euler,
        (spec, chain, pos, rot) => {
          const [before, after] = answersAroundRigidMove(spec, pos, rot, chain);
          expect(after).toBe(before);
        }
      ),
      { numRuns: 100 }
    );
  });

  describe('where a part leaves the view does not move when the world turns above a stretched parent', () => {
    // Why these tests matter: every bound carried into the anchor's (or a
    // merge root's) frame is scaled by a stretch bound of the inverse world
    // matrix. Taken from its columns, that bound turns with the world: under
    // a parent scaled (1, 2, 1), a turn putting the parent's y axis along
    // (1, 1, 1) / sqrt(3) raises it from 1 to about 1.118, so the sphere
    // grew and the camera position at which the part leaves the view moved.
    // A boolean flip needs a part right at a side plane, which random
    // scenes rarely make, so each case bisects that position instead: one
    // per path that carries a world radius into a frame.
    const turned = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(1, 1, 1).normalize()
    );
    it.each(Object.entries(STRETCH_PARTS))('%s', (_name, add) => {
      const before = leavingEdge(add, new THREE.Quaternion());
      const after = leavingEdge(add, turned);
      expect(after).toBeCloseTo(before, 9);
    });
  });

  it('a part is in where it is last drawn, under a stretched chain above the parent', () => {
    // Why this test matters: under a stretched chain each of these parts
    // reaches the view only through the stretch bound of an inverse world
    // matrix, and the properties above meet that bound only where a random
    // part happens to sit at a side plane, which is rare: they stay green
    // with the bound halved, or with one element of it read from the wrong
    // place (e[7] for e[6]). Here the camera sits where three last draws
    // the part, found by bisection, with that side plane facing where the
    // frame stretches most, and a thin sprite leaving along its long side
    // leaves the sphere almost no slack: a bound short by 0.5 % fails, and
    // so does that wrong element.
    fc.assert(
      fc.property(
        spreadChainArb,
        spreadEuler,
        fc.constantFrom(...Object.keys(EDGE_PARTS)),
        spread(-Math.PI, Math.PI),
        (chain, worldRot, name, roll) => {
          expect(inAtLastDrawn(EDGE_PARTS[name]!, chain, worldRot, roll)).toBe(
            true
          );
        }
      ),
      { numRuns: 300 }
    );
  });

  it('a rigid move leaves a posed skinned part answered the same (seed -1063494343)', () => {
    // Why this test matters: a skinned part's sphere was centred on a box
    // taken along the world axes, so turning the world turned the box and
    // moved the centre: the sphere grew or shrank (1.5 % here, up to a fifth
    // in a sweep of random scenes) and a part near a side plane of the view
    // flipped between in and out. The property found it with seed
    // -1063494343; this is that case, shrunk to the one skinned part that
    // flipped, its values written out so a new fast-check cannot change it.
    const [before, after] = answersAroundRigidMove(
      RIGID_SKINNED_CASE,
      [5000, 0, 0],
      [Math.PI, 0, 0]
    );
    // The answers are pinned too, and the part is in once the view is
    // widened by 8 deg: it sits just outside a side plane, where the size
    // of its sphere decides. A later change that moved it far from the view
    // would fail here instead of leaving this green while covering nothing.
    expect(before).toBe(false);
    expect(after).toBe(false);
    const built = buildScene(RIGID_SKINNED_CASE);
    weightsSummingToOne(built.scene);
    built.mutateLive();
    expect(predicate(built, createAnchorBoundsCache(), false, 8)).toBe(true);
  });
});

/** The rigid-move counterexample of seed -1063494343, shrunk to its one flipping part. */
const RIGID_SKINNED_CASE: SceneSpec = {
  worldPos: [0, 0, 0],
  worldRot: [0, 0, 0.1645657551279247],
  parentPos: [0, 0, 0],
  parentRot: [-Math.PI, 0, 0],
  anchorPos: [-20, 0, 0],
  anchorRot: [Math.PI, 0, 0],
  originPos: [-10, 10, 0],
  originRot: [0, 0, 0],
  xr: 0,
  views: [
    {
      pos: [0, 0, 0],
      rot: [0, 0, 0],
      fovDeg: 35.245626170815285,
      aspect: 0.9699390722470441,
      near: 0.22565619169335985,
      far: 63.771946136586166,
      skew: [0, 0],
      layers: 3,
    },
  ],
  parts: [
    {
      kind: 'skinned',
      pos: [0, 0, 0],
      size: [0.7565090624091648, 3.8294619095629, 0.3554334687095975],
      bones: [
        {
          pos: [0, 0, 0],
          rot: [0, 0, 0],
          scale: [0.43698416301652626, 2.8610481344285303, 1.850608460673533],
        },
        {
          pos: [0, 0, 0],
          rot: [0, 0, 0],
          scale: [1.879297970434919, 0.40422792479039693, 1.514910791614324],
        },
        {
          pos: [0, 0, 0],
          rot: [0, 0, 0],
          scale: [0.6826679270372478, 0.8671586568633793, 0.5694647112394461],
        },
      ],
      morph: { seed: 885764, size: 0, influence: 0 },
      groupRot: [0, 0, 0],
      groupScale: [2.143951116397637, 1.550240435527628, 0.43580922411527534],
      visible: true,
      ignored: false,
      layer: 0,
      groupVisible: true,
    },
  ],
};

/**
 * The answers before and after a rigid move of the world above the anchor
 * parent and the camera, which the predicate promises to be equal for skin
 * weights that sum to one. three.js skins about the world origin: a vertex
 * whose weights sum to s draws (s - 1) * t away from where a move by t
 * carries it, so for other sums the drawn part itself shifts and the sphere
 * with it. The generator's float32 weights `1 - f, f` sum to one within
 * 3e-8, which over the 8.7 km a move here reaches shifts a part by up to
 * 0.26 mm (measured); the weights are set to sum to exactly one here, and
 * nothing else changes. The "never a false out" properties keep the
 * generator's weights, so the bound is still checked for any sum.
 */
function answersAroundRigidMove(
  spec: SceneSpec,
  pos: number[],
  rot: number[],
  chain: ChainStretch | null = null
): [boolean, boolean] {
  const built = buildScene(spec, chain);
  weightsSummingToOne(built.scene);
  built.mutateLive();
  const before = predicate(built, createAnchorBoundsCache(), false);
  applyTRS(built.world, pos, rot);
  return [before, predicate(built, createAnchorBoundsCache(), false)];
}

/**
 * Rounds each skinned vertex's second weight to a multiple of 2^-16 and sets
 * the first to one minus it, both exact in float32, so every weight sum is
 * exactly one. The generator weights only the first two bones; the check
 * on the other two fails if it ever weights more.
 */
function weightsSummingToOne(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const weights = mesh.geometry.getAttribute('skinWeight');
    for (let i = 0; i < weights.count; i += 1) {
      expect([weights.getZ(i), weights.getW(i)]).toEqual([0, 0]);
      const f = Math.round(weights.getY(i) * 65536) / 65536;
      weights.setXY(i, 1 - f, f);
    }
  });
}

/**
 * The camera's x offset at which `add`'s part leaves its view, with the
 * world turned by `turn` above a parent scaled (1, 2, 1). The camera sits
 * in the world, looking along -z at the anchor 5 m ahead; sliding it along
 * x takes the part out through the left side plane, so the answer is in
 * below the returned offset and out above it (both ends are checked).
 */
function leavingEdge(
  add: (anchor: THREE.Object3D) => void,
  turn: THREE.Quaternion
): number {
  const scene = new THREE.Scene();
  const world = new THREE.Group();
  world.position.set(30, -12, 7);
  world.quaternion.copy(turn);
  scene.add(world);
  const parent = new THREE.Group();
  parent.scale.set(1, 2, 1);
  world.add(parent);
  const anchor = new THREE.Group();
  anchor.position.set(0, 0, -5);
  parent.add(anchor);
  add(anchor);
  weightsSummingToOne(scene);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  world.add(camera);
  const inAt = (x: number): boolean => {
    camera.position.x = x;
    scene.updateMatrixWorld(true);
    const view = updateAnchorView(createAnchorView(), camera);
    return isAnchorInView(view, anchor, {
      marginDeg: 0,
      cache: createAnchorBoundsCache(),
      nowMs: 0,
    });
  };
  let lo = 0;
  let hi = 60;
  expect([inAt(lo), inAt(hi)]).toEqual([true, false]);
  for (let i = 0; i < 64; i += 1) {
    const mid = (lo + hi) / 2;
    if (inAt(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * One part per path that carries a world radius into a frame through the
 * stretch of an inverse world matrix: the anchor's frame (skinned part,
 * world-scaled sprite), the parent's (constant-size sprite), a merge root's
 * and the cap merge.
 */
const STRETCH_PARTS: Record<string, (anchor: THREE.Object3D) => void> = {
  'a skinned part': (anchor) => anchor.add(posedSkinnedPart()),
  'a world-scaled sprite': (anchor) => anchor.add(sprite(true, 0.8)),
  'a constant-size sprite': (anchor) => anchor.add(sprite(false, 0.05)),
  'a skinned part under a merge root': (anchor) =>
    anchor.add(mergeRootOf(posedSkinnedPart())),
  'a sprite under a merge root': (anchor) =>
    anchor.add(mergeRootOf(sprite(true, 0.8))),
  'sprites merged over the sphere cap': (anchor) => {
    for (let i = 0; i < 40; i += 1) {
      const s = sprite(true, 0.3);
      s.position.set((i % 8) * 0.1, Math.floor(i / 8) * 0.1, 0);
      anchor.add(s);
    }
  },
};

/**
 * The answer at the camera offset where three last draws `add`'s part,
 * with `chain` (a turn, a non-uniform scale, a turn) between a world turned
 * by `worldRot` and the anchor parent. The camera, outside the world, looks
 * at the anchor from 5 m with its left side plane turned as below and
 * rolled by `roll` about that plane's normal; sliding it along its x axis
 * takes the part out through that plane.
 * The drawn edge is bisected over [0, 60] with three's own drawing (both
 * ends are checked).
 */
function inAtLastDrawn(
  add: (anchor: THREE.Object3D) => void,
  chain: ChainStretch,
  worldRot: number[],
  roll: number
): boolean {
  const scene = new THREE.Scene();
  const world = new THREE.Group();
  applyTRS(world, [30, -12, 7], worldRot);
  scene.add(world);
  const outer = new THREE.Group();
  applyTRS(outer, [0, 0, 0], chain.rot, chain.scale);
  const inner = new THREE.Group();
  applyTRS(inner, [0, 0, 0], chain.shear);
  const parent = new THREE.Group();
  world.add(outer);
  outer.add(inner);
  inner.add(parent);
  const anchor = new THREE.Group();
  anchor.position.set(0, 0, -5);
  parent.add(anchor);
  add(anchor);
  weightsSummingToOne(scene);
  const camera = new THREE.PerspectiveCamera(10, 1, 0.1, 100);
  scene.add(camera);
  scene.updateMatrixWorld(true);
  // The left side plane faces the world direction the parent's frame
  // stretches most (the top eigenvector of M^T M, M the inverse of the
  // parent's world matrix), where a short stretch bound shows first.
  const m = new THREE.Matrix3().setFromMatrix4(parent.matrixWorld).invert();
  const g = m.clone().transpose().multiply(m);
  const worst = new THREE.Vector3(1, 0.3, 0.2);
  for (let i = 0; i < 200; i += 1) worst.applyMatrix3(g).normalize();
  const half = THREE.MathUtils.degToRad(camera.fov / 2);
  const leftNormal = new THREE.Vector3(Math.cos(half), 0, -Math.sin(half));
  camera.quaternion
    .setFromUnitVectors(leftNormal, worst)
    .premultiply(new THREE.Quaternion().setFromAxisAngle(worst, roll));
  const target = new THREE.Vector3().setFromMatrixPosition(anchor.matrixWorld);
  const place = (x: number): void => {
    camera.position.set(x, 0, 5).applyQuaternion(camera.quaternion).add(target);
    scene.updateMatrixWorld(true);
  };
  const drawnAt = (x: number): boolean => {
    place(x);
    return drawnUnder(anchor, [
      {
        frustum: new THREE.Frustum().setFromProjectionMatrix(
          camera.projectionMatrix
        ),
        worldToView: camera.matrixWorld.clone().invert(),
        layers: camera.layers.mask,
      },
    ]);
  };
  let lo = 0;
  let hi = 60;
  expect([drawnAt(lo), drawnAt(hi)]).toEqual([true, false]);
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (drawnAt(mid)) lo = mid;
    else hi = mid;
  }
  place(lo);
  return isAnchorInView(updateAnchorView(createAnchorView(), camera), anchor, {
    marginDeg: 0,
    cache: createAnchorBoundsCache(),
    nowMs: 0,
  });
}

/**
 * The parts above and two thin sprites, whose sphere hugs what three draws
 * when they leave along their long side: a sprite's sphere is its half
 * diagonal, a third over its half width at the (1, 0.6) shape above.
 */
const EDGE_PARTS: Record<string, (anchor: THREE.Object3D) => void> = {
  ...STRETCH_PARTS,
  'a thin world-scaled sprite': (anchor) => anchor.add(thinSprite(true, 0.8)),
  'a thin constant-size sprite': (anchor) =>
    anchor.add(thinSprite(false, 0.05)),
};

function thinSprite(attenuation: boolean, size: number): THREE.Sprite {
  const s = sprite(attenuation, size);
  s.scale.set(size, size * 0.001, 1);
  return s;
}

/** The posed skinned part of the seed case, its bones scaled unevenly. */
function posedSkinnedPart(): THREE.SkinnedMesh {
  const spec = RIGID_SKINNED_CASE.parts[0] as Extract<
    PartSpec,
    { kind: 'skinned' }
  >;
  const { mesh, pose } = skinnedPart(spec);
  pose();
  return mesh;
}

function sprite(attenuation: boolean, size: number): THREE.Sprite {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ sizeAttenuation: attenuation })
  );
  s.scale.set(size, size * 0.6, 1);
  return s;
}

function mergeRootOf(child: THREE.Object3D): THREE.Group {
  const root = new THREE.Group();
  root.rotation.set(0.3, -0.5, 0.2);
  root.add(child);
  mergeForAnchorBounds(root);
  return root;
}
