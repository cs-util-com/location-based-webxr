// One world for the pages, real or simulated: a scene, a camera and the ray
// through the middle of the screen.
//
// - Real: an AR session on a phone, started by a tap (`startAr`).
// - Simulated: a furnished room and a camera that is moved by hand, for a
//   desktop and for phones without AR. It runs from the start.
import * as THREE from 'three';

import { bellCurve } from './simulate.js';
import { buildRoom } from './room.js';
import { ROOM, TRUE_POINTS } from './room-points.js';
import { SETTINGS } from './settings.js';
import { angleDeg, distance, mean, unit } from './vec.js';

const FOV_DEG = 60;
const EYE_M = 1.6;
const WALK_M_S = 1.2;
const WALK_KEYS = {
  KeyW: [0, 0, -1],
  ArrowUp: [0, 0, -1],
  KeyS: [0, 0, 1],
  ArrowDown: [0, 0, 1],
  KeyA: [-1, 0, 0],
  ArrowLeft: [-1, 0, 0],
  KeyD: [1, 0, 0],
  ArrowRight: [1, 0, 0],
  KeyE: [0, 1, 0],
  KeyQ: [0, -1, 0],
};

/** Whether this browser can start an AR session; never throws. */
export async function canStartAr() {
  try {
    return Boolean(await navigator.xr?.isSessionSupported('immersive-ar'));
  } catch {
    return false;
  }
}

/**
 * @param root the element the picture goes into, filling it
 * @param overlay the page's controls; the AR session shows them too
 * @param onFrame called with `{ timeMs, dtMs }` before each picture is drawn
 * Throws when the browser has no WebGL.
 */
