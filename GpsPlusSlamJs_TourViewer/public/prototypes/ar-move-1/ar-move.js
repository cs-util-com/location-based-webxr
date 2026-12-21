// AR gesture prototype: a real immersive-ar session with hit test and the DOM
// overlay. Three items stand on the floor ahead of where the phone was when
// the first floor hit came in (that hit sets the floor height); a tap selects one, two
// fingers size and turn it, and the URL picks the height control and where
// two fingers may start (NOTES.md lists every variant). The maths lives in
// gesture-math.js, which has its own tests.
import * as THREE from "three";

import {
  ELEVATION_MAX_M,
  SIZE_MAX_M,
  SIZE_MIN_M,
  addTwist,
  createPointerHolder,
  distancePx,
  fingersStartOnItem,
  firstHitItemId,
  floorOrigin,
  formatMetres,
  isHidden,
  itemAtOrNear,
  liftForScreenY,
  ndcYAfterDrag,
  parseVariant,
  pickItem,
  pinchSize,
  projectedRadiusPx,
  twistPastDeadZone,
  viewDistances,
  yawAfterTwist,
} from "./gesture-math.js";
import { startWithFeedback } from "./start-button.js";

// This module runs only once three.js has loaded; the page's inline check
// shows a message when this flag is still unset after a few seconds.
window.arMoveLoaded = true;

// A 64 px touch target (radius 32) is a little above Android's 48 dp minimum,
// because a phone held up at arm's length shakes while the finger aims.
const MIN_TAP_RADIUS_PX = 32;
// Two fingertips side by side need about 2 x 45 px on a phone screen, so the
// "both fingers on the item" check grants a small far item at least this.
const MIN_TWO_FINGER_RADIUS_PX = 110;
const TAP_MAX_MOVE_PX = 14;
const TAP_MAX_MS = 400;
// About 8 degrees: smaller than any intended turn, larger than the drift of
// two fingers during a plain pinch.
const TWIST_DEAD_ZONE_RAD = (8 * Math.PI) / 180;
// A hit counts as floor when its surface faces up and lies this far below
// the phone, so a table or a wall is not taken as the floor.
const FLOOR_NORMAL_MIN_Y = 0.85;
const FLOOR_BELOW_PHONE_M = 0.6;

const ITEM_SPECS = [
  {
    id: "model",
    name: "3D model",
    sizeLabel: "Largest side",
    size: 1.0,
    ahead: 3,
    side: 0.4,
    hasHeight: true,
    build: buildModel,
  },
  {
    id: "pin",
    name: "Pin",
    sizeLabel: "Height",
    size: 1.0,
    ahead: 10,
    side: -2.5,
    hasHeight: false,
    build: buildPin,
  },
  {
    id: "picture",
    name: "Picture",
    sizeLabel: "Width",
    size: 3.0,
    // 20 m away and about 20 degrees to the right of the model, so the model
    // does not cover it from where the tester starts.
    ahead: 17.7,
    side: 9.4,
    hasHeight: false,
    build: buildPicture,
  },
];

const variant = parseVariant(location.search);
const el = {
  intro: document.getElementById("intro"),
  variant: document.getElementById("variant"),
  start: document.getElementById("start"),
  status: document.getElementById("status"),
  overlay: document.getElementById("overlay"),
  hint: document.getElementById("hint"),
  sizeLabel: document.getElementById("size-label"),
  handle: document.getElementById("handle"),
  card: document.getElementById("card"),
  cardName: document.getElementById("card-name"),
  cardDetail: document.getElementById("card-detail"),
  cardNote: document.getElementById("card-note"),
  heightRow: document.getElementById("height-row"),
  heightSlider: document.getElementById("height-slider"),
  heightValue: document.getElementById("height-value"),
  done: document.getElementById("done"),
};

// Imperative resources of the page: three.js objects, the session, and the
// transient touch state nobody else reads.
const scene = new THREE.Scene();
const world = new THREE.Group();
world.visible = false;
scene.add(world);
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(2, 6, 3);
scene.add(sun);
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 200);

