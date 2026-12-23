// Rig C: today's one flat picture, cut into a head and a body at the neck its
// silhouette shows, and played as two thick pieces of card. NOTES.md says how
// a figure without side or back pictures shows where it looks.
import * as THREE from "three";

import { dieCut, makeCanvas } from "../theater-rig-shared/king-sheet.js";
import { createPoseMapper } from "../theater-rig-shared/pose-mapper.js";

const RAD = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

/** All lengths are parts of the figure's height. */
const THICK = 0.022;
const LAYERS = 10;
/** The head sits this far before the neck, so that from the side it leads. */
const REACH = 0.042;
/** How far a nod of one radian slides the head along the neck. */
const NOD_SLIDE = 0.1;
/** The neck ends this far up behind the head, so a nod opens no gap. */
const NECK_UP = 0.06;
/** The head is drawn this much nearer to the viewer than the body. */
const NEARER = 0.14;
/** How dark the side turned away from where the figure looks gets. */
const SHADE = 0.42;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The opaque runs `[from, to)` of row `y`. */
function runsOf({ width, data }, y) {
  const runs = [];
  let from = -1;
  for (let x = 0; x <= width; x++) {
    const solid = x < width && data[(y * width + x) * 4 + 3] > 127;
    if (solid && from < 0) from = x;
    if (!solid && from >= 0) {
      runs.push([from, x]);
      from = -1;
    }
  }
  return runs;
}

/**
 * Where a figure's silhouette is cut into head and body: the row that is
 * narrow against the widest row above AND below it, between 12 % and 50 % of
 * the figure's height. Only the run in the head's column counts, so a hand
 * beside the head changes nothing while it stays below the top 12 %. A hand
 * that reaches higher pulls the column towards itself, and the cut is then
 * wrong or not found.
 * @param {{ width: number, height: number, data: ArrayLike<number> }} image RGBA
 * @returns {{ row: number, left: number, right: number, found: boolean }} px;
 *   without a neck `found` is false and the cut is at a third of the figure
 */
export function findNeck(image) {
  const rows = Array.from({ length: image.height }, (_, y) => runsOf(image, y));
  const top = rows.findIndex((r) => r.length > 0);
  if (top < 0) return { row: 0, left: 0, right: 0, found: false };
  const bottom = rows.findLastIndex((r) => r.length > 0) + 1;
  const tall = bottom - top;
  const at = (part) => Math.min(bottom - 1, top + Math.round(part * tall));

  // The head's column: the middle of all that is opaque in the top 12 %.
  let sum = 0;
  let count = 0;
  for (const [from, to] of rows.slice(top, at(0.12)).flat()) {
    sum += ((from + to) / 2) * (to - from);
    count += to - from;
  }
  const column = count > 0 ? sum / count : image.width / 2;
  const spans = rows.map((r) => r.find(([from, to]) => from <= column && column < to) ?? null);
  const width = (y) => (spans[y] ? spans[y][1] - spans[y][0] : 0);

  const end = at(0.5);
  const widestBelow = new Array(end + 1).fill(0);
  for (let y = end - 1; y >= top; y--) widestBelow[y] = Math.max(widestBelow[y + 1], width(y));
  let above = 0;
  let best = 1;
  let neck = [];
  for (let y = top; y < end; y++) {
    above = Math.max(above, width(y));
    if (y < at(0.12) || width(y) === 0) continue;
    const pinch = width(y) / Math.min(above, widestBelow[y]);
    if (pinch < best - 1e-9) {
      best = pinch;
      neck = [];
    }
    if (pinch <= best + 1e-9) neck.push(y);
  }
  const found = best < 0.85;
  // High on the neck: what the head keeps of it swings out beside the body's.
  // Not at its very top, where the tip of a chin or a beard still hangs.
  const row = found ? neck[Math.floor(neck.length * 0.35)] : at(1 / 3);
  const [left, right] = spans[row] ?? [column, column];
  return { row, left, right, found };
}

/** Where the card stands (degrees against the viewer) for where the figure
 *  looks: it dwells on angles a flat picture survives and hurries past its
 *  edge, a little after the exact side so that the side shows the face. */
