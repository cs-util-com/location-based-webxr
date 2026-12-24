// The two figures: the warped-picture rig on a sheet painted in code. The
// squirrel has its own picture here; the king is the shared one.
import * as THREE from "three";

import { createRig } from "../theater-rig-b-warped-sprite/rig.js";
import { POSES, dieCut, inked, makeCanvas, paintKingSheet } from "../theater-rig-shared/king-sheet.js";
import { DEFAULT_PARAMS } from "../theater-rig-shared/pose-mapper.js";
import { talkFrame } from "../theater-flow-shared/fake-takes.js";
import { FIGURES } from "./performance.js";

const W = 640;
const H = 800;
const FUR = "#c9793a";
const DARK = "#a65c26";
const CREAM = "#f8e6c4";
const INK = "#2b2118";

function paintSquirrel(c, pose) {
  const mouth = { idle: 0, "talk-a": 0.45, "talk-b": 1, beckon: 0.2 }[pose];
  const x = 290;
  // The tail, a big curl behind the body.
  inked(c, DARK, (p) => {
    p.moveTo(x + 60, 730);
    p.bezierCurveTo(x + 260, 780, x + 350, 600, x + 290, 460);
    p.bezierCurveTo(x + 250, 370, x + 330, 330, x + 300, 270);
    p.bezierCurveTo(x + 260, 210, x + 130, 260, x + 130, 380);
    p.bezierCurveTo(x + 130, 480, x + 180, 560, x + 60, 610);
    p.closePath();
  });
  inked(c, FUR, (p) => {
    p.moveTo(x + 110, 690);
    p.bezierCurveTo(x + 250, 700, x + 280, 580, x + 230, 470);
    p.bezierCurveTo(x + 200, 390, x + 240, 340, x + 250, 300);
    p.bezierCurveTo(x + 170, 310, x + 170, 420, x + 200, 510);
    p.bezierCurveTo(x + 220, 600, x + 170, 640, x + 110, 640);
    p.closePath();
  }, 0);
  for (const s of [-1, 1]) inked(c, DARK, (p) => p.ellipse(x + s * 62, 764, 66, 28, 0, 0, 7));
  inked(c, FUR, (p) => p.ellipse(x, 600, 122, 162, 0, 0, 7));
  inked(c, CREAM, (p) => p.ellipse(x, 622, 76, 122, 0, 0, 7), 0);
  // Arms: they hold the nut, and one goes up with the voice.
  const lift = { idle: 0, "talk-a": 40, "talk-b": 74, beckon: 90 }[pose];
  const arm = (from, elbow, hand) => {
    for (const [width, colour] of [[54, INK], [40, FUR]]) {
      c.beginPath();
      c.moveTo(...from);
      c.quadraticCurveTo(...elbow, ...hand);
      c.lineWidth = width;
      c.lineCap = "round";
      c.strokeStyle = colour;
      c.stroke();
    }
  };
  inked(c, "#8a5a2c", (p) => p.ellipse(x + 8, 606, 40, 46, 0, 0, 7));
  inked(c, "#5f3b1b", (p) => p.ellipse(x + 8, 574, 48, 22, 0, 0, 7));
  arm([x + 92, 520], [x + 140, 620], [x + 46, 616]);
  arm([x - 92, 520], [x - 146, 620 - lift], [x - 40 - 0.9 * lift, 612 - 1.5 * lift]);
  // Ears with tufts, the head, the cheeks.
  for (const s of [-1, 1]) {
    inked(c, FUR, (p) => {
      p.moveTo(x + s * 50, 150);
      p.quadraticCurveTo(x + s * 70, 50, x + s * 136, 22);
      p.quadraticCurveTo(x + s * 164, 110, x + s * 140, 210);
      p.closePath();
    });
    inked(c, "#e7a184", (p) => p.ellipse(x + s * 112, 122, 16, 42, s * 0.25, 0, 7), 0);
  }
  inked(c, FUR, (p) => p.ellipse(x, 282, 178, 164, 0, 0, 7));
  inked(c, CREAM, (p) => {
    p.ellipse(x - 52, 344, 74, 66, 0, 0, 7);
    p.ellipse(x + 52, 344, 74, 66, 0, 0, 7);
  }, 0);
  for (const s of [-1, 1]) {
    inked(c, "#fff", (p) => p.ellipse(x + s * 72, 246, 40, 48, 0, 0, 7), 6);
    inked(c, INK, (p) => p.arc(x + s * 66, 252, 25, 0, 7), 0);
    inked(c, "#fff", (p) => p.arc(x + s * 66 + 9, 241, 9, 0, 7), 0);
    inked(c, DARK, (p) => p.ellipse(x + s * 76, 180, 34, 8, s * 0.2, 0, 7), 0);
  }
  if (mouth > 0.1) inked(c, "#5a1f22", (p) => p.ellipse(x, 372, 36, 8 + 26 * mouth, 0, 0, 7), 6);
  else {
    c.beginPath();
    c.arc(x, 340, 44, 0.5, Math.PI - 0.5);
    c.lineWidth = 7;
    c.strokeStyle = INK;
    c.stroke();
  }
  inked(c, "#fff", (p) => p.roundRect(x - 17, 358 - 6 * mouth, 34, 28, 5), 5);
  inked(c, INK, (p) => p.ellipse(x, 310, 24, 17, 0, 0, 7), 0);
}

