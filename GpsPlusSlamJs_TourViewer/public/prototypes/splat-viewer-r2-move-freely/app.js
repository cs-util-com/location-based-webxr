/**
 * Three ways to move freely through a saved splat, to be compared by hand.
 *
 * - thumbs: the left thumb moves, the right one looks
 * - glide: one finger looks; held still it glides ahead
 * - turn: the place is turned in the hand
 *
 * A double tap goes to what was tapped, in all three. Address: ?way=thumbs|glide|turn.
 */
import { buildDemoPackage, readPackage } from '../splat-viewer-shared/splat-demo-package.mjs';
import { hasWebGl2, Stage } from '../splat-viewer-r1-b-walk-it-again/stage.js';
import { axesOf, hitBy, kept, moved, pointsOf, reachOf, turned, turnedRound } from './move.js';

const $ = (id) => document.getElementById(id);
const view = $('view');
const touch = matchMedia('(pointer: coarse)').matches;
/** More splats than this at once are too many for a phone. */
const MOST_SPLATS = touch ? 800_000 : 2_400_000;
const HOLD_MS = 280;
const STILL_PX = 8;
const STICK_PX = 64;
/** Round something farther away a small turn throws one out of the place. */
const MOST_PIVOT_M = 8;

const HINTS = {
  thumbs: 'Left thumb moves, right thumb looks. You go where you look, so look up to rise.',
  glide: 'Drag to look. Hold still to glide ahead. Two fingers move sideways and up, or closer.',
  turn: 'Drag to turn the place. Two fingers move it, or bring it closer. Tap a thing twice to turn around it.',
};
const KEY_HINT = ' On a keyboard: W A S D, Q and E for down and up.';

let stage = null;
let place = null; // { points, middle, far, walk }
let want = null;
let at = null;
let way = null;
/** Metres to the point that is turned round. */
let pivotM = 2;
let awake = false;
let last = 0;
const fingers = new Map();
const held = new Set();
let stick = null; // { id, x, y, dx, dy }
let glide = null; // { id, x, y, speed }
let tap = null;
let pair = null;
let homeBound = false;

const used = { thumbs: 0, glide: 0, turn: 0 };
const notes = [];
let frames = { count: 0, ms: 0, longest: 0 };

/* ---------- opening ---------- */

function say(words) {
  $('open-say').textContent = words;
}

const poseOf = ({ position, look }) => ({
  p: [...position],
  yaw: Math.atan2(-look[0], -look[2]),
  pitch: Math.atan2(look[1], Math.hypot(look[0], look[2])),
});

/** The places of the recorded walk with the way the camera looked there. */
function walkOf({ manifest, path }) {
  if (path === null) return [];
  const line = Array.isArray(manifest.line) ? manifest.line.flat() : [];
  if (line.length > 0 && line.every((q) => Array.isArray(q?.look))) return line.map(poseOf);
  return path.slice(0, -1).map(([x, y, z], i) => {
    const next = path[i + 1];
    return poseOf({ position: [x, y, z], look: [next[0] - x, 0, next[2] - z] });
  });
}

async function open(load) {
  if (!hasWebGl2()) return say('This browser cannot draw 3D pictures (no WebGL 2).');
  say('Opening ...');
  try {
    const file = await load();
    stage?.dispose();
    document.body.dataset.phase = 'view';
    const css = getComputedStyle(document.documentElement);
    stage = new Stage(view, {
      pixelRatio: Math.min(devicePixelRatio, 1.5),
      onDirty: wake,
      onLost: () => leave('The graphics card gave up. Open the file again.'),
    });
    stage.setSky({
      high: css.getPropertyValue('--sky-high').trim(),
      low: css.getPropertyValue('--sky-low').trim(),
      ground: css.getPropertyValue('--sky-ground').trim(),
    });
    const points = [];
    let splats = 0;
    for (const { info, ply } of file.stretches) {
      if (ply === null) continue;
      // Read first: the renderer may take the bytes over.
      const read = pointsOf(ply);
      if (splats > 0 && splats + read.count > MOST_SPLATS) break;
      splats += read.count;
      points.push(...read.points);
      await stage.add(info.number, ply);
      stage.setOpacity(info.number, 1);
    }
    place = { points, ...reachOf(points), walk: walkOf(file) };
    want = place.walk[0] ?? moved({ p: place.middle, yaw: 0, pitch: -0.4 }, { ahead: -2 * place.far });
    at = want;
    pivotM = pivotAhead(want);
    notes.push(`${splats} splats, reach ${place.far.toFixed(1)} m, walk of ${place.walk.length} places`);
    choose(new URLSearchParams(location.search).get('way') ?? 'thumbs');
    wake();
  } catch (error) {
    console.error(error);
    leave(error?.name === 'PackageError' ? error.message : 'This file could not be opened.');
  }
}

