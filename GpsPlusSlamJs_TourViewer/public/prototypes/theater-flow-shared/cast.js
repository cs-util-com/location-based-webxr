// The figures that play takes back: the warped-picture rig on one sheet per
// character. The jester and the squirrel are quick stand-ins painted over the
// king's sheet, so that three characters can be told apart.
import * as THREE from "three";

import { createRig } from "../theater-rig-b-warped-sprite/rig.js";
import { CELL_H, CELL_W, dieCut, inked, makeCanvas, paintKingSheet } from "../theater-rig-shared/king-sheet.js";
import { DEFAULT_PARAMS } from "../theater-rig-shared/pose-mapper.js";
import { CHARACTERS, takeStateAt } from "./fake-takes.js";

const MOUTH = { idle: 0, "talk-a": 0.45, "talk-b": 1, beckon: 0.2 };
const MID = CELL_W / 2;
/** The king's head ends above this row; below it his body stays. */
const HEAD_ROWS = 324;
const FUR = "#c07a3e";

/** Paints the head's shape, then its face. */
function paintFace(c, skin, mouth) {
  inked(c, skin, (p) => p.ellipse(MID, 208, 104, 112, 0, 0, 7));
  for (const s of [-1, 1]) {
    inked(c, "#fff", (p) => p.ellipse(MID + s * 40, 190, 18, 22, 0, 0, 7), 4);
    inked(c, "#2b2118", (p) => p.arc(MID + s * 38, 193, 9, 0, 7), 0);
  }
  inked(c, "#7d3b2c", (p) => p.ellipse(MID, 226, 14, 11, 0, 0, 7), 4);
  inked(c, "#5a1f22", (p) => p.ellipse(MID, 266, 30, 5 + 20 * mouth, 0, 0, 7), 5);
}

const HEADS = {
  jester: {
    body: "hue-rotate(110deg)",
    paint(c, mouth) {
      paintFace(c, "#e9b98f", mouth);
      for (const [s, colour] of [[-1, "#2f8f6b"], [1, "#eeb63c"]]) {
        inked(c, colour, (p) => {
          p.moveTo(MID, 40);
          p.quadraticCurveTo(MID + s * 150, 20, MID + s * 170, 190);
          p.quadraticCurveTo(MID + s * 120, 120, MID + s * 104, 160);
          p.quadraticCurveTo(MID + s * 50, 130, MID, 134);
          p.closePath();
        });
        inked(c, "#fff3c4", (p) => p.arc(MID + s * 168, 200, 17, 0, 7), 5);
      }
    },
  },
  squirrel: {
    body: "sepia(1) saturate(2.2) hue-rotate(-14deg)",
    paint(c, mouth) {
      for (const s of [-1, 1]) inked(c, FUR, (p) => p.ellipse(MID + s * 66, 84, 28, 54, s * 0.3, 0, 7));
      paintFace(c, FUR, mouth);
      // The tail, behind everything painted so far.
      c.globalCompositeOperation = "destination-over";
      inked(c, FUR, (p) => p.ellipse(MID + 164, 640, 72, 250, 0.1, 0, 7));
    },
  },
};

function paintSheet(character) {
  const king = paintKingSheet();
  const head = HEADS[character];
  if (!head) return king;
  const canvas = makeCanvas(king.canvas.width, king.canvas.height);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  c.filter = head.body;
  c.drawImage(king.canvas, 0, 0);
  c.filter = "none";
  c.clearRect(0, 0, canvas.width, HEAD_ROWS);
  king.poses.forEach((pose, i) => {
    c.save();
    c.beginPath();
    c.rect(i * CELL_W, 0, CELL_W, CELL_H);
    c.clip();
    c.translate(i * CELL_W, 0);
    head.paint(c, MOUTH[pose]);
    c.restore();
  });
  return { ...king, canvas };
}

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
