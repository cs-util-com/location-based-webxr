// The whole king as ONE picture on a small warp grid. The picture always
// stands square to the viewer, so it is never seen as a thin card; where he
// looks is drawn into it by the warp: he narrows a little, leans and slides
// his features towards the side he looks to, and shows a back picture once
// he looks away. The numbers and what they cost are in NOTES.md.
import * as THREE from "three";

import { dieCut, makeCanvas } from "../theater-rig-shared/king-sheet.js";
import { createPoseMapper } from "../theater-rig-shared/pose-mapper.js";

const COLS = 24;
const ROWS = 40;
const RAD = Math.PI / 180;

/** The look's strength at a quarter turn; body and head apart. */
const LOOK = Object.freeze({
  /** How much narrower: a real card would be gone (1). */
  squash: { body: 0.24, head: 0.08 },
  /** Lean of the picture towards the side he looks to, part of the height. */
  skew: 0.035,
  /** How far the head is carried on over the shoulders, part of the height. */
  reach: 0.015,
  /** Features against the outline, part of the half width. Above 0.5 the
   *  picture would fold over itself. */
  slide: { body: 0.2, head: 0.34 },
});
/** A nod towards the viewer, per radian: how much the head shortens, and how
 *  far the face slides down in it (parts of the head's height). */
const NOD = Object.freeze({ squash: 0.42, slide: 0.42, bodySquash: 0.15 });
/** The head bends off the body from here up to the neck, part of a cell. */
const BEND_BELOW_NECK = 0.06;
/** He gets narrower by this many times what the bob makes him taller. */
const BOB_NARROWS = 2;
/** He shows his back past the first angle and his face again below the
 *  second, so a glance along the border does not flicker. */
const AWAY_DEG = Object.freeze({ on: 110, off: 95 });

const mix = (a, b, w) => a + (b - a) * w;
const smoothstep = (x) => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/** Calls `visit(y, x0, x1)` for each opaque run (x1 excluded) of each row. */
function eachRun({ data, width, height }, visit) {
  for (let y = 0; y < height; y++) {
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const solid = x < width && data[(y * width + x) * 4 + 3] > 127;
      if (solid && start < 0) start = x;
      if (!solid && start >= 0) {
        visit(y, start, x);
        start = -1;
      }
    }
  }
}

/** The pixel of `list` (offsets into `data`) whose brightness is the middle
 *  one of its neighbours' up to `reach` away. */
function middlePixel(data, list, at, reach) {
  const light = (o) => data[o] * 0.3 + data[o + 1] * 0.6 + data[o + 2] * 0.1;
  const near = list.slice(Math.max(0, at - reach), at + reach + 1);
  near.sort((a, b) => light(a) - light(b));
  return near[near.length >> 1];
}

/**
 * The figure from behind, made from its front: what wraps round the outline
 * (hair, crown, robe) is carried on across the inside, which takes the face
 * and the clothes' front away. Works on any figure of a sheet.
 */
function paintBack(source, cell) {
  const canvas = makeCanvas(cell.w, cell.h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, cell.x, cell.y, cell.w, cell.h, 0, 0, cell.w, cell.h);
  const picture = ctx.getImageData(0, 0, cell.w, cell.h);
  const from = picture.data.slice();
  const ink = Math.round(cell.h * 0.009);
  const deep = Math.round(cell.h * 0.018);
  const runs = [];
  eachRun(picture, (y, x0, x1) => {
    if (x1 - x0 > 2 * deep) runs.push({ y, x0, x1 });
  });
  // The colour just inside the outline, but not that of an ink line or a cuff
  // that only a few rows have: it would become a stripe across the back.
  const reach = Math.round(cell.h * 0.055);
  const lefts = runs.map(({ y, x0 }) => (y * cell.w + x0 + deep) * 4);
  const rights = runs.map(({ y, x1 }) => (y * cell.w + x1 - 1 - deep) * 4);
  runs.forEach(({ y, x0, x1 }, i) => {
    const a = middlePixel(from, lefts, i, reach);
    const b = middlePixel(from, rights, i, reach);
    for (let x = x0 + ink; x < x1 - ink; x++) {
      const k = (x - x0) / (x1 - x0);
      for (let c = 0; c < 3; c++) {
        picture.data[(y * cell.w + x) * 4 + c] = mix(from[a + c], from[b + c], k);
      }
    }
  });
  ctx.putImageData(picture, 0, 0);
  return canvas;
}

/** Each row's outline as `{ mid, half }`, px from the cell's middle, with the
 *  rows near it taken in: a crown's points are one shape to the warp. */
function outline(source, cell) {
  const ctx = makeCanvas(cell.w, cell.h).getContext("2d", { willReadFrequently: true });
  ctx.drawImage(source, cell.x, cell.y, cell.w, cell.h, 0, 0, cell.w, cell.h);
  const rows = Array.from({ length: cell.h }, () => [cell.w, 0]);
  eachRun(ctx.getImageData(0, 0, cell.w, cell.h), (y, x0, x1) => {
    rows[y] = [Math.min(rows[y][0], x0), Math.max(rows[y][1], x1)];
  });
  const reach = cell.h * 0.045;
  return (y) => {
    const near = rows.slice(Math.max(0, Math.round(y - reach)), Math.max(1, Math.round(y + reach)));
    const l = Math.min(...near.map((row) => row[0]));
    const r = Math.max(...near.map((row) => row[1]));
    return r > l ? { mid: (l + r - cell.w) / 2, half: (r - l) / 2 } : { mid: 0, half: 0 };
  };
}