function leave(words) {
  stage?.dispose();
  stage = null;
  place = null;
  document.body.dataset.phase = 'empty';
  say(words);
}

$('choose').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) open(() => readPackage(file));
});
$('example').addEventListener('click', () => open(async () => buildDemoPackage()));

/* ---------- which way ---------- */

function choose(name) {
  way = Object.hasOwn(HINTS, name) ? name : 'thumbs';
  letAllGo();
  for (const button of $('ways').children) {
    button.setAttribute('aria-checked', String(button.dataset.way === way));
  }
  $('hint').textContent = HINTS[way] + (touch ? '' : KEY_HINT);
  $('hint').classList.remove('gone');
  if (way === 'turn') pivotM = pivotAhead(want);
}
for (const button of $('ways').children) {
  button.addEventListener('click', () => {
    choose(button.dataset.way);
    wake();
  });
}

/** How far ahead the middle of the picture stands, for turning round it. */
const pivotAhead = (pose) =>
  Math.min(MOST_PIVOT_M, hitBy(place.points, pose.p, axesOf(pose).ahead) ?? Math.max(1, place.far * 0.6));

/** Any step by hand: the way back ends, and nobody leaves the place. */
function step(pose) {
  homeBound = false;
  want = kept(pose, place.middle, Math.max(4, place.far * 3));
  wake();
}

/* ---------- fingers ---------- */

const height = () => Math.max(1, view.clientHeight);
/** m/s: in a small room a walking pace goes through the wall in a second. */
const topSpeed = () => Math.min(5, Math.max(0.5, place.far * 0.3));

const look = (dx, dy) => step(turned(want, (dx * 2.6) / height(), (dy * 1.7) / height()));
const turnIt = (dx, dy) => step(turnedRound(want, pivotM, (-dx * 4) / height(), (-dy * 3) / height()));