export function createStage({
  root = document.body,
  overlay,
  settings = SETTINGS,
  onFrame = () => {},
}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.xr.enabled = true;
  const canvas = renderer.domElement;
  canvas.style.cssText =
    'position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none';
  root.prepend(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.05, 100);
  const room = buildRoom();
  // The room has its own lights; in AR the page's things need one too.
  const arLight = new THREE.HemisphereLight(0xffffff, 0x888888, 3);
  arLight.visible = false;
  scene.add(room, arLight);

  const events = new EventTarget();
  const emit = (name, detail = {}) =>
    events.dispatchEvent(new CustomEvent(name, { detail }));

  let session = null;
  let epoch = 0;
  let isLost = false;
  /** The pose of the latest picture, or null while the tracking is lost. */
  let pose = null;
  let trail = [];
  let largestStepM = 0;
  let lastTime = null;

  const walker = createWalker(canvas, settings, (at) => {
    if (!session) emit('tap', at);
  });

  function resize() {
    if (session) return;
    const { clientWidth, clientHeight } = canvas;
    renderer.setSize(clientWidth, clientHeight, false);
    camera.fov = FOV_DEG;
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  function moveFrame(reason, data = {}) {
    epoch++;
    trail = [];
    emit('frameMoved', { reason, epoch, ...data });
  }
  function setLost(next) {
    if (next === isLost) return;
    isLost = next;
    trail = [];
    emit(next ? 'trackingLost' : 'trackingBack');
    // Found again, the phone may believe it is somewhere else.
    if (!next) moveFrame('tracking-back');
  }

  /** Reads the ray from the live projection, not from an assumed axis. */
  function takePose(timeMs) {
    const at = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const turn = new THREE.Quaternion().setFromRotationMatrix(
      camera.matrixWorld
    );
    const direction = new THREE.Vector3(0, 0, 0.5)
      .applyMatrix4(camera.projectionMatrixInverse)
      .transformDirection(camera.matrixWorld);
    const axis = new THREE.Vector3(0, 0, -1).applyQuaternion(turn);
    if (!session) at.add(walker.reportedError(timeMs));
    const next = {
      origin: at.toArray(),
      direction: direction.toArray(),
      axis: axis.toArray(),
      orientation: turn.toArray(),
      projection: camera.projectionMatrix.toArray(),
      timeMs,
    };
    const last = trail.at(-1);
    if (last) {
      const stepM = distance(last.origin, next.origin);
      largestStepM = Math.max(largestStepM, stepM);
      if (stepM > settings.jumpM && timeMs - last.timeMs < 100) {
        moveFrame('jump', { stepM });
      }
    }
    trail.push(next);
    while (timeMs - trail[0].timeMs > settings.steadyMs) trail.shift();
    pose = next;
  }

  function showArCamera(frame) {
    const space = renderer.xr.getReferenceSpace();
    const viewer = space && frame?.getViewerPose(space);
    if (!viewer || viewer.emulatedPosition) return false;
    const [view] = viewer.views;
    camera.matrixWorld.fromArray(view.transform.matrix);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    camera.matrixWorld.decompose(
      camera.position,
      camera.quaternion,
      camera.scale
    );
    camera.projectionMatrix.fromArray(view.projectionMatrix);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    return true;
  }

  renderer.setAnimationLoop((timeMs, frame) => {
    const dtMs = lastTime === null ? 0 : timeMs - lastTime;
    lastTime = timeMs;
    let isSeen = !walker.isBlind;
    if (session) {
      isSeen = showArCamera(frame);
      // Nothing is lost before the first pose came in.
      if (!isSeen && !pose) return;
    } else {
      walker.place(camera, dtMs, timeMs);
    }
    setLost(!isSeen);
    if (isSeen) takePose(timeMs);
    onFrame({ timeMs, dtMs });
    renderer.render(scene, camera);
  });

  // A tap on a control is no tap on the world.
  overlay?.addEventListener('beforexrselect', (e) => {
    if (e.target.closest('button, a, input, select, summary, [data-no-tap]')) {
      e.preventDefault();
    }
  });

  function changeWorld(next) {
    session = next;
    room.visible = !next;
    arLight.visible = Boolean(next);
    pose = null;
    isLost = false;
    lastTime = null;
    largestStepM = 0;
    moveFrame(next ? 'ar-started' : 'ar-ended');
    emit('worldChanged', { isAr: Boolean(next) });
  }

  /** Starts AR; call it from a tap. Rejects with the browser's reason. */
  async function startAr() {
    if (session) return;
    if (!navigator.xr) throw new Error('This browser has no AR.');
    const started = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['dom-overlay'],
      optionalFeatures: ['local-floor'],
      domOverlay: { root: overlay },
    });
    try {
      const type = await started.requestReferenceSpace('local-floor').then(
        () => 'local-floor',
        () => 'local'
      );
      renderer.xr.setReferenceSpaceType(type);
      await renderer.xr.setSession(started);
      changeWorld(started);
      started.addEventListener('end', () => {
        changeWorld(null);
        resize();
      });
      renderer.xr
        .getReferenceSpace()
        .addEventListener('reset', () => moveFrame('reset'));
      started.addEventListener('select', () => emit('tap', {}));
    } catch (error) {
      await started.end().catch(() => {});
      throw error;
    }
  }

  const angleOff = (a) => angleDeg(a.direction, a.axis);
  const currentRay = () =>
    pose && !isLost
      ? { ...pose, offAxisDeg: angleOff(pose), epoch, isAr: Boolean(session) }
      : null;

  return {
    scene,
    camera,
    renderer,
    settings,
    /** Events: tap, trackingLost, trackingBack, frameMoved, worldChanged. */
    on: (name, listener) =>
      events.addEventListener(name, (e) => listener(e.detail)),
    startAr,
    endAr: () => session?.end(),
    isAr: () => Boolean(session),
    isTrackingLost: () => isLost,
    /** The size of the picture in CSS pixels. */
    size: () => ({ width: canvas.clientWidth, height: canvas.clientHeight }),

    /** The ray through the middle of the screen, or null without tracking. */
    currentRay,
    /** The same for a shot: with the largest step since the last shot. */
    fireRay() {
      const ray = currentRay();
      if (!ray) return null;
      const fired = { ...ray, largestStepM };
      largestStepM = 0;
      return fired;
    },
    /** How still the view was over the last moment. */
    steadiness() {
      if (!trail.length || isLost) {
        return { isMoving: true, turnDeg: null, moveM: null };
      }
      const ahead = unit(mean(trail.map((p) => p.direction)));
      const middle = mean(trail.map((p) => p.origin));
      const turnDeg = Math.max(
        ...trail.map((p) => angleDeg(p.direction, ahead))
      );
      const moveM = Math.max(...trail.map((p) => distance(p.origin, middle)));
      const isLong =
        trail.at(-1).timeMs - trail[0].timeMs > settings.steadyMs / 2;
      const isMoving =
        !isLong || turnDeg > settings.steadyDeg || moveM > settings.steadyM;
      return { isMoving, turnDeg, moveM };
    },

    // Simulated room only.
    truePoints: TRUE_POINTS,
    /** Stands the camera somewhere and aims it exactly at a point. */
    lookFrom(position, target) {
      walker.lookFrom(position, target);
      trail = [];
    },
    /** Plays an event for a try: 'lost', 'back' or 'reset'. */
    simulate(what) {
      if (session) return;
      if (what === 'reset') moveFrame('reset');
      else walker.isBlind = what === 'lost';
    },
  };
}