const TURNS = [[0, 0], [60, 32], [104, 42], [122, 138], [180, 180]];

/** The turn a card is drawn with, for the figure's turn `phi` against the
 *  viewer (0 looks at the viewer, half a turn looks away), radians. */
export function shownTurn(phi) {
  const d = Math.min(180, Math.abs(phi) / RAD);
  const i = TURNS.findIndex(([to], n) => n > 0 && d <= to);
  const [[x0, y0], [x1, y1]] = [TURNS[i - 1], TURNS[i]];
  return Math.sign(phi) * (y0 + ((d - x0) / (x1 - x0)) * (y1 - y0)) * RAD;
}

const alike = (p, q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) < 40;

/** Each row's colour as the middle one, by brightness, of the rows around it:
 *  a few rows of ink go, and the edge between two colours stays. */
function calm(colours, reach) {
  const light = (c) => c[0] + c[1] + c[2];
  return colours.map((_, y) => {
    const near = colours.slice(Math.max(0, y - reach), y + reach + 1).filter(Boolean);
    return near.sort((a, b) => light(a) - light(b))[near.length >> 1] ?? null;
  });
}

/** One colour per row: what lies between two rows of the same colour less than
 *  `gap` apart (a hand before a robe) takes that colour, while a collar or
 *  shoes at an end stay. A row without a colour takes the last. */
function bridge(colours, gap) {
  const out = [...colours];
  for (let y = 0; y < out.length; y++) {
    if (!out[y]) continue;
    let end = Math.min(out.length - 1, y + gap);
    while (end > y && !(out[end] && alike(out[y], out[end]))) end--;
    if (end > y) {
      out.fill(out[y], y, end);
      y = end - 1;
    }
  }
  let last = out.find(Boolean);
  return out.map((c) => (last = c ?? last));
}

/**
 * The back of a picture that has only a front, already mirrored: every row
 * between its outlines takes the colours just inside them, so hair stays
 * hair, a robe stays a robe, and the face is gone. `inset` is how far inside
 * that is, px: more than an ink line is wide.
 */
export function backOf(image, inset = Math.max(2, Math.round(image.width / 40))) {
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const rows = Array.from({ length: height }, (_, y) => runsOf(image, y));
  const sample = (x, y) => data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3);
  const r = inset >> 1;
  // On a line of ink the colour changes within a line's width, one way or the
  // other; so the first even place inside the outline gives the colour.
  const isEven = (x, y) =>
    [[-r, 0], [r, 0], [0, -r], [0, r]].every(([dx, dy]) => {
      const [u, v] = [x + dx, Math.min(height - 1, Math.max(0, y + dy))];
      return u >= 0 && u < width && alike(sample(x, y), sample(u, v));
    });
  const colourIn = (run, y, step) => {
    if (!run) return null;
    const middle = (run[0] + run[1]) >> 1;
    const start = step > 0 ? Math.min(run[0] + inset, middle) : Math.max(run[1] - 1 - inset, middle);
    for (let x = start; Math.abs(x - start) < 4 * inset && x >= run[0] && x < run[1]; x += step) {
      if (isEven(x, y)) return sample(x, y);
    }
    return null;
  };
  const settle = (colours) => bridge(calm(colours, 2 * inset), 10 * inset);
  const lefts = settle(rows.map((row, y) => colourIn(row[0], y, 1)));
  const rights = settle(rows.map((row, y) => colourIn(row.at(-1), y, -1)));
  for (let y = 0; y < height; y++) {
    const at = (x) => (y * width + x) * 4;
    for (let x = 0; x < width; x++) {
      out.set(data.subarray(at(x), at(x) + 4), at(width - 1 - x));
    }
    if (!rows[y].length || !lefts[y] || !rights[y]) continue;
    const a = rows[y][0][0] + inset;
    const b = Math.max(a + 1, rows[y].at(-1)[1] - 1 - inset);
    for (const [from, to] of rows[y]) {
      // The outline itself stays, so that the back is as inked as the front.
      for (let x = from + (inset >> 1); x < to - (inset >> 1); x++) {
        const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
        for (let c = 0; c < 3; c++) {
          out[at(width - 1 - x) + c] = (1 - k) * lefts[y][c] + k * rights[y][c];
        }
      }
    }
  }
  return { width, height, data: out };
}

