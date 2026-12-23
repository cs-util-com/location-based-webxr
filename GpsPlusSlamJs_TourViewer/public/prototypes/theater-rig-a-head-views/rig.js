// Theater rig A: a rigid head on a rigid body, each a set of flat cut-outs
// standing around one upright axis like the pages of an open book. Only the
// page that faces the viewer shows, so no picture is ever seen edge-on, and
// none is bent. NOTES.md has what that does well and where it breaks.
import * as THREE from "three";

import { dieCut } from "../theater-rig-shared/king-sheet.js";
import { createPoseMapper } from "../theater-rig-shared/pose-mapper.js";
import { NECK_TOP, frontBody, paintBodyView, paintHeadView } from "./king-views.js";

/** The angle between two neighbouring views. */
const STEP = Math.PI / 4;
const VIEWS = 8;
/** How far past the middle between two views the old one stays, so that a
 *  head at rest there does not flicker. */
const HOLD = 4 * (Math.PI / 180);
/** From the front a nod tilts the head towards the viewer, which shows as
 *  nothing. So the head slides too, by this part of its height at 90 degrees:
 *  the throat shows when he looks up, the nape when he bows... */
const NOD_SLIDE = 0.25;
/** ...and from this pitch on, the front and quarter views have a picture of
 *  their own that looks up or down. */
const TILT_FROM = 6 * (Math.PI / 180);
const TILT_HOLD = 1.5 * (Math.PI / 180);
/** The order of a view's pictures, by which way it looks. */
const TILTS = [0, 1, -1];
/** The head stands this part of the figure's height nearer to the viewer, so
 *  that the beard lies on the collar and never cuts into it. */
const HEAD_FORWARD = 0.045;

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The five views from front to back, each a list of die-cut pieces; a rig is
 *  made anew at every change of size or motion, its pictures are not. */
const piecesOf = new WeakMap();
function cutPieces(sheet) {
  let pieces = piecesOf.get(sheet);
  if (!pieces) {
    const { w, h } = sheet.cells[0];
    const neck = Math.round(sheet.layout.neck * h);
    const headRect = { x: 0, y: 0, w, h: neck };
    const bodyRect = { x: 0, y: NECK_TOP, w, h: h - NECK_TOP };
    const turns = [0, 1, 2, 3, 4].map((i) => i * STEP);
    const cut = (canvas, rect) => ({ rect, ...dieCut(canvas, rect) });
    // From the side and behind, turning the picture is enough.
    const tilts = (i) => (i < 2 ? TILTS : [0]);
    pieces = {
      head: turns.map((a, i) => tilts(i).map((t) => cut(paintHeadView(a, t), headRect))),
      body: turns.map((a, i) => [cut(i ? paintBodyView(a) : frontBody(sheet), bodyRect)]),
    };
    piecesOf.set(sheet, pieces);
  }
  return pieces;
}

/**
 * The eight views of one piece around its upright axis; `row` is the picture's
 * row that lies at the group's origin.
 */
function createFan(pieces, row, perPx) {
  const group = new THREE.Group();
  group.rotation.order = "YXZ";
  const owned = [];
  const cards = [];
  const looks = pieces.map((tilts) => {
    const { front, pad, rect } = tilts[0];
    const geometry = new THREE.PlaneGeometry(front.width * perPx, front.height * perPx);
    geometry.translate(0, (row - rect.y + pad - front.height / 2) * perPx, 0);
    const materials = tilts.map((piece) => {
      const map = new THREE.CanvasTexture(piece.front);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      const material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 });
      owned.push(map, material);
      return material;
    });
    owned.push(geometry);
    return { geometry, materials };
  });
  for (let i = 0; i < VIEWS; i++) {
    // View i is what a viewer sees who stands i steps round to his left.
    const mirrored = i > 0 && i < VIEWS / 2;
    const look = looks[Math.min(i, VIEWS - i)];
    const card = new THREE.Mesh(look.geometry, look.materials[0]);
    card.userData.materials = look.materials;
    card.rotation.y = Math.PI + i * STEP;
    card.scale.x = mirrored ? -1 : 1;
    cards.push(card);
    group.add(card);
  }
  let shown = null;
  let tilt = 0;
  return {
    group,
    /** Shows the view for a viewer at `angle` round the piece's own front,
     *  looking up or down where it has such a picture. */
    show(angle, pitch = 0) {
      if (shown === null || Math.abs(wrap(angle - shown * STEP)) > STEP / 2 + HOLD) {
        shown = (Math.round(angle / STEP) + VIEWS) % VIEWS;
      }
      const from = TILT_FROM - (Math.sign(pitch) === tilt ? TILT_HOLD : 0);
      tilt = Math.abs(pitch) > from ? Math.sign(pitch) : 0;
      cards.forEach((card, i) => (card.visible = i === shown));
      const { materials } = cards[shown].userData;
      cards[shown].material = materials[TILTS.indexOf(tilt)] ?? materials[0];
    },
    dispose: () => owned.forEach((o) => o.dispose()),
  };
}

export function createRig({ sheet, size }) {
  const cell = sheet.cells[0];
  const perPx = size / cell.h;
  const neckRow = sheet.layout.neck * cell.h;
  const neckY = size - neckRow * perPx;
  const pieces = cutPieces(sheet);
  const body = createFan(pieces.body, cell.h, perPx);
  const head = createFan(pieces.head, neckRow, perPx);
  const object3d = new THREE.Group();
  object3d.add(body.group, head.group);
  const mapper = createPoseMapper({ size, headY: size * (1 - sheet.layout.headCentre) });
  return {
    object3d,
    update(headPose, dt, params) {
      const m = mapper.update(headPose, dt, params);
      const { x, z } = params.viewer;
      // The way to the viewer as a yaw: 0 is where the figure looks at rest.
      const viewerYaw = Math.atan2(-x, -z);

      object3d.position.y = m.lift;
      body.group.rotation.set(m.bodyPitch, m.bodyYaw, m.bodyRoll);
      body.group.scale.y = 1 + m.bob / size;
      body.show(wrap(viewerYaw - m.bodyYaw));

      const seen = wrap(viewerYaw - m.headYaw);
      const slide = NOD_SLIDE * neckRow * perPx * Math.sin(m.headPitch) * Math.cos(seen);
      head.group.rotation.set(m.headPitch, m.headYaw, m.headRoll);
      head.group.position.set(0, neckY * body.group.scale.y, 0).applyEuler(body.group.rotation);
      head.group.position.y += m.headLag + slide;
      head.group.position.x -= Math.sin(viewerYaw) * HEAD_FORWARD * size;
      head.group.position.z -= Math.cos(viewerYaw) * HEAD_FORWARD * size;
      head.show(seen, m.headPitch);
    },
    dispose() {
      body.dispose();
      head.dispose();
    },
  };
}