function squirrelSheet() {
  const canvas = makeCanvas(W * POSES.length, H);
  const c = canvas.getContext("2d", { willReadFrequently: true });
  POSES.forEach((pose, i) => {
    c.save();
    c.beginPath();
    c.rect(i * W, 0, W, H);
    c.clip();
    c.translate(i * W, 0);
    paintSquirrel(c, pose);
    c.restore();
  });
  return {
    canvas,
    cells: POSES.map((_, i) => ({ x: i * W, y: 0, w: W, h: H })),
    poses: POSES,
    layout: { crownTop: 0.05, headCentre: 0.36, neck: 0.56 },
  };
}

/**
 * One figure, ready to be added to a scene.
 * @returns {{ object3d, headY: number, update(figure, level, dt, viewer) }}
 *   `figure` is what `figureAt` gives, `level` the voice, `headY` the head's
 *   height at the size 1
 */
export function createFigure(who) {
  const sheet = who === "squirrel" ? squirrelSheet() : paintKingSheet();
  const { sizeM } = FIGURES[who];
  const rig = createRig({ sheet, size: sizeM });
  const headY = sizeM * (1 - sheet.layout.headCentre);
  // The rig draws the idle picture only, so its front picture is exchanged
  // while the voice is loud; the rig sets its own again in every update.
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
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry((who === "squirrel" ? 0.32 : 0.17) * sizeM, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#1b0f0c", transparent: true, opacity: 0.4, depthWrite: false }),
  );
  shadow.position.y = 0.006;
  const object3d = new THREE.Group();
  object3d.add(rig.object3d, shadow);
  const head = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const look = new THREE.Euler(0, 0, 0, "YXZ");
  const params = { ...DEFAULT_PARAMS, viewer: new THREE.Vector3() };
  return {
    object3d,
    headY,
    update(figure, level, dt, viewer) {
      object3d.position.set(figure.x, figure.y, figure.z);
      object3d.scale.setScalar(figure.size);
      object3d.updateMatrixWorld();
      object3d.worldToLocal(params.viewer.copy(viewer));
      head.position.set(0, headY + figure.rise, 0);
      head.quaternion.setFromEuler(look.set(figure.pitch, figure.yaw, figure.roll));
      rig.update(head, dt, params);
      const frame = talkFrame(level);
      if (material.map === idle && talking[frame]) material.map = talking[frame];
    },
  };
}
