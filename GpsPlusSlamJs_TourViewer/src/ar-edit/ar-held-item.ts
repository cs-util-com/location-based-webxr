/**
 * What the tour draws of an item, moved along with the finger that holds it:
 * the drawing itself is shown at the pose tried, whatever node of the scene
 * it hangs under, and nothing of the tour changes meanwhile.
 *
 * @see ar-held-item.ts.md
 */
import { Box3, Matrix4, Vector3, type Mesh, type Object3D } from "three";

import type { WorldPoint } from "../editor3d/gizmo-maths.js";
import { inheritedScaleOf } from "../placement/place-scale.js";
import type { ItemShape } from "./ar-parts.js";

const RAD = Math.PI / 180;

/** Where an item stands: x east, y up, z south of the odometry. */
export interface StandsAt {
  readonly foot: WorldPoint;
  readonly headingDeg: number;
  readonly sizeM: number;
}

/** The world matrix, through the call that is told the visit's alignment. */
const worldOf = (node: Object3D): Matrix4 =>
  new Matrix4().fromArray(node.matrixWorld.toArray());

/** What takes a thing that stands at `from` to `to`, in the odometry's own
 *  axes (north, up, east). */
function carried(from: StandsAt, to: StandsAt): Matrix4 {
  const scale = to.sizeM / from.sizeM;
  return new Matrix4()
    .makeTranslation(-to.foot.z, to.foot.y, to.foot.x)
    .multiply(
      new Matrix4().makeRotationY((from.headingDeg - to.headingDeg) * RAD),
    )
    .multiply(new Matrix4().makeScale(scale, scale, scale))
    .multiply(
      new Matrix4().makeTranslation(from.foot.z, -from.foot.y, -from.foot.x),
    );
}

export interface HeldItem {
  /** Shows `root`, which draws the item at `from`, at `to`; `group` is the
   *  odometry's node. Again each frame: what moves the root meanwhile still
   *  counts. */
  show(root: Object3D, group: Object3D, from: StandsAt, to: StandsAt): void;
  /** The item was written where it is shown: this drawing stays there until
   *  its new one takes its place. */
  leave(): void;
  /** Back to where the tour has it. */
  release(): void;
}

export function createHeldItem(): HeldItem {
  let held: {
    readonly root: Object3D;
    /** Its own matrix, for a root that sets it itself or was left somewhere;
     *  null: made from its position each frame. */
    readonly fixed: Matrix4 | null;
  } | null = null;

  function release(): void {
    if (held === null) return;
    const { root, fixed } = held;
    if (fixed === null) root.matrixAutoUpdate = true;
    else root.matrix.copy(fixed);
    root.matrixWorldNeedsUpdate = true;
    held = null;
  }

  return {
    show(root, group, from, to) {
      // Its matrix made from its position again: the page gave it a new pose.
      if (held?.root !== root || root.matrixAutoUpdate) {
        release();
        held = {
          root,
          fixed: root.matrixAutoUpdate ? null : root.matrix.clone(),
        };
        root.matrixAutoUpdate = false;
      }
      const own =
        held.fixed ??
        new Matrix4().compose(root.position, root.quaternion, root.scale);
      const { parent } = root;
      parent?.updateWorldMatrix(true, false);
      group.updateWorldMatrix(true, false);
      const under = parent === null ? new Matrix4() : worldOf(parent);
      const odometry = worldOf(group);
      root.matrix
        .copy(under)
        .invert()
        .multiply(odometry)
        .multiply(carried(from, to))
        .multiply(odometry.invert())
        .multiply(under)
        .multiply(own);
      root.matrixWorldNeedsUpdate = true;
    },
    leave() {
      held = null;
    },
    release,
  };
}

/** The object under a preview's `root` that stands at the item's pose. */
export function itemIn(root: Object3D): Object3D {
  let found: Object3D | null = null;
  root.traverse((node) => {
    if (node.userData["objectId"] !== undefined) found ??= node;
  });
  return found ?? root;
}

/** How a drawing stands at its item's pose. */
export interface DrawnShape extends ItemShape {
  /** How high over the pose its lower edge is (m). */
  readonly edgeM: number;
  /** How much larger than its own size its folders draw it. */
  readonly scale: number;
}

/** What is flatter lies on the ground: a shadow, a mark (m). */
const FLAT_M = 0.01;

/** How far the drawing under `root` reaches, whichever way it faces; from
 *  its size alone while nothing is drawn yet. What lies flat on the ground
 *  counts for its width, and for its height only where there is nothing
 *  else. */
export function shapeOf(root: Object3D | null, sizeM: number): DrawnShape {
  const box = new Box3();
  const upright = new Box3();
  let scale = 1;
  let poseY = 0;
  let folders = 1;
  if (root !== null) {
    root.updateWorldMatrix(true, true);
    const inverse = root.matrixWorld.clone().invert();
    scale = root.matrixWorld.getMaxScaleOnAxis();
    root.traverseVisible((node) => {
      const { geometry } = node as Partial<Mesh>;
      if (geometry === undefined) return;
      // A walk over every vertex, asked for twice a second.
      if (geometry.boundingBox === null) geometry.computeBoundingBox();
      if (geometry.boundingBox === null) return;
      const own = geometry.boundingBox
        .clone()
        // In one step: two would fit a box around a turned box.
        .applyMatrix4(inverse.clone().multiply(node.matrixWorld));
      box.union(own);
      if ((own.max.y - own.min.y) * scale > FLAT_M) upright.union(own);
    });
    const item = itemIn(root);
    folders = inheritedScaleOf(item);
    poseY = new Vector3()
      .setFromMatrixPosition(item.matrixWorld)
      .applyMatrix4(inverse).y;
  }
  if (box.isEmpty()) {
    return {
      ...{ halfWidthM: sizeM / 2, heightM: sizeM },
      ...{ edgeM: 0, scale: folders },
    };
  }
  const size = box.getSize(new Vector3()).multiplyScalar(scale);
  const { min, max } = upright.isEmpty() ? box : upright;
  return {
    halfWidthM: Math.max(size.x, size.z) / 2,
    heightM: (max.y - min.y) * scale,
    edgeM: (min.y - poseY) * scale,
    scale: folders,
  };
}