let renderer = null;
let session = null;
let hitSource = null;
let placed = false;
let selected = null;
const pointers = new Map();
let gesture = null;
let noteTimer = 0;
const handleHolder = createPointerHolder();
let handleDrag = null;

const marker = createSelectionMarker();
world.add(marker.group);
const items = ITEM_SPECS.map(createItem);

describeVariant();
checkSupport();

el.start.addEventListener("click", onStartClick);
el.done.addEventListener("click", () => select(null));
el.card.addEventListener("pointerdown", (e) => e.stopPropagation());
el.overlay.addEventListener("beforexrselect", (e) => e.preventDefault());
el.overlay.addEventListener("pointerdown", onPointerDown);
el.overlay.addEventListener("pointermove", onPointerMove);
el.overlay.addEventListener("pointerup", onPointerUp);
el.overlay.addEventListener("pointercancel", onPointerUp);
el.handle.addEventListener("pointerdown", onHandleDown);
el.handle.addEventListener("pointermove", onHandleMove);
el.handle.addEventListener("pointerup", onHandleUp);
el.handle.addEventListener("pointercancel", onHandleUp);
el.heightSlider.addEventListener("input", () => {
  if (selected) {
    setElevation(selected, Number(el.heightSlider.value));
  }
});

// ---------------------------------------------------------------- start

function describeVariant() {
  const height = variant.height === "sheet" ? "a Height row in the card" : "a drag handle beside the model";
  const fingers =
    variant.twofinger === "item" ? "both fingers start on the selected item" : "two fingers may start anywhere";
  let text = `This variant: height by ${height}; ${fingers}.`;
  if (variant.unknown.length > 0) {
    text += ` Ignored: ${variant.unknown.join(", ")}.`;
  }
  el.variant.textContent = text;
}

async function checkSupport() {
  let supported = false;
  if (navigator.xr && window.isSecureContext) {
    try {
      supported = await navigator.xr.isSessionSupported("immersive-ar");
    } catch {
      supported = false;
    }
  }
  if (supported) {
    // A slow three.js download may have shown the load message meanwhile.
    el.status.className = "";
    el.status.textContent = "";
    el.start.hidden = false;
    return;
  }
  el.status.className = "problem";
  el.status.textContent =
    "This page needs an Android phone with AR: open this link in Chrome on a phone that has " +
    "Google Play Services for AR. It does not run on a desktop browser.";
}

async function onStartClick() {
  el.status.textContent = "";
  el.status.className = "";
  const result = await startWithFeedback(el.start, startSession);
  if (!result.ok) {
    el.overlay.hidden = true;
    el.intro.hidden = false;
    renderer?.domElement.remove();
    el.status.className = "problem";
    el.status.textContent = `AR did not start: ${result.message}`;
  }
}

async function startSession() {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
  }
  if (!renderer.domElement.isConnected) {
    document.body.appendChild(renderer.domElement);
  }
  // The overlay root must be visible when the session takes it over.
  el.overlay.hidden = false;
  const s = await navigator.xr.requestSession("immersive-ar", {
    requiredFeatures: ["hit-test", "dom-overlay"],
    domOverlay: { root: el.overlay },
  });
  try {
    await renderer.xr.setSession(s);
    const viewerSpace = await s.requestReferenceSpace("viewer");
    hitSource = await s.requestHitTestSource({ space: viewerSpace });
  } catch (err) {
    await s.end().catch(() => {});
    throw err;
  }
  session = s;
  session.addEventListener("end", onSessionEnd);
  el.intro.hidden = true;
  setHint("Point the phone at the floor and move it slowly");
  renderer.setAnimationLoop(onFrame);
}

function onSessionEnd() {
  renderer.setAnimationLoop(null);
  // The canvas sits below the start screen and would make that page scroll.
  renderer.domElement.remove();
  session = null;
  placed = false;
  world.visible = false;
  select(null);
  pointers.clear();
  gesture = null;
  el.overlay.hidden = true;
  el.intro.hidden = false;
  // Last: a browser may throw here once the session is gone.
  cancelHitTest();
}

// ---------------------------------------------------------------- frame