export function createRig({ sheet, size }) {
  const cell = sheet.cells[0];
  const perPx = size / cell.h;
  const cut = dieCut(sheet.canvas, cell);
  const texture = (picture) => {
    const map = new THREE.CanvasTexture(picture);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    return map;
  };
  const front = texture(cut.front);
  const back = texture(
    dieCut(paintBack(sheet.canvas, cell), { x: 0, y: 0, w: cell.w, h: cell.h }).front,
  );
  const geometry = new THREE.PlaneGeometry(
    cut.front.width * perPx,
    cut.front.height * perPx,
    COLS,
    ROWS,
  );
  geometry.translate(0, (cut.front.height / 2 - cut.pad) * perPx, 0);
  const place = geometry.attributes.position;

  // What the warp needs of each grid point, once.
  const neckY = size * (1 - sheet.layout.neck);
  const crownY = size * (1 - sheet.layout.crownTop);
  const rowAt = outline(sheet.canvas, cell);
  const points = Array.from({ length: place.count }, (_, i) => {
    const x = place.getX(i);
    const y = place.getY(i);
    const { mid, half } = rowAt(cell.h - y / perPx);
    const across = half > 0 ? (x - mid * perPx) / (half * perPx) : 1;
    const up = ((y - neckY) / (crownY - neckY)) * 2 - 1;
    return {
      x,
      y,
      half: half * perPx,
      // 1 on the head, 0 on the body, a soft bend between.
      head: smoothstep((y - neckY) / (BEND_BELOW_NECK * size) + 1),
      // 1 in the middle of the row, 0 on the outline: the outline holds.
      inside: Math.max(0, 1 - across * across),
      insideHead: Math.max(0, 1 - up * up),
    };
  });

  const material = new THREE.MeshBasicMaterial({
    map: front,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const object3d = new THREE.Group();
  object3d.add(mesh);
  const mapper = createPoseMapper({ size, headY: size * (1 - sheet.layout.headCentre) });
  let away = false;

  return {
    object3d,
    update(headPose, dt, params) {
      const m = mapper.update(headPose, dt, params);
      const toViewer = Math.atan2(params.viewer.x, params.viewer.z);
      mesh.rotation.y = toViewer;
      object3d.position.y = m.lift;

      // Against the viewer: 0 looks at him, + looks to the picture's right.
      const headTurn = m.headYaw - toViewer - Math.PI;
      const bodyTurn = m.bodyYaw - toViewer - Math.PI;
      const headSide = Math.sin(headTurn);
      const headFace = Math.cos(headTurn);
      const bodySide = Math.sin(bodyTurn);
      const bodyFace = Math.cos(bodyTurn);
      away = headFace < Math.cos((away ? AWAY_DEG.off : AWAY_DEG.on) * RAD);
      material.map = away ? back : front;
      // Seen from behind, the outline is the other way round.
      const mirror = away ? -1 : 1;

      // A nod or a lean is a turn in the picture as far as it happens across
      // the viewer's line of sight, and a squash as far as it happens along.
      const headTilt = m.headPitch * headSide - m.headRoll * headFace;
      const bodyTilt = m.bodyPitch * bodySide - m.bodyRoll * bodyFace;
      const towards = -m.headPitch * headFace - m.headRoll * headSide;
      const headTall = 1 + NOD.squash * m.headPitch * Math.abs(headFace);
      const tall = (1 + m.bob / size) * (1 + NOD.bodySquash * m.bodyPitch * Math.abs(bodyFace));
      const wide = 1 - (BOB_NARROWS * m.bob) / size;
      const sinBody = Math.sin(bodyTilt);
      const cosBody = Math.cos(bodyTilt);

      points.forEach((p, i) => {
        const side = mix(bodySide, headSide, p.head);
        const slide = mix(LOOK.slide.body, LOOK.slide.head, p.head);
        const squash = mix(LOOK.squash.body, LOOK.squash.head, p.head);
        let x = mirror * p.x + slide * side * p.half * p.inside;
        x *= (1 - squash * Math.abs(side)) * wide;
        let y = p.y - neckY;
        if (y > 0) {
          y -= NOD.slide * towards * (crownY - neckY) * p.inside * p.insideHead;
          y *= headTall;
        }
        // The head turns about the neck, the whole figure about its feet.
        const tilt = (headTilt - bodyTilt) * p.head;
        const bentX = x * Math.cos(tilt) - y * Math.sin(tilt);
        const bentY = x * Math.sin(tilt) + y * Math.cos(tilt);
        x = bentX + LOOK.skew * bodySide * p.y + LOOK.reach * size * headSide * p.head;
        y = (bentY + neckY + m.headLag * p.head) * tall;
        place.setXY(i, x * cosBody - y * sinBody, x * sinBody + y * cosBody);
      });
      place.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      front.dispose();
      back.dispose();
    },
  };
}
