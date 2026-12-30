/**
 * The selected object's mark in the AR scene (polish round M3, B2): an
 * accent ring lying flat at the object's anchor - for a pin, the surface
 * point it stands on - as in the owner's chosen HUD prototype H1.
 *
 * @see selection-mark.ts.md
 */

import {
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  type Object3D,
} from "three";

/** The ring's name, how a test finds it under a preview's group. */
export const SELECTION_MARK_NAME = "selection-mark";

/** The page's route red (`--map-route`): the accent of the setup. */
const MARK_COLOUR = 0xcf4428;
/** Inner and outer radius in metres - about H1's halo (0.41 m), so the
 *  band still reads at 5-10 m (M3 review #7: 0.20-0.26 m was 1-3 px). */
const INNER_M = 0.3;
const OUTER_M = 0.4;

/** The object under a preview's `root` that stands at the item's pose. */
export function itemIn(root: Object3D): Object3D {
  let found: Object3D | null = null;
  root.traverse((node) => {
    if (node.userData["objectId"] !== undefined) found ??= node;
  });
  return found ?? root;
}

export interface SelectionMark {
  /** Ring the object of `root` (a preview's group), or take the ring away
   *  with null. It can run on every render: the ring follows the object, moved
   *  within its group or drawn in another one. */
  show(root: Object3D | null): void;
  /** Take the ring away and free its geometry and material. */
  dispose(): void;
}

export function createSelectionMark(): SelectionMark {
  const ring = new Mesh(
    new RingGeometry(INNER_M, OUTER_M, 48),
    new MeshBasicMaterial({
      color: MARK_COLOUR,
      side: DoubleSide,
      transparent: true,
      opacity: 0.9,
      // Drawn over the object: a photo's anchor is where it was taken, so
      // the ring cuts its plane, and with the depth test on the plane hid
      // half of it (M3 review #7).
      depthTest: false,
      depthWrite: false,
    }),
  );
  ring.name = SELECTION_MARK_NAME;
  // Flat on the surface: the ring geometry lies in XY.
  ring.rotation.x = -Math.PI / 2;
  // After the object, with the depth test off (the material above).
  ring.renderOrder = 2;
  // Never what a tap picks: the ring hangs in the preview's group, which a
  // tap is cast against, so a tap near the base would re-select instead
  // of letting go.
  ring.raycast = () => undefined;

  return {
    show(root) {
      const item = root === null ? null : itemIn(root);
      // A group without an object (a photo that failed to decode) has
      // nothing to ring.
      if (item === null || item === root || item.parent === null) {
        ring.removeFromParent();
        return;
      }
      ring.position.copy(item.position);
      if (ring.parent !== item.parent) item.parent.add(ring);
    },
    dispose() {
      ring.removeFromParent();
      ring.geometry.dispose();
      ring.material.dispose();
    },
  };
}