function onFrame(_time, frame) {
  if (!placed && frame && hitSource) {
    tryPlace(frame);
  }
  renderer.render(scene, camera);
  updateOverlay();
}

function tryPlace(frame) {
  const space = renderer.xr.getReferenceSpace();
  const viewer = frame.getViewerPose(space);
  if (!viewer) {
    return;
  }
  const phone = viewer.transform;
  for (const hit of frame.getHitTestResults(hitSource)) {
    const pose = hit.getPose(space);
    if (!pose) {
      continue;
    }
    const q = pose.transform.orientation;
    const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
    const below = phone.position.y - pose.transform.position.y;
    if (normal.y >= FLOOR_NORMAL_MIN_Y && below >= FLOOR_BELOW_PHONE_M) {
      placeWorld(floorOrigin(phone.position, pose.transform.position), phone.orientation);
      // The scene is placed once; the hit test would only cost frames now.
      cancelHitTest();
      return;
    }
  }
}

function cancelHitTest() {
  if (hitSource) {
    hitSource.cancel();
    hitSource = null;
  }
}

/** Puts the scene on the floor under the phone, its forward along the phone's view. */
function placeWorld(position, phoneOrientation) {
  const q = new THREE.Quaternion(phoneOrientation.x, phoneOrientation.y, phoneOrientation.z, phoneOrientation.w);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  world.position.set(position.x, position.y, position.z);
  world.rotation.set(0, Math.atan2(-forward.x, -forward.z), 0);
  world.visible = true;
  placed = true;
  setHint("Tap an item to select it");
}

/** The XR camera of the last rendered frame (one view on a phone). */
function viewCamera() {
  const xrCamera = renderer.xr.getCamera();
  return xrCamera.cameras.length > 0 ? xrCamera.cameras[0] : xrCamera;
}

const tmpSphere = new THREE.Sphere();
const tmpBox = new THREE.Box3();
const tmpV = new THREE.Vector3();

/** Where an item is on screen: centre, radius, distance, and the camera's projY. */
function screenInfo(item) {
  const cam = viewCamera();
  tmpBox.setFromObject(item.root).getBoundingSphere(tmpSphere);
  tmpV.copy(tmpSphere.center).applyMatrix4(cam.matrixWorldInverse);
  const { depth: distance, range } = viewDistances(tmpV);
  const projY = cam.projectionMatrix.elements[5];
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (distance <= 0) {
    return { id: item.id, x: 0, y: 0, r: 0, behind: true, distance, projY };
  }
  tmpV.applyMatrix4(cam.projectionMatrix);
  return {
    id: item.id,
    x: ((tmpV.x + 1) / 2) * w,
    y: ((1 - tmpV.y) / 2) * h,
    r: projectedRadiusPx(tmpSphere.radius, distance, projY, h),
    behind: false,
    distance,
    range,
    projY,
  };
}

const raycaster = new THREE.Raycaster();
const tmpNdc = new THREE.Vector2();

/** What the ray through a screen point hits, nearest first. */
function castAt(point) {
  tmpNdc.set((point.x / window.innerWidth) * 2 - 1, 1 - (point.y / window.innerHeight) * 2);
  raycaster.setFromCamera(tmpNdc, viewCamera());
  return raycaster.intersectObjects(items.map((item) => item.root), true);
}

/** The id of the item seen under a finger, or close around it, or null. */
function itemUnder(point) {
  return itemAtOrNear(point, (p) => firstHitItemId(castAt(p)));
}

