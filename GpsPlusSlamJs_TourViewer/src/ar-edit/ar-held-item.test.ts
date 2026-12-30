/**
 * Why these tests matter: the finger moves the drawing, the tour moves only
 * when it lets go. A drawing shown elsewhere than where the edit will put it
 * jumps at the end of every gesture, and one that does not come back after a
 * refused edit shows a place the tour does not have.
 */
import {
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from "three";
import { describe, expect, it, vi } from "vitest";

import { drawInherited } from "../placement/place-scale.js";
import { createHeldItem, shapeOf, type StandsAt } from "./ar-held-item.js";
import { itemIn } from "../selection-mark.js";

const RAD = Math.PI / 180;
/** The odometry's node, somewhere and turned, as an aligned visit has it. */
function visit() {
  const scene = new Group();
  const group = new Group();
  group.matrixAutoUpdate = false;
  group.matrix.compose(
    new Vector3(40, 3, -20),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.7),
    new Vector3(1, 1, 1),
  );
  scene.add(group);
  return { scene, group };
}

const from: StandsAt = {
  foot: { x: 1, y: 0.5, z: -4 },
  headingDeg: 30,
  sizeM: 2,
};
const to: StandsAt = {
  foot: { x: 3, y: 1.5, z: -5 },
  headingDeg: 120,
  sizeM: 3,
};

/** Where `of` is, in the odometry (north, up, east), with its facing and
 *  scale. */
function seen(root: Group, group: Group) {
  root.updateWorldMatrix(true, false);
  const m = group.matrixWorld.clone().invert().multiply(root.matrixWorld);
  const at = new Vector3();
  const q = new Quaternion();
  const scale = new Vector3();
  m.decompose(at, q, scale);
  const ahead = new Vector3(1, 0, 0).applyQuaternion(q);
  return {
    at: at.toArray(),
    headingDeg: Math.atan2(ahead.z, ahead.x) / RAD,
    scale: scale.x,
  };
}

/** The item's drawing under `parent`, standing at `from`. */
function drawnUnder(parent: Group, group: Group): Group {
  const root = new Group();
  parent.add(root);
  group.updateWorldMatrix(true, false);
  parent.updateWorldMatrix(true, false);
  parent.matrixWorld
    .clone()
    .invert()
    .multiply(group.matrixWorld)
    .multiply(
      new Matrix4().compose(
        new Vector3(-from.foot.z, from.foot.y, from.foot.x),
        new Quaternion().setFromAxisAngle(
          new Vector3(0, 1, 0),
          -from.headingDeg * RAD,
        ),
        new Vector3(1, 1, 1),
      ),
    )
    .decompose(root.position, root.quaternion, root.scale);
  return root;
}

