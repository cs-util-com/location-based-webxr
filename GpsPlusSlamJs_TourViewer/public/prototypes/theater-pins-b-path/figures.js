// The two figures and the squirrel's ghosts: the warped-picture rig of the
// other theater pages, with a squirrel painted for this page.
import * as THREE from "three";

import { createRig } from "../theater-rig-b-warped-sprite/rig.js";
import { dieCut, inked, makeCanvas, paintKingSheet, POSES } from "../theater-rig-shared/king-sheet.js";
import { DEFAULT_PARAMS } from "../theater-rig-shared/pose-mapper.js";

/** Heights, metres. The squirrel is a large one, so that a thumb can hold it. */
export const SIZES = Object.freeze({ squirrel: 0.46, king: 1.6 });

const W = 760;
const H = 1024;
const X = W / 2;
const LAYOUT = Object.freeze({ crownTop: 0.03, headCentre: 0.29, chin: 0.45, neck: 0.47, shoulders: 0.49 });
const FUR = "#c4783a";
const DARK = "#98531f";
const CREAM = "#f6dfb8";
const INK = "#2b2118";

/** The squirrel from the front, `mouth` 0 to 1, one paw up while it talks. */
function paintSquirrel(c, mouth, wave) {
  const oval = (fill, x, y, rx, ry, turn = 0, line = 9) =>
    inked(c, fill, (p) => p.ellipse(x, y, rx, ry, turn, 0, 7), line);
  // The tail: one bushy curl behind it, over its head.
  inked(c, DARK, (p) => {
    p.moveTo(X + 60, 960);
    p.bezierCurveTo(X + 330, 1010, X + 380, 720, X + 300, 560);
    p.bezierCurveTo(X + 250, 460, X + 330, 400, X + 340, 330);
    p.bezierCurveTo(X + 350, 210, X + 190, 190, X + 170, 330);
    p.bezierCurveTo(X + 130, 560, X + 160, 700, X + 60, 760);
    p.closePath();
  });
  inked(c, FUR, (p) => {
    p.moveTo(X + 110, 910);
    p.bezierCurveTo(X + 300, 920, X + 310, 720, X + 240, 570);
    p.bezierCurveTo(X + 200, 470, X + 280, 390, X + 285, 330);
    p.bezierCurveTo(X + 270, 520, X + 230, 760, X + 110, 910);
  }, 0);
  // Feet, body, belly, paws.
  for (const s of [-1, 1]) oval(DARK, X + s * 82, 975, 78, 34);
  oval(FUR, X, 745, 158, 232);
  oval(CREAM, X, 775, 100, 178, 0, 6);
  oval(FUR, X - 128, 660 - wave * 60, 40, 92, 0.7 + wave * 0.9);
  oval(FUR, X + 128, 660, 40, 92, -0.7);
  // The head: ears with tufts, cheeks, a small face with large eyes.
  for (const s of [-1, 1]) {
    inked(c, DARK, (p) => {
      p.moveTo(X + s * 70, 150);
      p.quadraticCurveTo(X + s * 110, 60, X + s * 150, 36);
      p.quadraticCurveTo(X + s * 190, 110, X + s * 168, 210);
      p.closePath();
    }, 9);
  }
  oval(FUR, X, 300, 206, 176);
  for (const s of [-1, 1]) oval(CREAM, X + s * 62, 366, 88, 72, s * 0.2, 0);
  for (const s of [-1, 1]) {
    oval("#fff", X + s * 84, 262, 42, 50, 0, 7);
    oval(INK, X + s * 78, 270, 25, 32, 0, 0);
    oval("#fff", X + s * 78 + 9, 256, 9, 11, 0, 0);
  }
  oval(INK, X, 335, 25, 17, 0, 0);
  oval("#6d2327", X, 402 + 8 * mouth, 38, 7 + 27 * mouth, 0, 7);
  inked(c, "#fffaf0", (p) => p.roundRect(X - 17, 393, 34, 26, 5), 5);
}

function paintSquirrelSheet() {
  const canvas = makeCanvas(W * POSES.length, H);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  const mouth = { idle: 0, "talk-a": 0.5, "talk-b": 1, beckon: 0.2 };
  POSES.forEach((pose, i) => {
    c.save();
    c.translate(i * W, 0);
    paintSquirrel(c, mouth[pose], { "talk-a": 0.4, "talk-b": 1 }[pose] ?? 0);
    c.restore();
  });
  const cells = POSES.map((_, i) => ({ x: i * W, y: 0, w: W, h: H }));
  return { canvas, cells, poses: POSES, layout: LAYOUT };
}

const sheets = new Map();
const PAINT = { king: paintKingSheet, squirrel: paintSquirrelSheet };
function sheetOf(who) {
  if (!sheets.has(who)) sheets.set(who, PAINT[who]());
  return sheets.get(who);
}

/**
 * One figure, or with `ghost` a see-through one that stands for a pin.
 * @returns {{ object3d, show(pose, loud, dt, viewer, groundY) }} `pose` as the
 *   motion module gives it; `groundY` is where its shadow falls
 */
export function createFigure(who, { ghost = false } = {}) {
  const sheet = sheetOf(who);
  const size = SIZES[who];
  const rig = createRig({ sheet, size });
  const { material } = rig.object3d.children[0];
  const idle = material.map;
  // The rig draws the idle picture only; while the voice is loud its front
  // picture is exchanged after each update, as the shared cast does.
  const talking = ghost
    ? []
    : ["talk-a", "talk-b"].map((pose) => {
        const map = new THREE.CanvasTexture(dieCut(sheet.canvas, sheet.cells[POSES.indexOf(pose)]).front);
        map.colorSpace = THREE.SRGBColorSpace;
        return map;
      });
  if (ghost) {
    Object.assign(material, { transparent: true, opacity: 0.62, alphaTest: 0.1, depthWrite: false });
    // Brighter than paint: a figure of light, not a darker squirrel.
    material.color.setRGB(1.7, 1.55, 1.15);
  }
  const body = new THREE.Group();
  body.add(rig.object3d);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.3 * size, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#120c08", transparent: true, opacity: ghost ? 0.18 : 0.42, depthWrite: false }),
  );
  const object3d = new THREE.Group();
  object3d.add(body, shadow);
  const head = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const turn = new THREE.Euler();
  const params = { ...DEFAULT_PARAMS, followRate: 7, viewer: new THREE.Vector3() };
  return {
    object3d,
    material,
    show(pose, loud, dt, viewer, groundY) {
      body.position.set(pose.x, pose.y, pose.z);
      body.scale.setScalar(pose.size ?? 1);
      body.updateMatrixWorld();
      body.worldToLocal(params.viewer.copy(viewer));
      head.position.set(0, size * (1 - sheet.layout.headCentre) + pose.rise, 0);
      head.quaternion.setFromEuler(turn.set(pose.pitch, pose.yaw, pose.roll, "YXZ"));
      rig.update(head, dt, params);
      if (material.map === idle && loud >= 0.15 && talking.length) material.map = talking[loud < 0.6 ? 0 : 1];
      shadow.position.set(pose.x, groundY + 0.006, pose.z);
      const high = Math.max(0, pose.y - groundY + pose.rise);
      shadow.scale.setScalar((pose.size ?? 1) / (1 + 1.2 * high));
    },
  };
}
