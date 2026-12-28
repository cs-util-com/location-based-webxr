// A flat figure that moves by its rough skeleton: a three.js group whose
// picture is cut into body, head and limbs, each on its own bent mesh.
import * as THREE from "three";

import { createBend } from "./bend.js";
import { canvasOf, penOf, pixelsOf } from "./figures.js";
import { groundOf, ROWS, spread, toCell } from "./ground.js";
import { createMotion, withPose } from "./move.js";
import { HEAD_ORDER, partsOf, UNDER } from "./parts.js";
import { paintBackOver, paintFigure } from "./real/theater.js";
import { LIMBS, pointsOf } from "./skeleton.js";

/** `blend`: over which way a moving part goes over into the body, part of the
 *  height. `triangles`: about so many. `rows`: how fine the grid is that finds
 *  the parts; half of it builds in a quarter of the time. */
export const MESH = Object.freeze({ blend: 0.04, triangles: 900, rows: ROWS });
/** A foot drawn more than this above the other one is raised on purpose. */
const HIGHER = 0.06;
/** As the theater's figure has it: parts of the height, and metres. */
const SHADOW = { radius: 0.17, opacity: 0.25, liftM: 0.006 };
/** A leg is longer than a neck: over so many times that way it goes over. */
const LEG_BLEND = 2;
/** It cannot step out of its robe: so much of each movement is left. */
const ROBE = { swing: 0.55, bend: 0.3, lift: 0.5 };
const FREE = { swing: 1, bend: 1, lift: 1 };
/** Around its shoulder an arm has the body's own picture under it. */
const SHOULDER = 0.11;
/** Colour of the body goes on so far behind a limb that swings away. */
const BEHIND = 0.07;
const ROW_REACH = 0.045;
const BEFORE = 0.0015;
const MOUTH_AT = { ajar: 0.3, open: 0.65 };

const smooth = (v, a, b) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a || 1)));
  return k * k * (3 - 2 * k);
};