const twoOf = () => {
  const [a, b] = [...fingers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
};

function byTwo(before, now) {
  const closer = Math.log(now.apart / before.apart);
  if (way === 'turn') {
    // What is turned stays under the fingers.
    const span = (2 * pivotM * Math.tan((stage.camera.fov * Math.PI) / 360)) / height();
    const far = Math.min(Math.max(0.3, pivotM * Math.exp(-closer)), Math.max(4, place.far * 3));
    const pulled = moved(want, {
      ahead: pivotM - far,
      right: -(now.x - before.x) * span,
      up: (now.y - before.y) * span,
    });
    pivotM = far;
    step(pulled);
    return;
  }
  const metres = (topSpeed() * 2) / height();
  step(
    moved(want, {
      ahead: closer * topSpeed() * 1.5,
      right: -(now.x - before.x) * metres,
      up: (now.y - before.y) * metres,
    }),
  );
}

function showStick() {
  $('stick').hidden = stick === null;
  if (stick === null) return;
  $('stick').style.left = `${stick.x}px`;
  $('stick').style.top = `${stick.y}px`;
  $('stick').firstElementChild.style.transform = `translate(${stick.dx * STICK_PX}px, ${stick.dy * STICK_PX}px)`;
}
function showGlide() {
  $('glide').hidden = glide === null;
  if (glide === null) return;
  $('glide').style.left = `${glide.x}px`;
  $('glide').style.top = `${glide.y}px`;
}

view.addEventListener('pointerdown', (event) => {
  if (stage === null || place === null || event.button > 0) return;
  view.setPointerCapture(event.pointerId);
  const finger = { x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, at: performance.now(), moved: false };
  fingers.set(event.pointerId, finger);
  if (way === 'thumbs' && event.pointerType !== 'mouse') {
    if (stick === null && event.clientX < view.clientWidth / 2) {
      stick = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
      showStick();
    }
    return;
  }
  glide = null;
  showGlide();
  pair = fingers.size === 2 ? twoOf() : null;
  if (way === 'glide' && fingers.size === 1) {
    setTimeout(() => {
      if (fingers.get(event.pointerId) !== finger || finger.moved || fingers.size !== 1 || way !== 'glide') return;
      finger.moved = true;
      glide = { id: event.pointerId, x: finger.x, y: finger.y, speed: 0 };
      showGlide();
      wake();
    }, HOLD_MS);
  }
});

view.addEventListener('pointermove', (event) => {
  const finger = fingers.get(event.pointerId);
  if (finger === undefined || place === null) return;
  const [dx, dy] = [event.clientX - finger.x, event.clientY - finger.y];
  if (stick?.id === event.pointerId) {
    const [x, y] = [event.clientX - stick.x, event.clientY - stick.y];
    const by = Math.max(STICK_PX, Math.hypot(x, y));
    stick = { ...stick, dx: x / by, dy: y / by };
    if (Math.hypot(x, y) > STILL_PX) finger.moved = true;
    showStick();
    wake();
    return;
  }
  if (!finger.moved) {
    if (Math.hypot(event.clientX - finger.x0, event.clientY - finger.y0) < STILL_PX) return;
    finger.moved = true;
  }
  Object.assign(finger, { x: event.clientX, y: event.clientY });
  if (glide?.id === event.pointerId) {
    glide = { ...glide, x: finger.x, y: finger.y };
    showGlide();
  }
  if (fingers.size === 2 && pair !== null) {
    const now = twoOf();
    byTwo(pair, now);
    pair = now;
    return;
  }
  // A finger left over from two starts nothing.
  if (fingers.size > 1 && way !== 'thumbs') return;
  if (way === 'turn') turnIt(dx, dy);
  else look(dx, dy);
});

function up(event) {
  const finger = fingers.get(event.pointerId);
  if (!fingers.delete(event.pointerId)) return;
  if (stick?.id === event.pointerId) stick = null;
  if (glide?.id === event.pointerId) glide = null;
  pair = null;
  showStick();
  showGlide();
  for (const f of fingers.values()) f.moved = true;
  const now = performance.now();
  if (event.type === 'pointerup' && !finger.moved && now - finger.at < HOLD_MS && fingers.size === 0) {
    const twice = tap !== null && now - tap.at < 380 && Math.hypot(tap.x - finger.x, tap.y - finger.y) < 40;
    tap = twice ? null : { x: finger.x, y: finger.y, at: now };
    if (twice) goTo(finger);
  }
  wake();
}
view.addEventListener('pointerup', up);
view.addEventListener('pointercancel', up);
view.addEventListener('contextmenu', (event) => event.preventDefault());

function letAllGo() {
  fingers.clear();
  held.clear();
  stick = null;
  glide = null;
  pair = null;
  tap = null;
  showStick();
  showGlide();
}

/** Turns to the tapped thing and goes most of the way to it. */
function goTo({ x, y }) {
  const tall = Math.tan((stage.camera.fov * Math.PI) / 360);
  const side = ((x / view.clientWidth) * 2 - 1) * tall * stage.camera.aspect;
  const over = (1 - (y / view.clientHeight) * 2) * tall;
  const { ahead, right } = axesOf(at);
  // Up in the picture is not straight up when one looks up or down.
  const top = [Math.sin(at.yaw) * Math.sin(at.pitch), Math.cos(at.pitch), Math.cos(at.yaw) * Math.sin(at.pitch)];
  const long = Math.hypot(1, side, over);
  const ray = ahead.map((v, i) => (v + right[i] * side + top[i] * over) / long);
  const far = hitBy(place.points, at.p, ray);
  if (far === null) return;
  const facing = { p: at.p, yaw: Math.atan2(-ray[0], -ray[2]), pitch: Math.asin(ray[1]) };
  const keep = way === 'turn' ? Math.max(0.8, far * 0.6) : Math.max(0.6, far * 0.35);
  pivotM = Math.min(far, keep);
  step(moved(facing, { ahead: far - pivotM }));
  notes.push(`double tap: ${far.toFixed(1)} m away (${way})`);
}

/* ---------- mouse wheel and keys ---------- */

addEventListener(
  'wheel',
  (event) => {
    if (place === null) return;
    event.preventDefault();
    const by = -event.deltaY * (event.deltaMode === 1 ? 33 : 1);
    if (way === 'turn') {
      const far = Math.min(Math.max(0.3, pivotM * Math.exp(-by * 0.001)), Math.max(4, place.far * 3));
      const ahead = pivotM - far;
      pivotM = far;
      step(moved(want, { ahead }));
    } else step(moved(want, { ahead: by * 0.0012 * topSpeed() }));
  },
  { passive: false },
);
const KEYS = {
  w: ['ahead', 1], s: ['ahead', -1], d: ['right', 1], a: ['right', -1], e: ['up', 1], q: ['up', -1],
  arrowup: ['ahead', 1], arrowdown: ['ahead', -1], arrowleft: ['yaw', 1], arrowright: ['yaw', -1],
};
addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (place === null || event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(KEYS, key)) return;
  event.preventDefault();
  held.add(key);
  wake();
});
addEventListener('keyup', (event) => held.delete(event.key.toLowerCase()));
addEventListener('blur', letAllGo);

