/**
 * Test-only fixtures for the revisit correction registry and feed: synthetic
 * corrections, a scene with a non-trivial alignment and parent chain, and
 * an independent check of the re-placement through the library's own
 * correction functions.
 *
 * Sidecar: `revisit-correction-fixtures.ts.md`.
 */
import * as THREE from 'three';
import {
  nueToWebXR,
  revisitCorrectionTransform,
  type RevisitCorrection,
} from 'gps-plus-slam-js';

/** A correction with one node per entry of `nodes` ([t, Tx, Ty, Tz, yawDeg]). */
export function correctionOf(
  nodes: readonly (readonly [number, number, number, number, number])[],
  extra: Partial<RevisitCorrection> = {}
): RevisitCorrection {
  return {
    source: 'live',
    generation: 1,
    segment: 0,
    tSwitch: nodes[nodes.length - 1]![0],
    jumpM: 1,
    edges: 3,
    keptEdges: 2,
    nodeTimes: nodes.map((n) => n[0]),
    nodeMaps: nodes.flatMap((n) => [n[1], n[2], n[3], n[4]]),
    ...extra,
  };
}

/**
 * A group with an alignment that is neither identity nor axis-aligned, and
 * a container under it with a rotation, a uniform scale and an offset, so a
 * missing, doubled or wrong basis shows.
 */
export function sceneWithContainer(): {
  group: THREE.Group;
  container: THREE.Group;
} {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  group.position.set(12, -3, 7);
  group.quaternion.setFromEuler(new THREE.Euler(0.1, 0.9, -0.05));
  scene.add(group);
  const container = new THREE.Group();
  container.position.set(-1.5, 0.4, 2);
  container.quaternion.setFromEuler(new THREE.Euler(0.3, -0.7, 0.2));
  container.scale.setScalar(1.7);
  group.add(container);
  return { group, container };
}

/** Points fixed to an object, to read its whole rigid pose. */
const PROBES = [
  new THREE.Vector3(0, 0, 0),
  new THREE.Vector3(0.3, -0.2, 0.5),
  new THREE.Vector3(-0.4, 0.6, 0.1),
];

/** The probes of `object` in the group's frame (O), raw WebXR coordinates. */
export function rawProbes(
  object: THREE.Object3D,
  group: THREE.Object3D
): [number, number, number][] {
  group.updateMatrixWorld(true);
  const toGroup = new THREE.Matrix4()
    .copy(group.matrixWorld)
    .invert()
    .multiply(object.matrixWorld);
  return PROBES.map((p) => {
    const o = p.clone().applyMatrix4(toGroup);
    return [...nueToWebXR([o.x, o.y, o.z])] as [number, number, number];
  });
}

/** An object's rigid pose in the group's frame, in raw WebXR coordinates. */
export interface RawPose {
  readonly position: [number, number, number];
  readonly rotation: [number, number, number, number];
}

/** Raw WebXR to NUE, built from the library's conversion of the axes. */
const NUE_TO_RAW = new THREE.Matrix4().makeBasis(
  ...([
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map(
    (v) => new THREE.Vector3(...nueToWebXR(v as [number, number, number]))
  ) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])
);

/** The pose of `object` in the group's frame, converted to raw WebXR. */
export function rawPose(
  object: THREE.Object3D,
  group: THREE.Object3D
): RawPose {
  group.updateMatrixWorld(true);
  const m = new THREE.Matrix4()
    .copy(NUE_TO_RAW)
    .multiply(new THREE.Matrix4().copy(group.matrixWorld).invert())
    .multiply(object.matrixWorld)
    .multiply(NUE_TO_RAW.clone().invert());
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  m.decompose(p, q, new THREE.Vector3());
  // The basis change on the right leaves the position of the origin as is.
  const origin = new THREE.Vector3().applyMatrix4(
    new THREE.Matrix4()
      .copy(NUE_TO_RAW)
      .multiply(new THREE.Matrix4().copy(group.matrixWorld).invert())
      .multiply(object.matrixWorld)
  );
  return {
    position: [origin.x, origin.y, origin.z],
    rotation: [q.x, q.y, q.z, q.w],
  };
}

/**
 * How far `after` is from `C_now^-1 C(t1) before`, through the library's
 * own functions: the distance of `C_now(after)` from `C(t1)(before)` for
 * the object's origin, plus the angle (rad) between the two corrected
 * orientations. Zero exactly when the object was re-placed as specified.
 */
export function replacementError(
  correction: RevisitCorrection,
  t1: number,
  before: RawPose,
  after: RawPose
): number {
  const tr = revisitCorrectionTransform(correction);
  const tNow = correction.nodeTimes[correction.nodeTimes.length - 1]!;
  const want = tr.correctPosition(t1, before.position);
  const got = tr.correctPosition(tNow, after.position);
  const qa = new THREE.Quaternion(...tr.correctRotation(t1, before.rotation));
  const qb = new THREE.Quaternion(...tr.correctRotation(tNow, after.rotation));
  // The angle from the vector part (asin), precise near zero unlike acos.
  const d = qa.invert().multiply(qb);
  const angle = 2 * Math.asin(Math.min(1, Math.hypot(d.x, d.y, d.z)));
  return (
    Math.hypot(want[0] - got[0], want[1] - got[1], want[2] - got[2]) + angle
  );
}

/**
 * Where the library's documented raw-frame map puts a raw WebXR point
 * captured at `t`, for one segment's correction: `C_last^-1 C(t) p`, with
 * `C` the library's `revisitCorrectionTransform` and `C_last` its map at the
 * last node, inverted from probe points (a rigid map: the origin's image is
 * the shift, the axes' images less it the rotation's columns). An oracle
 * for content placed by `getRevisitCorrectionInRawFrameAt` that shares no
 * code with it.
 */
export function libraryRawFramePosition(
  correction: RevisitCorrection,
  t: number,
  p: readonly [number, number, number]
): [number, number, number] {
  const tr = revisitCorrectionTransform(correction);
  const tLast = correction.nodeTimes[correction.nodeTimes.length - 1]!;
  const shift = tr.correctPosition(tLast, [0, 0, 0]);
  const axes = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map((e) => {
    const image = tr.correctPosition(tLast, e as [number, number, number]);
    return [0, 1, 2].map((i) => image[i]! - shift[i]!);
  });
  const c = tr.correctPosition(t, [...p]);
  const d = [0, 1, 2].map((i) => c[i]! - shift[i]!);
  // The inverse of a rotation is its transpose: component i is axis i . d.
  return axes.map(
    (axis) => axis[0]! * d[0]! + axis[1]! * d[1]! + axis[2]! * d[2]!
  ) as [number, number, number];
}

/** The largest probe distance between two probe sets. */
export function probeDistance(
  a: readonly (readonly [number, number, number])[],
  b: readonly (readonly [number, number, number])[]
): number {
  return Math.max(
    ...a.map((p, i) =>
      Math.hypot(p[0] - b[i]![0], p[1] - b[i]![1], p[2] - b[i]![2])
    )
  );
}

/** An object under `parent` with a pose that is not axis-aligned. */
export function placedObject(parent: THREE.Object3D, seed = 0): THREE.Mesh {
  const object = new THREE.Mesh();
  object.position.set(2 + seed, 0.5 - seed * 0.3, -4 + seed * 0.7);
  object.quaternion.setFromEuler(new THREE.Euler(0.2, 1.1 + seed, -0.4));
  parent.add(object);
  object.updateMatrixWorld(true);
  return object;
}