/** The hand and feet of the simulated room. */
function createWalker(canvas, settings, onTap) {
  const position = new THREE.Vector3(0, EYE_M, 1.8);
  const look = new THREE.Euler(-0.25, 0, 0, 'YXZ');
  const pressed = new Set();
  const fingers = new Map();
  let tap = null;
  const wobble = createWobble([1.3, 3.1, 6.7]);
  const drift = createWobble([0.11, 0.23, 0.37]);

  function walk(right, up, back) {
    const step = new THREE.Vector3(right, 0, back).applyEuler(
      new THREE.Euler(0, look.y, 0)
    );
    const [x, z] = [ROOM.width / 2 - 0.2, ROOM.depth / 2 - 0.1];
    position.x = THREE.MathUtils.clamp(position.x + step.x, -x, x);
    position.z = THREE.MathUtils.clamp(position.z + step.z, -z, z);
    position.y = THREE.MathUtils.clamp(position.y + up, 0.3, 2.3);
  }

  window.addEventListener('keydown', (e) => {
    const isTyping = e.target.closest?.('input, textarea, select');
    if (!WALK_KEYS[e.code] || isTyping || e.ctrlKey || e.metaKey) return;
    pressed.add(e.code);
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => pressed.delete(e.code));
  window.addEventListener('blur', () => pressed.clear());

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    tap =
      fingers.size === 1
        ? { x: e.clientX, y: e.clientY, atMs: e.timeStamp }
        : null;
  });
  canvas.addEventListener('pointermove', (e) => {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const [dx, dy] = [e.clientX - last[0], e.clientY - last[1]];
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 8) tap = null;
    // The start of a drag belongs to it, so a tap does not turn the view.
    if (tap) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size > 1) {
      // Two fingers pull the floor; each of them brings half of the way.
      walk(-dx * 0.005, 0, -dy * 0.005);
      return;
    }
    // The picture sticks to the finger.
    const perPixel =
      THREE.MathUtils.degToRad(FOV_DEG) / Math.max(1, canvas.clientHeight);
    look.y += dx * perPixel;
    look.x = THREE.MathUtils.clamp(look.x + dy * perPixel, -1.5, 1.5);
  });
  const lift = (e) => {
    fingers.delete(e.pointerId);
    if (tap && e.type === 'pointerup' && e.timeStamp - tap.atMs < 400) {
      onTap({ x: tap.x, y: tap.y });
    }
    tap = null;
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);

  return {
    isBlind: false,
    place(camera, dtMs, timeMs) {
      const way = (Math.min(dtMs, 100) / 1000) * WALK_M_S;
      for (const code of pressed) {
        const [right, up, back] = WALK_KEYS[code];
        walk(right * way, up * way, back * way);
      }
      const shake = THREE.MathUtils.degToRad(settings.tremorDeg);
      const [x, y] = wobble(timeMs);
      camera.position.copy(position);
      camera.rotation.set(look.x + x * shake, look.y + y * shake, 0, 'YXZ');
      camera.scale.set(1, 1, 1);
      camera.updateMatrixWorld();
    },
    /** What the tracking would get wrong about where the phone is. */
    reportedError: (timeMs) =>
      new THREE.Vector3(...drift(timeMs)).multiplyScalar(
        settings.positionNoiseM
      ),
    lookFrom(from, target) {
      position.set(...from);
      const [x, y, z] = target.map((v, i) => v - from[i]);
      look.set(Math.atan2(y, Math.hypot(x, z)), Math.atan2(-x, -z), 0, 'YXZ');
    },
  };
}

/** Three smooth random numbers with a root mean square of 1 each. */
function createWobble(speedsHz) {
  const random = bellCurve(Math.floor(Math.random() * 2 ** 31));
  const phases = [0, 1, 2].map(() => speedsHz.map(() => random() * 10));
  const height = Math.sqrt(2 / speedsHz.length);
  return (timeMs) =>
    phases.map((starts) =>
      starts.reduce(
        (sum, start, i) =>
          sum +
          height *
            Math.sin(start + (timeMs / 1000) * speedsHz[i] * 2 * Math.PI),
        0
      )
    );
}