function updateOverlay() {
  if (!selected) {
    el.handle.hidden = true;
    return;
  }
  updateCard();
  if (variant.height !== "handle" || !selected.spec.hasHeight) {
    el.handle.hidden = true;
    return;
  }
  const info = screenInfo(selected);
  if (info.behind) {
    el.handle.hidden = true;
    return;
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  const x = Math.min(w - 36, Math.max(36, info.x + Math.min(info.r, w / 3) + 44));
  const y = Math.min(h - 220, Math.max(110, info.y));
  el.handle.style.left = `${x}px`;
  el.handle.style.top = `${y}px`;
  el.handle.hidden = false;
}

// ---------------------------------------------------------------- items

function createItem(spec) {
  const root = new THREE.Group();
  root.userData.itemId = spec.id;
  const body = normalise(spec.build());
  root.add(body);
  world.add(root);
  const item = { id: spec.id, spec, root, body, size: spec.size, elevation: 0, yaw: 0 };
  applyPose(item);
  return item;
}

/** Scales a built object so its largest side is 1 and its base sits at y 0. */
function normalise(object) {
  const box = new THREE.Box3().setFromObject(object);
  const size = box.getSize(new THREE.Vector3());
  const side = Math.max(size.x, size.y, size.z);
  const centre = box.getCenter(new THREE.Vector3());
  object.position.set(-centre.x / side, -box.min.y / side, -centre.z / side);
  object.scale.setScalar(1 / side);
  const wrapper = new THREE.Group();
  wrapper.add(object);
  return wrapper;
}

function applyPose(item) {
  item.root.position.set(item.spec.side, item.elevation, -item.spec.ahead);
  item.root.rotation.set(0, item.yaw, 0);
  item.body.scale.setScalar(item.size);
  if (selected === item) {
    placeMarker(item);
  }
}

function setElevation(item, metres) {
  item.elevation = Math.min(ELEVATION_MAX_M, Math.max(0, metres));
  applyPose(item);
}

function buildModel() {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0x8fa3b8, roughness: 0.7 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.35, metalness: 0.6 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.6), stone);
  base.position.y = 0.06;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 24), stone);
  column.position.y = 0.47;
  const top = new THREE.Mesh(new THREE.TorusKnotGeometry(0.16, 0.05, 96, 12), brass);
  top.position.y = 1.0;
  g.add(base, column, top);
  return g;
}

function buildPin() {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xe0473c, roughness: 0.5 });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.8, 12), red);
  post.position.y = 0.4;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 20, 12), red);
  head.position.y = 0.82;
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.22),
    new THREE.MeshBasicMaterial({ map: textTexture("Meet here"), side: THREE.FrontSide }),
  );
  label.position.set(0.34, 0.86, 0);
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(0.62, 0.22),
    new THREE.MeshBasicMaterial({ color: 0x7a2a24, side: THREE.BackSide }),
  );
  back.position.copy(label.position);
  g.add(post, head, label, back);
  return g;
}

function buildPicture() {
  const g = new THREE.Group();
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 0.75),
    new THREE.MeshBasicMaterial({ map: testPictureTexture(), side: THREE.FrontSide }),
  );
  front.position.y = 0.375;
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 0.75),
    new THREE.MeshStandardMaterial({ color: 0x3b4652, side: THREE.BackSide }),
  );
  back.position.y = 0.375;
  g.add(front, back);
  return g;
}

function textTexture(text) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 182;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#e0473c";
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, canvas.width - 14, canvas.height - 14);
  ctx.fillStyle = "#1b2430";
  ctx.font = "bold 84px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A plain test image: colour bars, a grid and an arrow that shows which way is up. */
function testPictureTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext("2d");
  const bars = ["#ffffff", "#ffd400", "#00c8d7", "#00b050", "#d4008f", "#e21b1b", "#1f3fbf", "#111111"];
  bars.forEach((colour, i) => {
    ctx.fillStyle = colour;
    ctx.fillRect((i * canvas.width) / bars.length, 0, canvas.width / bars.length, canvas.height * 0.62);
  });
  ctx.fillStyle = "#20262e";
  ctx.fillRect(0, canvas.height * 0.62, canvas.width, canvas.height * 0.38);
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 3;
  for (let x = 0; x <= canvas.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, canvas.height * 0.62);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 92px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("TEST PICTURE  \u2191", canvas.width / 2, canvas.height * 0.81);
  ctx.lineWidth = 16;
  ctx.strokeStyle = "#ffb547";
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A ring on the floor under the selected item and a line up to it when lifted. */
function createSelectionMarker() {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1, 48),
    new THREE.MeshBasicMaterial({ color: 0xffb547, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.01;
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 1, 8),
    new THREE.MeshBasicMaterial({ color: 0xffb547 }),
  );
  group.add(ring, stem);
  group.visible = false;
  return { group, ring, stem };
}

