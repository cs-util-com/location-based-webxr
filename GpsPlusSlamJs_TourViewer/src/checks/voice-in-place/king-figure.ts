/**
 * The figure that stands for a speaker: a king of slotted card, a head that
 * turns, nods and tilts as recorded, on a body that stands upright.
 *
 * Sidecar: `king-figure.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import * as THREE from "three";
import { placeOf } from "../../theater/voice-sound";
import type { KingPictures, Pictures } from "./king-pictures";

/** The body's picture ends this far below the mouth: the feet. */
const MOUTH_ABOVE_FEET_M = 1.5;
/** The head's picture reaches this far below the mouth: the beard. */
const BEARD_M = 0.24;

export interface King {
  readonly object: THREE.Group;
  /** Where its voice speaks from, along its own +z. */
  readonly head: THREE.Group;
  /** As the phone was held: mouth at its place, face where it looked. */
  pose(phone: Pose): void;
  dispose(): void;
}

/**
 * Two cards slotted crosswise, its front towards +z: one with a front and a
 * back, one with the profile. The lower edge is `belowM` under the origin.
 */
function slotted(
  { front, back, side }: Pictures,
  belowM: number,
  nearer: boolean,
): THREE.Group {
  const group = new THREE.Group();
  const card = (picture: Pictures["front"], shown: THREE.Side) => {
    const shape = new THREE.PlaneGeometry(picture.widthM, picture.heightM);
    shape.translate(0, picture.heightM / 2 - belowM, 0);
    const mesh = new THREE.Mesh(
      shape,
      new THREE.MeshBasicMaterial({
        map: picture.texture,
        side: shown,
        // Cut out rather than faded: cards that cross have no order.
        alphaTest: 0.5,
        // The head lies in the plane of the body, and before it from both
        // sides.
        polygonOffset: nearer,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -40,
      }),
    );
    group.add(mesh);
    return mesh;
  };
  card(front, THREE.FrontSide);
  card(back, THREE.BackSide);
  // The picture's right edge comes to the front.
  card(side, THREE.DoubleSide).rotation.y = -Math.PI / 2;
  return group;
}

export function createKing(pictures: KingPictures): King {
  const object = new THREE.Group();
  const head = slotted(pictures.head, BEARD_M, true);
  head.name = "head";
  const body = slotted(pictures.body, MOUTH_ABOVE_FEET_M, false);
  body.name = "body";
  object.add(body, head);
  /** From a phone, which looks along -z, to a face, which looks along +z. */
  const about = new THREE.Quaternion(0, 1, 0, 0);
  return {
    object,
    head,
    pose(phone) {
      const { position, facing } = placeOf(phone);
      head.position.copy(position);
      head.quaternion.set(...phone.rotation).multiply(about);
      body.position.copy(position);
      body.rotation.y = Math.atan2(facing.x, facing.z);
    },
    dispose() {
      object.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mesh = o as THREE.Mesh<
          THREE.BufferGeometry,
          THREE.MeshBasicMaterial
        >;
        mesh.geometry.dispose();
        mesh.material.map?.dispose();
        mesh.material.dispose();
      });
    },
  };
}