function textureOf(pixels) {
  const texture = new THREE.CanvasTexture(pixels);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A look's pictures with their white rim, front and back. They are the same
 *  for every skeleton, so a figure that is built again takes them from here. */
const painted = new WeakMap();
function paintedOf(pictures) {
  if (!painted.has(pictures)) {
    const mouths = pictures["talk-a"] && pictures["talk-b"] ? { ajar: paintFigure(pictures["talk-a"]).front, open: paintFigure(pictures["talk-b"]).front } : null;
    painted.set(pictures, { ...paintFigure(pictures.idle), back: paintFigure(backOf(pictures)).front, mouths });
  }
  return painted.get(pictures);
}

/** The figure's back, laid over its front: painted from the front, or a
 *  picture from behind turned round. */
function backOf({ idle, back }) {
  const canvas = canvasOf(idle.width, idle.height);
  const pen = penOf(canvas);
  if (back) {
    pen.setTransform(-1, 0, 0, 1, canvas.width, 0);
    pen.drawImage(back, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  pen.drawImage(idle, 0, 0);
  const pixels = pixelsOf(canvas);
  paintBackOver(pixels);
  pen.putImageData(pixels, 0, 0);
  return canvas;
}

/** Of each row the middle and half the width of the cells that `isIn`, over
 *  the rows around it; cells. */
function outlineOf({ w, h, solid }, isIn) {
  const rows = Array.from({ length: h }, () => [w, 0]);
  for (let i = 0; i < w * h; i++) {
    if (!solid[i] || !isIn(i)) continue;
    const row = rows[Math.floor(i / w)];
    row[0] = Math.min(row[0], i % w);
    row[1] = Math.max(row[1], (i % w) + 1);
  }
  const reach = Math.round(ROW_REACH * h);
  return rows.map((_, y) => {
    const near = rows.slice(Math.max(0, y - reach), y + reach + 1);
    const [from, to] = [Math.min(...near.map((r) => r[0])), Math.max(...near.map((r) => r[1]))];
    return to > from ? [(from + to) / 2, (to - from) / 2] : [w / 2, 0];
  });
}
const insideOf = ([mid, half], x) => (half > 0 ? Math.max(0, 1 - ((x - mid) / half) ** 2) : 0);

/** The colours of the body, carried on behind the limbs that swing. */
function behindOf(ground, parts, front, pad, figureH) {
  const { w, h } = ground;
  const isBody = parts.own.body;
  const seeds = [];
  const isLimb = (i) => ground.solid[i] === 1 && isBody[i] <= 0 && parts.regions[parts.winner[i]].startsWith("arm");
  for (let i = 0; i < w * h; i++) if (ground.solid[i] && isBody[i] > 1.5 / h && isBody[i] < 4 / h) seeds.push(i);
  const { far, from } = spread(ground, seeds, (i) => isLimb(i) || (ground.solid[i] === 1 && isBody[i] <= 1.5 / h));
  const canvas = canvasOf(w, h);
  const pen = penOf(canvas);
  const image = pen.createImageData(w, h);
  const source = pixelsOf(front);
  const px = figureH / h;
  for (let i = 0; i < w * h; i++) {
    if (!isLimb(i) || far[i] > BEHIND * h) continue;
    const [sx, sy] = [from[i] % w, Math.floor(from[i] / w)];
    const at = (Math.round(pad + (sy + 0.5) * px) * source.width + Math.round(pad + (sx + 0.5) * px)) * 4;
    image.data.set([source.data[at], source.data[at + 1], source.data[at + 2], 255], i * 4);
  }
  pen.putImageData(image, 0, 0);
  return canvas;
}

/**
 * @param look `{ pictures: { idle, "talk-a"?, "talk-b"?, back? }, sizeM, headM }`,
 *   as `figures.js` gives it
 * @param skeleton of `guess.js` or a person
 * @param {{ blend?: number, triangles?: number, rows?: number }} [mesh]
 * @returns {{ object: THREE.Group, triangles: number, layers: string[],
 *   update(head, dt, { viewer, loudness?, moves?, pose? }): void, jump(): void,
 *   dispose(): void }} `update`: the head's pose in the space `object` stands
 *   in; the feet come under it. `pose` holds the parts by hand, see `withPose`
 */
export function createFigure(look, skeleton, mesh = {}) {
  const { blend, triangles, rows: fine } = { ...MESH, ...mesh };
  const { sizeM, headM, pictures } = look;
  const { idle } = pictures;
  const ground = groundOf(pixelsOf(idle), fine);
  const { w, h } = ground;
  const points = pointsOf(skeleton, ground);
  const parts = partsOf(ground, points, skeleton.limbs);
  const { front, pad, figureH, back, mouths } = paintedOf(pictures);
  const [W, H] = [front.width, front.height];
  const cellPx = figureH / h;
  const perPx = sizeM / figureH;
  const feetX = (points.footR[0] + points.footL[0]) / 2;
  const metres = ([x, y]) => [(x - feetX) * sizeM, (1 - y) * sizeM];

  /** A value of the cells at a pixel of the pictures, soft between them. */
  const at = (field, X, Y) => {
    const x = Math.max(0, Math.min(w - 1.001, (X - pad) / cellPx - 0.5));
    const y = Math.max(0, Math.min(h - 1.001, (Y - pad) / cellPx - 0.5));
    const [cx, cy] = [Math.floor(x), Math.floor(y)];
    const [kx, ky, i] = [x - cx, y - cy, cy * w + cx];
    return (field[i] * (1 - kx) + field[i + 1] * kx) * (1 - ky) + (field[i + w] * (1 - kx) + field[i + w + 1] * kx) * ky;
  };
  const cellOf = (X, Y) => Math.max(0, Math.min(h - 1, Math.floor((Y - pad) / cellPx))) * w + Math.max(0, Math.min(w - 1, Math.floor((X - pad) / cellPx)));

  // ---- which pixels every layer keeps ----
  const alpha = pixelsOf(front).data;
  const masks = parts.layers.map(() => new Uint8Array(W * H));
  let area = 0;
  /** Where nothing of the body goes on under the arm at a pixel. */
  const isBareArm = (X, Y) => {
    const region = parts.regions[parts.winner[cellOf(X, Y)]];
    if (!region.startsWith("arm")) return false;
    const [x, y] = toCell(ground, points[LIMBS[region][0]]);
    return Math.hypot((X - pad) / cellPx - x, (Y - pad) / cellPx - y) > SHOULDER * h;
  };
  parts.layers.forEach(({ name }, n) => {
    const own = parts.own[name];
    for (let Y = 0; Y < H; Y++) {
      for (let X = 0; X < W; X++) {
        if (alpha[(Y * W + X) * 4 + 3] === 0) continue;
        const inside = at(own, X, Y);
        // Under the other parts the body goes on a little; an arm that swings
        // away further down uncovers `behindOf` instead.
        if (inside <= 0 && (name !== "body" || inside < -UNDER || isBareArm(X, Y))) continue;
        masks[n][Y * W + X] = 1;
        area += 1;
      }
    }
  });
  const behind = parts.layers.some(({ name }) => name.startsWith("arm")) ? behindOf(ground, parts, front, pad, figureH) : null;
  let under = null;
  if (behind) {
    const canvas = canvasOf(W, H);
    penOf(canvas).drawImage(behind, pad, pad, w * cellPx, figureH);
    under = pixelsOf(canvas).data;
  }
  /** Plain pixels, no canvas: that would turn what is cut off black, and a
   *  dark line would show along every cut. */
  function layerOf(source, n) {
    const pixels = penOf(source).getImageData(0, 0, W, H);
    const from = parts.layers[n].name === "body" ? under : null;
    for (let i = 0; i < W * H; i++) {
      if (masks[n][i]) continue;
      if (from?.[i * 4 + 3]) pixels.data.set(from.subarray(i * 4, i * 4 + 4), i * 4);
      else pixels.data[i * 4 + 3] = 0;
    }
    return pixels;
  }

  // ---- the mesh ----
  const inArms = Object.keys(LIMBS).filter((limb) => limb.startsWith("arm"));
  const bodyRows = outlineOf(ground, (i) => ["trunk", "legR", "legL"].includes(parts.regions[parts.winner[i]]));
  const headRows = outlineOf(ground, (i) => parts.regions[parts.winner[i]] === "head");
  const joints = Object.fromEntries(Object.entries(LIMBS).map(([limb, names]) => [limb, names.map((name) => metres(points[name]))]));
  const neck = metres(points.neck);
  const headH = metres(points.crown)[1] - neck[1];
  const bodyRoom = (x, y) => {
    const row = bodyRows[Math.max(0, Math.min(h - 1, Math.floor(y)))];
    return (row[1] / h) * sizeM * insideOf(row, x);
  };
  const armRoom = Object.fromEntries(inArms.map((limb) => [limb, bodyRoom(...toCell(ground, points[LIMBS[limb][0]]))]));

  /** How far a place lies past a joint on the way from `a` to `b`. */
  const past = (x, y, [jx, jy], [ax, ay], [bx, by]) => ((x - jx) * (bx - ax) + (y - jy) * (by - ay)) / (Math.hypot(bx - ax, by - ay) || 1);
  function pullsOf(name, x, y, X, Y) {
    const soft = blend * sizeM;
    const pull = (limb, share) => {
      const [root, middle, end] = joints[limb];
      const long = Math.hypot(end[0] - root[0], end[1] - root[1]) || 1;
      const isArm = limb.startsWith("arm");
      const from = isArm ? smooth(past(x, y, root, root, middle), -soft / 2, soft) : 1;
      return [limb, from * share, smooth(past(x, y, middle, root, end), -soft, soft) * share, isArm ? 0 : Math.max(0, Math.min(1, past(x, y, root, root, end) / long)) * share];
    };
    if (name.startsWith("arm")) return [pull(name, 1)];
    if (name.startsWith("leg")) return [pull(name, smooth(Math.max(at(parts.off.legR, X, Y), at(parts.off.legL, X, Y)), 0, LEG_BLEND * blend))];
    if (name !== "body" || !parts.robe) return [];
    // One cloth around both legs: each side goes with its own, more and more
    // towards the hem.
    const middle = (joints.legR[0][0] + joints.legL[0][0]) / 2;
    const wide = Math.max(0.1 * sizeM, 2.2 * Math.abs(joints.legL[2][0] - joints.legR[2][0]));
    const right = 1 - smooth(x, middle - wide / 2, middle + wide / 2);
    const stays = inArms.some((limb) => parts.regions[parts.winner[cellOf(X, Y)]] === limb);
    const down = stays ? 0 : smooth(joints.legR[0][1] - y, 0, joints.legR[0][1] * 0.8);
    return [["legR", right], ["legL", 1 - right]].map(([limb, share]) => {
      const [, turn, bent, low] = pull(limb, share * down);
      return [limb, ROBE.swing * turn, ROBE.bend * bent, ROBE.lift * low];
    });
  }

  const step = Math.max(4, Math.sqrt((2.3 * area) / triangles));
  const [columns, rows] = [Math.ceil(W / step), Math.ceil(H / step)];
  const [vertices, uvs, index, orders, grid] = [[], [], [], [], []];
  const geometry = new THREE.BufferGeometry();
  parts.layers.forEach(({ name, order }, n) => {
    const known = new Map();
    const start = index.length;
    const taken = new Uint8Array(columns * rows);
    for (let i = 0; i < W * H; i++) if (masks[n][i]) taken[Math.floor(Math.floor(i / W) / step) * columns + Math.floor((i % W) / step)] = 1;
    if (behind && name === "body") {
      const spill = penOf(behind).getImageData(0, 0, w, h).data;
      for (let i = 0; i < w * h; i++) if (spill[i * 4 + 3]) taken[Math.floor((pad + Math.floor(i / w) * cellPx) / step) * columns + Math.floor((pad + (i % w) * cellPx) / step)] = 1;
    }
    const corner = (c, r) => {
      const key = r * (columns + 1) + c;
      if (!known.has(key)) {
        const [X, Y] = [Math.min(W, c * step), Math.min(H, r * step)];
        const [cx, cy] = [(X - pad) / cellPx, (Y - pad) / cellPx];
        const [x, y] = [(X - W / 2) * perPx - feetX * sizeM, (H - pad - Y) * perPx];
        const head = name === "head" ? smooth(at(parts.off.head, X, Y), 0, blend) : 0;
        const headRow = headRows[Math.max(0, Math.min(h - 1, Math.floor(cy)))];
        const inside = insideOf(headRow, cx);
        const up = ((y - neck[1]) / headH) * 2 - 1;
        const region = parts.regions[parts.winner[cellOf(X, Y)]];
        // An arm slides as a whole, with its shoulder: a torch stays straight.
        const room = region in armRoom ? bodyRoom(cx, cy) + (armRoom[region] - bodyRoom(cx, cy)) * smooth(at(parts.off[region], X, Y), 0, blend) : bodyRoom(cx, cy);
        known.set(key, grid.length);
        grid.push({ x, y, head, inside, insideHead: Math.max(0, 1 - up * up), room: room + ((headRow[1] / h) * sizeM * inside - room) * head, pulls: pullsOf(name, x, y, X, Y) });
        vertices.push(x, y, 0);
        uvs.push(X / W, 1 - Y / H);
        orders.push(order);
      }
      return known.get(key);
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        if (!taken[r * columns + c]) continue;
        const [a, b, d, e] = [corner(c, r), corner(c, r + 1), corner(c + 1, r), corner(c + 1, r + 1)];
        if ((r + c) % 2) index.push(a, b, d, b, e, d);
        else index.push(a, b, e, a, e, d);
      }
    }
    geometry.addGroup(start, index.length - start, n);
  });
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);

  // ---- the pictures ----
  const maps = parts.layers.map(({ name }, n) => {
    const map = { idle: textureOf(layerOf(front, n)), back: textureOf(layerOf(back, n)) };
    if (name === "head" && mouths) for (const mouth of ["ajar", "open"]) map[mouth] = textureOf(layerOf(mouths[mouth], n));
    return map;
  });
  const materials = maps.map((map) => new THREE.MeshBasicMaterial({ map: map.idle, alphaTest: 0.5, side: THREE.DoubleSide }));
  const picture = new THREE.Mesh(geometry, materials);
  picture.frustumCulled = false;
  const object = new THREE.Group();
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(SHADOW.radius * sizeM, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "black", transparent: true, opacity: SHADOW.opacity, depthWrite: false }),
  );
  shadow.position.y = SHADOW.liftM;
  object.add(picture, shadow);

  /** How much higher each foot is drawn than the lower one: it stands further
   *  back, and comes down to the same ground when it walks. */
  const legs = ["legR", "legL"];
  const soles = legs.map((leg) => (parts.robe ? h : Math.floor(parts.winner.findLastIndex((n, i) => ground.solid[i] === 1 && parts.regions[n] === leg) / w)));
  const higher = soles.map((sole) => (Math.min(HIGHER * h, Math.max(...soles) - sole) / h) * sizeM);
  /** How far the lower foot hangs above the ground: legs apart are shorter. */
  function hangs(limbs) {
    const part = parts.robe ? ROBE : FREE;
    const turned = (from, to, angle) => (to[0] - from[0]) * Math.sin(angle) + (to[1] - from[1]) * (Math.cos(angle) - 1);
    return Math.min(
      ...legs.map((leg, n) => {
        const [a, b, c] = joints[leg];
        const { swing, bend, lift } = limbs[leg];
        return higher[n] + turned(a, b, swing * part.swing) + turned(b, c, swing * part.swing + bend * part.bend) + lift * part.lift;
      }),
    );
  }
  const corners = geometry.getAttribute("position");
  const bend = createBend({ sizeM, neck, headH, joints, points: grid });
  let motion = createMotion({ sizeM, headM });
  let time = 0;
  let wasAway = null;
  return {
    object,
    triangles: index.length / 3,
    layers: parts.layers.map(({ name }) => name),
    update(head, dt, { viewer, loudness = 0, moves, pose }) {
      const [x, , z] = head.position;
      const toViewer = Math.atan2(viewer.x - x, viewer.z - z);
      time += dt;
      const moving = motion(head, dt, { toViewer, loudness, moves });
      const m = pose ? withPose(moving, pose) : moving;
      m.time = time;
      legs.forEach((leg, n) => (m.limbs[leg].lift -= higher[n] * m.walks));
      object.position.set(x, 0, z);
      picture.rotation.y = toViewer;
      picture.position.y = m.lift + m.hop - (pose ? 0 : hangs(m.limbs));
      const { isAway } = bend(m, toViewer, (i, px, py) => corners.setXY(i, px, py), mouths === null);
      if (isAway !== wasAway) {
        // Seen from behind, what was in front of the body is behind it.
        orders.forEach((order, i) => corners.setZ(i, (isAway && order !== HEAD_ORDER ? -order : order) * BEFORE * sizeM));
        wasAway = isAway;
      }
      corners.needsUpdate = true;
      const mouth = isAway ? "back" : mouths && m.loud > MOUTH_AT.open ? "open" : mouths && m.loud > MOUTH_AT.ajar ? "ajar" : "idle";
      materials.forEach((material, n) => (material.map = maps[n][mouth] ?? maps[n].idle));
    },
    jump() {
      motion = createMotion({ sizeM, headM });
    },
    dispose() {
      geometry.dispose();
      shadow.geometry.dispose();
      shadow.material.dispose();
      for (const material of materials) material.dispose();
      for (const map of maps) for (const texture of Object.values(map)) texture.dispose();
    },
  };
}