/** The head's, the body's and the neck's own pictures; the neck is the row of
 *  the cut, drawn out. */
function split(sheet, cell) {
  const image = sheet.canvas.getContext("2d").getImageData(cell.x, cell.y, cell.w, cell.h);
  const neck = findNeck(image);
  const head = makeCanvas(cell.w, neck.row);
  head.getContext("2d").drawImage(sheet.canvas, -cell.x, -cell.y);
  const body = makeCanvas(cell.w, cell.h - neck.row);
  body.getContext("2d").drawImage(sheet.canvas, -cell.x, -cell.y - neck.row);
  const throat = makeCanvas(neck.right - neck.left, NECK_UP * cell.h);
  const from = [cell.x + neck.left, cell.y + neck.row, throat.width, 1];
  throat.getContext("2d").drawImage(sheet.canvas, ...from, 0, 0, throat.width, throat.height);
  return { neck, head, body, throat };
}

/** A thick piece of card that shows `picture` in front and its back behind.
 *  The picture's point (x, y) px is the piece's origin; it looks along -Z.
 *  At its `joins` (top, bottom, sides) the piece has no white rim, since there
 *  the figure goes on in the next piece. */
function makeCard(picture, { x, y, inset, joins }, perPx, size) {
  const group = new THREE.Group();
  const owned = [];
  const plane = (canvas, pad, mirrored, short = 0) => {
    const ctx = canvas.getContext("2d");
    const off = pad + short;
    if (joins.includes("top")) ctx.clearRect(0, 0, canvas.width, off);
    if (joins.includes("bottom")) ctx.clearRect(0, canvas.height - off, canvas.width, off);
    if (joins.includes("sides")) {
      ctx.clearRect(0, 0, pad, canvas.height);
      ctx.clearRect(canvas.width - pad, 0, pad, canvas.height);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const geometry = new THREE.PlaneGeometry(canvas.width * perPx, canvas.height * perPx);
    const dx = (canvas.width / 2 - pad - x) * perPx;
    geometry.translate(mirrored ? -dx : dx, (y + pad - canvas.height / 2) * perPx, 0);
    const material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5, alphaToCoverage: true });
    owned.push(map, geometry, material);
    return { geometry, material };
  };
  const add = ({ geometry, material }, z, turn) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = z * size;
    mesh.rotation.y = turn;
    group.add(mesh);
  };
  const cut = dieCut(picture, { x: 0, y: 0, w: picture.width, h: picture.height });
  const image = picture.getContext("2d").getImageData(0, 0, picture.width, picture.height);
  const { data, width, height } = backOf(image, inset);
  const behind = makeCanvas(width, height);
  behind.getContext("2d").putImageData(new ImageData(data, width, height), 0, 0);

  const front = plane(cut.front, cut.pad, false);
  const back = plane(dieCut(behind, { x: 0, y: 0, w: width, h: height }).front, cut.pad, true);
  add(front, -THICK / 2, Math.PI);
  add(back, THICK / 2, 0);
  // A little shorter at a join, or a line of bare card shows across the neck.
  const core = plane(cut.back, cut.pad, true, 8);
  core.material.side = THREE.DoubleSide;
  // Soft edges would let the ground through between the layers.
  core.material.alphaToCoverage = false;
  core.material.alphaTest = 0.9;
  for (let i = 1; i < LAYERS; i++) add(core, (i / LAYERS - 0.5) * THICK, 0);

  // Exactly edge-on every plane is gone; this strip inside the card is not.
  let top = 0;
  while (top < height - 1 && runsOf(image, top).length === 0) top++;
  const tall = (height - top) * 0.94;
  const spine = {
    geometry: new THREE.BoxGeometry(0.004 * size, tall * perPx, THICK * size * 0.7),
    material: new THREE.MeshBasicMaterial({ color: "#a98c66" }),
  };
  spine.geometry.translate(0, (y - height + tall / 2) * perPx, 0);
  owned.push(spine.geometry, spine.material);
  add(spine, 0, 0);

  // The vertices of a plane run left, right, left, right.
  const shades = [front, back].map(({ geometry, material }) => {
    const colour = new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3);
    geometry.setAttribute("color", colour);
    material.vertexColors = true;
    return colour;
  });
  return {
    group,
    /** `lead`: how far the figure looks to the viewer's right, -1 to 1. */
    shade(lead) {
      const left = 1 - SHADE * Math.max(0, lead);
      const right = 1 - SHADE * Math.max(0, -lead);
      for (const colour of shades) {
        for (let i = 0; i < 4; i++) colour.setXYZ(i, ...Array(3).fill(i % 2 ? right : left));
        colour.needsUpdate = true;
      }
    },
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}