/* ---------- the way back ---------- */

const nearestOnWalk = () =>
  place.walk.reduce((best, q) => {
    const far = Math.hypot(...q.p.map((v, i) => v - want.p[i]));
    return best === null || far < best.far ? { q, far } : best;
  }, null);

$('home').addEventListener('click', () => {
  const { q } = nearestOnWalk();
  step(q);
  homeBound = true;
  if (way === 'turn') pivotM = pivotAhead(q);
});

/* ---------- one frame ---------- */

function wake() {
  if (awake || stage === null || place === null) return;
  awake = true;
  requestAnimationFrame(frame);
}

function onHands(dt) {
  const speed = topSpeed();
  if (stick !== null) {
    // A little push is slow, all of it is fast.
    const push = Math.hypot(stick.dx, stick.dy);
    const pace = push < 0.12 ? 0 : push * speed * dt;
    if (pace > 0) step(moved(want, { ahead: -stick.dy * pace, right: stick.dx * pace }));
  }
  if (glide !== null) {
    glide.speed = Math.min(speed, glide.speed + speed * 1.2 * dt);
    step(moved(want, { ahead: glide.speed * dt }));
  }
  if (held.size > 0) {
    const by = { ahead: 0, right: 0, up: 0, yaw: 0 };
    for (const key of held) by[KEYS[key][0]] += KEYS[key][1];
    const metres = speed * dt;
    step(
      moved(way === 'turn' ? turnedRound(want, pivotM, -by.yaw * 1.4 * dt, 0) : turned(want, by.yaw * 1.4 * dt, 0), {
        ahead: by.ahead * metres,
        right: by.right * metres,
        up: by.up * metres,
      }),
    );
  }
}

const turnOf = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

function ease(dt) {
  const far = Math.hypot(...want.p.map((v, i) => v - at.p[i]));
  // By hand the picture sticks to the finger; a way of its own takes a second.
  const by = 1 - Math.exp(-dt * (homeBound || far > 0.6 ? 4 : 14));
  const turn = turnOf(at.yaw, want.yaw);
  if (far < 0.002 && Math.abs(turn) < 0.0008 && Math.abs(want.pitch - at.pitch) < 0.0008) {
    at = want;
    homeBound = false;
    return false;
  }
  at = {
    p: at.p.map((v, i) => v + (want.p[i] - v) * by),
    yaw: at.yaw + turn * by,
    pitch: at.pitch + (want.pitch - at.pitch) * by,
  };
  return true;
}

function frame(now) {
  awake = false;
  if (stage === null || place === null) return;
  const ms = last === 0 ? 16 : now - last;
  const dt = Math.min(0.1, ms / 1000);
  last = now;
  onHands(dt);
  const moving = ease(dt);
  stage.draw(at, { lift: 0, person: null });
  const off = nearestOnWalk();
  $('home').hidden = off === null || homeBound || off.far < Math.min(0.7, place.far * 0.25);
  const busy = moving || stick !== null || glide !== null || held.size > 0;
  if (busy) {
    used[way] += dt;
    frames = { count: frames.count + 1, ms: frames.ms + ms, longest: Math.max(frames.longest, ms) };
    if (used[way] > 6) $('hint').classList.add('gone');
    wake();
  } else {
    last = 0;
    if (!stage.settled) wake();
  }
}

addEventListener('resize', () => {
  stage?.resize();
  wake();
});

$('log').addEventListener('click', async () => {
  const words = [
    `move freely, ${innerWidth} x ${innerHeight}, pixel ratio ${devicePixelRatio.toFixed(2)}`,
    ...notes,
    `seconds moved: ${Object.entries(used).map(([name, s]) => `${name} ${s.toFixed(0)}`).join(', ')}`,
    `frames a second while moving: ${((frames.count * 1000) / Math.max(1, frames.ms)).toFixed(0)} (longest ${frames.longest.toFixed(0)} ms)`,
    navigator.userAgent,
  ].join('\n');
  try {
    await navigator.clipboard.writeText(words);
    $('log').textContent = 'Copied';
  } catch {
    $('log').textContent = 'Copying failed';
  }
  setTimeout(() => ($('log').textContent = 'Copy log'), 2000);
});