function placeMarker(item) {
  const radius = Math.max(0.3, item.size * 0.6);
  marker.group.position.set(item.root.position.x, 0, item.root.position.z);
  marker.ring.scale.setScalar(radius);
  marker.stem.visible = item.elevation > 0.02;
  marker.stem.scale.y = Math.max(item.elevation, 0.001);
  marker.stem.position.y = item.elevation / 2;
  marker.group.visible = true;
}

// ---------------------------------------------------------------- selection and card

function select(item) {
  selected = item;
  gesture = null;
  endHandleDrag();
  el.sizeLabel.hidden = true;
  if (!item) {
    marker.group.visible = false;
    el.card.hidden = true;
    el.handle.hidden = true;
    if (placed) {
      setHint("Tap an item to select it");
    }
    return;
  }
  setHint("");
  placeMarker(item);
  el.cardNote.textContent = "";
  el.heightRow.hidden = !(variant.height === "sheet" && item.spec.hasHeight);
  el.card.hidden = false;
  updateCard();
}

function updateCard() {
  if (!selected) {
    return;
  }
  const info = placed ? screenInfo(selected) : null;
  const parts = [`${selected.spec.sizeLabel} ${formatMetres(selected.size)}`];
  if (selected.spec.hasHeight) {
    parts.push(`${formatMetres(selected.elevation)} up`);
  }
  if (info && !info.behind) {
    parts.push(`${formatMetres(info.range)} away`);
  }
  el.cardName.textContent = selected.spec.name;
  el.cardDetail.textContent = parts.join(" \u00b7 ");
  if (!el.heightRow.hidden && document.activeElement !== el.heightSlider) {
    el.heightSlider.value = String(selected.elevation);
  }
  el.heightValue.textContent = formatMetres(selected.elevation);
}

function setHint(text) {
  el.hint.textContent = text;
}

function showNote(text) {
  el.cardNote.textContent = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    el.cardNote.textContent = "";
  }, 1800);
}

// ---------------------------------------------------------------- touches

function onPointerDown(e) {
  if (!placed) {
    return;
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: 0, t0: performance.now() });
  if (pointers.size === 2) {
    beginTwoFinger();
  } else if (pointers.size > 2) {
    // A third finger ends the gesture; none of its fingers becomes a tap.
    gesture = { kind: "spent" };
    el.sizeLabel.hidden = true;
  }
}

function onPointerMove(e) {
  const p = pointers.get(e.pointerId);
  if (!p) {
    return;
  }
  p.x = e.clientX;
  p.y = e.clientY;
  p.moved = Math.max(p.moved, distancePx({ x: p.x0, y: p.y0 }, p));
  if (gesture && gesture.kind === "pinch") {
    updatePinch();
  }
}

function onPointerUp(e) {
  const p = pointers.get(e.pointerId);
  if (!p) {
    return;
  }
  pointers.delete(e.pointerId);
  if (gesture) {
    // The rest of a two-finger gesture never becomes a tap.
    if (pointers.size === 0) {
      endGesture();
    } else {
      gesture.kind = "spent";
      el.sizeLabel.hidden = true;
    }
    return;
  }
  // The farthest the finger went counts, so a drag that returns is no tap.
  if (e.type === "pointerup" && p.moved <= TAP_MAX_MOVE_PX && performance.now() - p.t0 <= TAP_MAX_MS) {
    onTap({ x: p.x, y: p.y });
  }
}

function onTap(point) {
  const under = itemUnder(point);
  const candidates = items.map((item) => {
    const info = screenInfo(item);
    const hidden = !info.behind && isHidden(item.id, info.range, castAt(info));
    return { ...info, hidden, rayHit: item.id === under };
  });
  const id = pickItem(candidates, point, MIN_TAP_RADIUS_PX);
  select(items.find((i) => i.id === id) ?? null);
}