export function createRig({ sheet, size }) {
  const cell = sheet.cells[0];
  const perPx = size / cell.h;
  const { neck, head: headPicture, body: bodyPicture, throat } = split(sheet, cell);
  const neckX = (neck.left + neck.right) / 2;
  const card = (picture, x, joins) =>
    makeCard(picture, { x, y: picture.height, inset: Math.round(cell.w / 40), joins }, perPx, size);
  const head = card(headPicture, neckX, ["bottom"]);
  const body = card(bodyPicture, cell.w / 2, ["top"]);
  const link = card(throat, throat.width / 2, ["top", "bottom", "sides"]);
  const object3d = new THREE.Group();
  object3d.add(body.group, link.group, head.group);

  const mapper = createPoseMapper({ size, headY: size * (1 - sheet.layout.headCentre) });
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const tilted = new THREE.Quaternion();
  const turn = new THREE.Quaternion();
  const foot = new THREE.Vector3();
  const v = new THREE.Vector3();

  /** Poses a card: its tilt is the true one from every side, only its turn
   *  about its own upright is the shown one. Leaves the true pose in
   *  `tilted` and returns the turn against the viewer. */
  function place(card, yaw, pitch, roll, viewerYaw) {
    const phi = wrap(yaw - viewerYaw);
    tilted.setFromEuler(euler.set(pitch, yaw, roll));
    turn.setFromAxisAngle(UP, shownTurn(phi) - phi);
    card.group.quaternion.copy(tilted).multiply(turn);
    card.shade(Math.sin(phi));
    return phi;
  }

  return {
    object3d,
    /** Where the silhouette was cut, px in the cell. */
    neck,
    update(headPose, dt, params) {
      const m = mapper.update(headPose, dt, params);
      const { viewer } = params;
      const viewerYaw = Math.atan2(-viewer.x, -viewer.z);

      place(body, m.bodyYaw, m.bodyPitch, m.bodyRoll, viewerYaw);
      const stretch = 1 + m.bob / size;
      body.group.position.y = m.lift;
      body.group.scale.y = stretch;

      foot.set((cell.w / 2 - neckX) * perPx, (cell.h - neck.row) * perPx * stretch, 0);
      foot.applyQuaternion(body.group.quaternion);
      foot.y += m.lift;
      const at = head.group.position.copy(foot);
      const phi = place(head, m.headYaw, m.headPitch, m.headRoll, viewerYaw);
      at.add(v.set(0, 0, -REACH * size).applyQuaternion(tilted));
      const slide = NOD_SLIDE * size * m.headPitch * Math.abs(Math.cos(phi));
      at.y += m.headLag + slide;

      // The neck leans from the body's to a point behind the head's middle.
      v.set(0, NECK_UP * size, 0).applyQuaternion(head.group.quaternion).add(at).sub(foot);
      link.group.position.copy(foot);
      link.group.scale.y = v.length() / (NECK_UP * size);
      tilted.setFromUnitVectors(UP, v.normalize());
      link.group.quaternion.copy(tilted).multiply(body.group.quaternion);
      link.shade(Math.sin(phi));

      // Nearer along the viewer's own line and smaller by as much: the head
      // covers the neck from every side and looks no different.
      const k = Math.min(0.5, (NEARER * size) / viewer.distanceTo(at));
      at.lerp(viewer, k);
      head.group.scale.setScalar(1 - k);
    },
    dispose() {
      for (const piece of [head, body, link]) piece.dispose();
    },
  };
}
