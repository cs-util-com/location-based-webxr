// The figures that play takes back: the warped-picture rig on one sheet per
// character.
import * as THREE from "three";

import { createRig } from "../theater-rig-b-warped-sprite/rig.js";
import { dieCut } from "../theater-rig-shared/king-sheet.js";
import { DEFAULT_PARAMS } from "../theater-rig-shared/pose-mapper.js";
import { CHARACTERS, takeStateAt } from "./fake-takes.js";
import { paintSheet } from "./sheets.js";

/** One figure. The rig draws the idle picture only, so while the voice is
 *  loud its front picture is exchanged for the talking one after each update;
 *  both are cut to the same size, and the rig sets its own again every time. */
export function createFigure(character) {
  const sheet = paintSheet(character);
  const size = CHARACTERS[character].sizeM;
  const rig = createRig({ sheet, size });
  const { material } = rig.object3d.children[0];
  const idle = material.map;
  const talking = Object.fromEntries(
    ["talk-a", "talk-b"].map((pose) => {
      const map = new THREE.CanvasTexture(dieCut(sheet.canvas, sheet.cells[sheet.poses.indexOf(pose)]).front);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      return [pose, map];
    }),
  );
  const object3d = new THREE.Group();
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.17 * size, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#1e1814", transparent: true, opacity: 0.25, depthWrite: false }),
  );
  shadow.position.y = 0.006;
  object3d.add(rig.object3d, shadow);
  const params = { ...DEFAULT_PARAMS, viewer: new THREE.Vector3() };
  return {
    object3d,
    update({ head, place, frame }, dt, viewer) {
      object3d.position.set(place.x, place.y, place.z);
      object3d.rotation.y = place.yaw;
      object3d.updateMatrixWorld();
      object3d.worldToLocal(params.viewer.copy(viewer));
      rig.update(head, dt, params);
      if (material.map === idle && talking[frame]) material.map = talking[frame];
    },
  };
}

/**
 * The figures of a scene, made once per character and used again.
 * @returns {{ prepare(characters: string[]): void,
 *   show(takes: object[], timeS: number, dt: number, viewer: Vector3): void }}
 *   `prepare` makes figures ahead, since making one takes long enough to
 *   stutter; `show` draws exactly `takes` at the scene's time, seen from
 *   `viewer`, and hides the rest.
 */
export function createCast(scene) {
  const pool = [];
  function figureFor(character, busy) {
    let slot = pool.find((s) => s.character === character && !busy.has(s));
    if (!slot) {
      slot = { character, figure: createFigure(character) };
      slot.figure.object3d.visible = false;
      scene.add(slot.figure.object3d);
      pool.push(slot);
    }
    busy.add(slot);
    return slot.figure;
  }
  return {
    prepare(characters) {
      const busy = new Set();
      for (const character of characters) figureFor(character, busy);
    },
    show(takes, timeS, dt, viewer) {
      // The room keeps these out of the way of the one it watches.
      scene.userData.takes = takes;
      const busy = new Set();
      for (const take of takes) figureFor(take.character, busy).update(takeStateAt(take, timeS), dt, viewer);
      for (const slot of pool) slot.figure.object3d.visible = busy.has(slot);
    },
  };
}
