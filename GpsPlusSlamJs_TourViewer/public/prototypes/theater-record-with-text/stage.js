// The page's own stage: the drawn room with the figures of the play, for when
// there is no AR. Whoever is acted now stands behind the phone, so that figure
// is seen only once it has a take. Needs three.js from the network.
import * as THREE from "three";

import { createFigure } from "../theater-flow-shared/cast.js";
import { BENCH, mountRoom } from "../theater-flow-shared/fake-room.js";
import { CHARACTERS, LEVEL_HZ, createTake, takeStateAt } from "../theater-flow-shared/fake-takes.js";

const yawTo = (x, z, eye) => Math.atan2(x - eye.x, z - eye.z);
const EYE = { x: 0.15, z: 3 };
const PLACES = {
  king: { x: -0.5, y: 0, z: -1.2 },
  jester: { x: 0.35, y: 0, z: -0.8 },
  // The small one stands on the low wall.
  squirrel: { x: 1.15, y: BENCH.y, z: BENCH.z },
};
/** How far the phone looks down: heads are then below the band at the top, or
 *  leave room for a bubble above and the own line below them. */
const PITCH = { a: -0.12, b: -0.25 };
/** Nobody has recorded it yet. */
const PALE = 0.55;

const standing = (character) => {
  const { x, y, z } = PLACES[character];
  return {
    ...createTake({ character, lengthS: 1, motion: "lean", place: { x, y, z, yaw: yawTo(x, z, EYE) } }),
    lengthS: Infinity,
  };
};

/** Where the top of a figure of `character` that stands at `place` is seen, px. */
export function headOnScreen(camera, { x, y, z }, character) {
  const at = new THREE.Vector3(x, y + CHARACTERS[character].sizeM * 1.05, z);
  const isAhead = at.clone().applyMatrix4(camera.matrixWorldInverse).z < 0;
  if (!isAhead) return null;
  at.project(camera);
  return { x: ((at.x + 1) / 2) * innerWidth, y: ((1 - at.y) / 2) * innerHeight };
}

/**
 * `aim`: how far the phone looks down, as a variant of this page or in radians.
 * @param {{ mouthOf(who: string): number, isThere(who: string): boolean, isPale(who: string): boolean }} o
 *   asked before each picture
 * @returns {{ aim(v: "a" | "b" | number): void, headOf(who: string): { x: number, y: number } | null }}
 */
export function openStage({ mouthOf, isThere, isPale }) {
  const room = mountRoom();
  const figures = Object.keys(PLACES).map((who) => {
    const figure = createFigure(who);
    room.scene.add(figure.object3d);
    return { who, figure, take: standing(who) };
  });
  let seconds = 0;
  room.onFrame((dt) => {
    seconds += dt;
    figures.forEach(({ who, figure, take }, i) => {
      figure.object3d.visible = isThere(who);
      if (!figure.object3d.visible) return;
      // They do not sway together.
      const t = seconds + 3.7 * i;
      const levels = { [Math.floor(t * LEVEL_HZ)]: mouthOf(who) };
      figure.update(takeStateAt({ ...take, levels }, t), dt, room.camera.position);
      const opacity = isPale(who) ? PALE : 1;
      figure.object3d.children[0].traverse(({ material }) => {
        for (const one of material ? [material].flat() : []) Object.assign(one, { transparent: true, opacity });
      });
    });
  });
  return {
    aim: (v) => room.standAt({ ...EYE, yaw: 0 }, PITCH[v] ?? v),
    headOf: (who) => (isThere(who) ? headOnScreen(room.camera, PLACES[who], who) : null),
  };
}