function beginTwoFinger() {
  const [a, b] = [...pointers.values()];
  if (!selected) {
    gesture = { kind: "spent" };
    return;
  }
  if (variant.twofinger === "item") {
    const info = screenInfo(selected);
    const starts = [
      { x: a.x0, y: a.y0 },
      { x: b.x0, y: b.y0 },
    ].map((f) => ({ ...f, onItem: itemUnder(f) === selected.id }));
    if (info.behind || !fingersStartOnItem(info, starts, MIN_TWO_FINGER_RADIUS_PX)) {
      gesture = { kind: "spent" };
      showNote("Start both fingers on the item");
      return;
    }
  }
  gesture = {
    kind: "pinch",
    prevA: { x: a.x, y: a.y },
    prevB: { x: b.x, y: b.y },
    totalTwist: 0,
    startDist: distancePx(a, b),
    startSize: selected.size,
    startYaw: selected.yaw,
  };
  updatePinch();
}

function updatePinch() {
  const [a, b] = [...pointers.values()];
  const size = pinchSize(gesture.startSize, gesture.startDist, distancePx(a, b));
  gesture.totalTwist = addTwist(gesture.totalTwist, gesture.prevA, gesture.prevB, a, b);
  gesture.prevA = { x: a.x, y: a.y };
  gesture.prevB = { x: b.x, y: b.y };
  const twist = twistPastDeadZone(gesture.totalTwist, TWIST_DEAD_ZONE_RAD);
  selected.size = size;
  selected.yaw = yawAfterTwist(gesture.startYaw, twist);
  applyPose(selected);
  const atBound = size <= SIZE_MIN_M || size >= SIZE_MAX_M;
  el.sizeLabel.textContent = atBound ? `${formatMetres(size)} (limit)` : formatMetres(size);
  el.sizeLabel.style.left = `${(a.x + b.x) / 2}px`;
  el.sizeLabel.style.top = `${Math.max(60, Math.min(a.y, b.y) - 56)}px`;
  el.sizeLabel.hidden = false;
}

function endGesture() {
  gesture = null;
  el.sizeLabel.hidden = true;
}

// ---------------------------------------------------------------- height handle

const tmpUp = new THREE.Vector3();

/**
 * Starts a height drag. One finger holds it; the drag remembers where the
 * item's centre and the world's up axis were in view space, so each move
 * solves the lift that moves the centre's image as far as the finger went. Solving
 * against the view at the drag's start, not each frame's, is a choice: the
 * phone's tracking jitters a little every frame, and the lift would jitter
 * with it while the finger holds still.
 */
function onHandleDown(e) {
  e.stopPropagation();
  if (!selected || !handleHolder.claim(e.pointerId)) {
    return;
  }
  el.handle.setPointerCapture(e.pointerId);
  el.handle.classList.add("dragging");
  const cam = viewCamera();
  tmpBox.setFromObject(selected.root).getBoundingSphere(tmpSphere);
  tmpV.copy(tmpSphere.center).applyMatrix4(cam.matrixWorldInverse);
  tmpUp.set(0, 1, 0).transformDirection(cam.matrixWorldInverse);
  const projY = cam.projectionMatrix.elements[5];
  handleDrag = {
    pointerId: e.pointerId,
    item: selected,
    startY: e.clientY,
    startElevation: selected.elevation,
    centre: { y: tmpV.y, z: tmpV.z },
    up: { y: tmpUp.y, z: tmpUp.z },
    projY,
    startNdcY: (projY * tmpV.y) / -tmpV.z,
  };
}

function onHandleMove(e) {
  if (!handleDrag || !handleHolder.holds(e.pointerId)) {
    return;
  }
  const d = handleDrag;
  const target = ndcYAfterDrag(d.startNdcY, e.clientY - d.startY, window.innerHeight);
  const lift = liftForScreenY(d.centre, d.up, d.projY, target);
  if (lift !== null) {
    setElevation(d.item, d.startElevation + lift);
  }
}

function onHandleUp(e) {
  if (handleDrag && handleHolder.holds(e.pointerId)) {
    endHandleDrag();
  }
}

function endHandleDrag() {
  if (!handleDrag) {
    return;
  }
  handleHolder.release(handleDrag.pointerId);
  handleDrag = null;
  el.handle.classList.remove("dragging");
}