describe("an item in the hand", () => {
  // Why both: an item placed in this visit hangs in the odometry, one of an
  // earlier visit in the world, and a finger moves them alike.
  it.each(["the odometry", "the world"])(
    "is shown where it will be written, drawn in %s",
    (where) => {
      const { scene, group } = visit();
      const root = drawnUnder(where === "the world" ? scene : group, group);
      const held = createHeldItem();
      held.show(root, group, from, to);
      held.show(root, group, from, to);
      const now = seen(root, group);
      [5, 1.5, 3].forEach((v, i) => expect(now.at[i]).toBeCloseTo(v, 5));
      expect(now.headingDeg).toBeCloseTo(120, 5);
      expect(now.scale).toBeCloseTo(1.5, 5);
      held.release();
      const back = seen(root, group);
      [4, 0.5, 1].forEach((v, i) => expect(back.at[i]).toBeCloseTo(v, 5));
      expect(back.scale).toBeCloseTo(1, 5);
      expect(root.matrixAutoUpdate).toBe(true);
    },
  );

  // Why: an item this visit only turned is shifted under the finger as the
  // alignment eases; held against that, it would jump when let go.
  it("goes along with what moves its drawing meanwhile", () => {
    const { group } = visit();
    const root = drawnUnder(group, group);
    const held = createHeldItem();
    held.show(root, group, from, to);
    const before = seen(root, group).at;
    root.position.y += 0.25;
    held.show(root, group, from, to);
    expect(seen(root, group).at[1] - before[1]).toBeCloseTo(0.25 * 1.5, 5);
  });

  // Why: the new drawing of a model takes a moment. Until then the old one
  // must stand at the new place, and a second gesture must start from there.
  it("stays where it was left, and is taken on from there", () => {
    const { group } = visit();
    const root = drawnUnder(group, group);
    const held = createHeldItem();
    held.show(root, group, from, to);
    held.leave();
    held.release();
    expect(seen(root, group).at[0]).toBeCloseTo(5, 5);
    const next = { ...to, foot: { ...to.foot, x: 7 } };
    held.show(root, group, to, next);
    expect(seen(root, group).at[2]).toBeCloseTo(7, 5);
    held.release();
    expect(seen(root, group).at[2]).toBeCloseTo(3, 5);
  });

  // Why: an Undo or a settle while a finger holds the item moves the same
  // drawing. The finger goes on from its new place: held from where it was
  // left before, or not held at all, the item would jump.
  it.each([false, true])(
    "holds a drawing the page moved meanwhile (left before: %s)",
    (leftBefore) => {
      const { group } = visit();
      const root = drawnUnder(group, group);
      const held = createHeldItem();
      held.show(root, group, from, to);
      if (leftBefore) {
        held.leave();
        held.show(root, group, to, from);
      }
      root.position.y += 0.25;
      root.matrixAutoUpdate = true;
      const higher = { ...from, foot: { ...from.foot, y: 0.75 } };
      held.show(root, group, higher, to);
      expect(root.matrixAutoUpdate).toBe(false);
      const { at } = seen(root, group);
      [5, 1.5, 3].forEach((v, i) => expect(at[i]).toBeCloseTo(v, 5));
      held.release();
      expect(seen(root, group).at[1]).toBeCloseTo(0.75, 5);
    },
  );

  it("lets one drawing go when another takes its place", () => {
    const { group } = visit();
    const [old, fresh] = [drawnUnder(group, group), drawnUnder(group, group)];
    const held = createHeldItem();
    held.show(old, group, from, to);
    held.show(fresh, group, from, to);
    expect(old.matrixAutoUpdate).toBe(true);
    expect(seen(fresh, group).at[0]).toBeCloseTo(5, 5);
  });
});

describe("how far an item reaches", () => {
  const box = new Mesh(new BoxGeometry(2, 3, 0.1), new MeshBasicMaterial());

  // Why: a picture turned by 45 degrees must not get a wider ring.
  it("does not depend on the way it faces, and counts its scale", () => {
    const root = new Group();
    root.add(box);
    root.rotation.y = 0.8;
    root.scale.setScalar(2);
    const { halfWidthM, heightM } = shapeOf(root, 9);
    expect(halfWidthM).toBeCloseTo(2, 5);
    expect(heightM).toBeCloseTo(6, 5);
  });

  // Why: it is asked twice a second while an item is selected, and a model's
  // box is a walk over all of its vertices.
  it("walks a model's vertices once", () => {
    const geometry = new BoxGeometry(1, 1, 1);
    const walks = vi.spyOn(geometry, "computeBoundingBox");
    const root = new Group();
    root.add(new Mesh(geometry, new MeshBasicMaterial()));
    const first = shapeOf(root, 9);
    expect(shapeOf(root, 9)).toEqual(first);
    expect(walks).toHaveBeenCalledTimes(1);
  });

  it("is a guess from its size while nothing is drawn", () => {
    const guess = { halfWidthM: 1.5, heightM: 3, edgeM: 0, scale: 1 };
    expect(shapeOf(new Group(), 3)).toEqual(guess);
    expect(shapeOf(null, 3)).toEqual(guess);
  });

  // Why: the ground is where the drawing's lower edge meets it, and a shadow
  // painted on the ground is no part of what stands there.
  it("knows how far under its pose the drawing begins, without its shadow", () => {
    const root = new Group();
    root.position.set(3, 1, 2);
    const item = new Group();
    item.position.set(4, 2, 1);
    item.userData["objectId"] = "it";
    drawInherited(item, 2);
    const shadow = new Mesh(new BoxGeometry(5, 0.001, 1), box.material);
    shadow.position.y = -1.9;
    item.add(new Mesh(new BoxGeometry(2, 3, 0.1), box.material), shadow);
    root.add(item);
    expect(itemIn(root)).toBe(item);
    const { halfWidthM, heightM, edgeM, scale } = shapeOf(root, 9);
    expect(halfWidthM).toBeCloseTo(5, 5);
    expect(heightM).toBeCloseTo(6, 5);
    expect(edgeM).toBeCloseTo(-3, 5);
    expect(scale).toBe(2);
  });
});
