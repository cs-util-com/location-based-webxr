/**
 * Walk it again: the walk's rules. Where the person is (metres along the
 * line), how they turn, step aside and rise, what is loaded, and what the
 * page says. stage.js draws, line.js holds the line, words.js the copy.
 *
 * Address: ?state= (see STATES), &line=guess, &reach=wide, &m=<metres>,
 * &theme=light|dark, &edges=0, &px=<pixel ratio>, &density=<splats>.
 */
import { buildDemoPackage, packageFile, PackageError, readPackage } from '../splat-viewer-shared/splat-demo-package.mjs';
import { guessStretch, joinGuesses, placeAt, readPoints, smoothPiece } from './line.js';
import { hasWebGl2, Stage } from './stage.js';
import { longOf, lookOf, reasonsOf, REFUSALS, seamWords, tipOf, wordOf } from './words.js';

const STATES = [
  ['empty', 'Nothing opened'],
  ['drag', 'A file over the page'],
  ['opening', 'Opening the file'],
  ['loading', 'First stretch shown, others loading'],
  ['one', 'One stretch'],
  ['walking', 'Walking by itself'],
  ['whole', 'The whole walk'],
  ['weak', 'A weak stretch'],
  ['poor', 'A poor stretch'],
  ['card', 'About a stretch'],
  ['missing', 'A missing stretch'],
  ['away', 'Looked away'],
  ['end', 'The end'],
  ['not-a-package', 'Not a package'],
  ['practice', 'A practice file'],
  ['newer', 'A newer file'],
  ['damaged', 'A damaged file'],
  ['unfinished', 'An empty file'],
  ['no-webgl', 'No WebGL 2'],
  ['lost', 'Graphics lost'],
];

const params = new URLSearchParams(location.search);
const wish = params.get('state') ?? 'empty';
const $ = (id) => document.getElementById(id);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const coarse = matchMedia('(pointer: coarse)');

const PACE = 1.2; // m/s: a slow walk
/** The self-walk slows down in a bend so that the view never swings round
 *  faster than this (rad/s, about 20 degrees). */
const TURN_RATE = 0.35;
const TOP_SPEED = 5; // m/s: a swipe never throws the view faster than this
const SIDE_STEP = 0.7; // m: one step
const SEAM = 2; // m each side of a seam over which one stretch turns into the next
const WARN_AHEAD = 6; // m before a worse stretch that its name appears
/** Splats kept ready at once. The rest is loaded again when it is near. */
const BUDGET = coarse.matches ? 800_000 : 2_400_000;
const UP = -0.9;

if (params.has('theme')) document.documentElement.dataset.theme = params.get('theme');

let stage = null;
let walk = null; // the opened walk, see begin()
let busy = 0; // which opening is the latest: an older one gives up
let awake = false;
let lastTime = 0;
let lastMoved = -1e9;
let auto = null; // null | { speed, nextStep }
let lift = { now: 0, want: 0, pinned: false };
let look = { yaw: 0, pitch: 0, side: 0, wantYaw: 0, wantPitch: 0, wantSide: 0 };
let me = { m: 0, want: 0, speed: 0 };
let blink = 0;
let hinted = { move: false, rise: false };
let noteUntil = 0;
const held = new Set();
let frozen = false; // only for a picture taken while walking

// ---------------------------------------------------------------- opening

function refuse(kind, fileName = '') {
  busy++;
  closeStage();
  const words = REFUSALS[kind] ?? REFUSALS.damaged;
  $('refusal-title').textContent = words.title;
  $('refusal-text').textContent = words.text;
  $('refusal-file').textContent = fileName;
  $('refusal-action').textContent = words.action ?? '';
  $('refusal-action').hidden = words.action === null;
  $('refusal').dataset.kind = kind;
  $('refusal').hidden = false;
  document.body.dataset.phase = 'refused';
}

function closeStage() {
  stage?.dispose();
  stage = null;
}

function veil(words, percent = null) {
  $('veil-words').textContent = words;
  $('veil-bar').hidden = percent === null;
  $('veil-bar').style.setProperty('--done', `${percent ?? 0}%`);
  $('veil').style.opacity = '1';
}

/** The file with every read counted, so that opening shows real progress
 *  without a change to the reader. */
function counted(file, onRead) {
  const wrapPart = (part) => ({
    size: part.size,
    slice: (a, b) => wrapPart(part.slice(a, b)),
    stream: () =>
      part.stream().pipeThrough(
        new TransformStream({
          transform(chunk, out) {
            onRead(chunk.byteLength);
            out.enqueue(chunk);
          },
        }),
      ),
    arrayBuffer: async () => {
      const bytes = await part.arrayBuffer();
      onRead(bytes.byteLength);
      return bytes;
    },
  });
  return wrapPart(file);
}

async function openFile(file) {
  if (!hasWebGl2()) return refuse('no-webgl');
  const mine = ++busy;
  closeCard();
  closeStage();
  $('refusal').hidden = true;
  delete document.body.dataset.known;
  document.body.dataset.phase = 'reading';
  veil('Opening your walk');
  let read = 0;
  try {
    const pkg = await readPackage(
      counted(file, (n) => {
        read += n;
        if (mine === busy) veil('Opening your walk', Math.min(99, Math.round((100 * read) / file.size)));
      }),
    );
    if (mine === busy) await begin(pkg, mine);
  } catch (error) {
    if (mine !== busy) return;
    let kind = error instanceof PackageError ? error.kind : 'damaged';
    // A zip that was cut off has lost its table at the end, and the reader
    // then takes it for no zip at all. Its first bytes still say zip.
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (kind === 'not-a-package' && error.message.includes('not a zip') && head[0] === 0x50 && head[1] === 0x4b) kind = 'damaged';
    if (!(error instanceof PackageError)) console.warn(error);
    refuse(kind, file.name ?? '');
  }
}

/** Turns a package into a walk: a line, stretches with a state, and the
 *  parts of the line somebody can stand on. */
async function begin(pkg, mine) {
  const stretches = pkg.stretches.map(({ info, ply }, i) => ({
    key: i,
    info,
    ply,
    state: ply === null ? 'missing' : 'waiting',
    count: 0,
    farReach: false,
  }));
  let lines;
  const guesses = [];
  for (const s of stretches) {
    let points = [];
    if (s.ply !== null) {
      try {
        ({ count: s.count, points } = readPoints(s.ply));
      } catch {
        throw new PackageError('damaged', `Stretch ${s.info.number} is damaged.`);
      }
    }
    const length = s.info.toM - s.info.fromM;
    const line = pkg.path === null && points.length > 0 ? guessStretch(points, length) : null;
    if (pkg.path === null && line === null) s.state = 'missing';
    guesses.push({ fromM: s.info.fromM, toM: s.info.toM, points: line });
    s.points = points;
    if (pkg.path === null) await wait(0); // lets the page draw between two
  }
  if (mine !== busy) return;
  if (pkg.path === null) {
    lines = joinGuesses(guesses);
    if (lines.length === 0) throw new PackageError('damaged', 'No line through any stretch.');
  } else {
    lines = [pkg.path];
  }
  lines = lines.map((piece) => smoothPiece(piece));
  for (const s of stretches) {
    if (s.points.length > 0) s.farReach = reachesFar(s, lines);
  }
  const endM = lastView(stretches, lines);
  for (const s of stretches) delete s.points;
  const first = stretches.find((s) => s.state !== 'missing');
  walk = {
    stretches,
    lines,
    guessed: pkg.path === null,
    fromM: stretches[0].info.fromM,
    toM: stretches.at(-1).info.toM,
    endM,
    hold: false,
  };
  auto = null;
  lift = { now: 0, want: 0, pinned: false };
  look = { yaw: 0, pitch: 0, side: 0, wantYaw: 0, wantPitch: 0, wantSide: 0 };
  me = { m: first.info.fromM, want: first.info.fromM, speed: 0 };
  hinted = { move: false, rise: false };
  noteUntil = walk.guessed ? Infinity : 0;
  drawLine();
  document.body.dataset.known = '';
  await showStage(mine);
}

/** The last metre that still has something in front of it. The very end
 *  may stand past the last thing in the file and would show empty space. */
function lastView(stretches, lines) {
  const s = stretches.findLast((x) => x.state !== 'missing');
  const enough = Math.max(20, s.points.length * 0.01);
  for (let m = s.info.toM; m > s.info.toM - 8; m -= 0.5) {
    const { p, yaw } = placeAt(lines, m);
    const ahead = s.points.filter((q) => {
      const [dx, dz] = [q[0] - p[0], q[2] - p[2]];
      const far = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
      const off = Math.abs(Math.cos(yaw) * dx - Math.sin(yaw) * dz);
      return far > 4 && far < 25 && off < far * 0.35 && q[1] > p[1] - 1;
    }).length;
    if (ahead >= enough) return m;
  }
  return s.info.toM;
}

/** Whether a stretch holds much of what lies beyond its own ends, as a
 *  trained one does. Then it is drawn alone; else its neighbours join in. */
function reachesFar(s, lines) {
  const { fromM, toM } = s.info;
  const a = placeAt(lines, fromM + 0.01);
  const b = placeAt(lines, toM - 0.01);
  const out = (p, end, sign) => {
    const [dx, dz] = [p[0] - end.p[0], p[2] - end.p[2]];
    return sign * (-Math.sin(end.yaw) * dx - Math.cos(end.yaw) * dz) > 6;
  };
  const beyond = s.points.filter((p) => out(p, b, 1) || out(p, a, -1)).length;
  return beyond > 0.05 * s.points.length;
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function paintStage() {
  if (stage === null || walk === null) return;
  stage.setSky({ high: css('--sky-high'), low: css('--sky-low'), ground: css('--sky-ground') });
  const lines = [];
  for (const s of walk.stretches) {
    const { fromM, toM } = s.info;
    let points = walk.lines.flat().filter((p) => p[3] >= fromM - 0.01 && p[3] <= toM + 0.01);
    if (points.length < 2) {
      // Nobody knows the way through a missing stretch: straight across.
      const before = walk.lines.flat().filter((p) => p[3] <= fromM + 0.01).at(-1);
      const after = walk.lines.flat().find((p) => p[3] >= toM - 0.01);
      points = before && after ? [before, after] : [];
    }
    lines.push({ points, colour: css(`--${{ missing: 'none' }[lookOf(s)] ?? lookOf(s)}`), dashed: s.state === 'missing' });
  }
  stage.setWalk(lines, css('--accent'));
  walk.above = null;
}

async function showStage(mine) {
  try {
    stage = new Stage($('view'), {
      pixelRatio: Number(params.get('px')) || Math.min(devicePixelRatio, coarse.matches ? 1.5 : 2),
      onDirty: wake,
      onLost: () => refuse('lost'),
    });
  } catch {
    return refuse('no-webgl');
  }
  for (const s of walk.stretches) if (s.state !== 'missing') s.state = 'waiting';
  paintStage();
  veil(`Opening stretch ${stretchAt(me.m).info.number}`);
  void pump();
  await ready(mine);
  if (mine !== busy) return;
  document.body.dataset.phase = 'walk';
  wake();
}

/** Resolves when the stretch the person stands in is really on the screen. */
async function ready(mine) {
  document.body.dataset.waiting = '';
  const here = () => stretchAt(me.m);
  while (mine === busy && here().state !== 'ready') await wait(30);
  while (mine === busy) {
    wake();
    await wait(30);
    if (stage?.settled && stage.meshes.get(here().key)?.visible) break;
  }
  delete document.body.dataset.waiting;
}

/** Loads what is near, nearest first, and lets go of what is far once the
 *  budget is full. One at a time: a second one would only slow the first. */
let pumping = false;
async function pump() {
  if (pumping || stage === null) return;
  pumping = true;
  const mine = stage;
  try {
    for (;;) {
      if (stage !== mine) break;
      const at = walk.stretches.indexOf(stretchAt(me.want));
      const order = walk.stretches
        .filter((s) => s.ply !== null && s.state !== 'missing')
        .toSorted((a, b) => cost(a, at) - cost(b, at));
      let sum = 0;
      const keep = order.filter((s, i) => (sum += s.count) <= BUDGET || i < 2);
      for (const s of order) {
        if (s.state === 'ready' && !keep.includes(s)) {
          mine.remove(s.key);
          s.state = 'waiting';
        }
      }
      const next = keep.find((s) => s.state === 'waiting');
      if (next === undefined || (walk.hold && next.key !== at)) {
        if (walk.hold && next) next.state = 'loading';
        break;
      }
      next.state = 'loading';
      drawLine();
      try {
        await mine.add(next.key, next.ply);
      } catch (error) {
        if (stage !== mine) break;
        console.warn(error);
        mine.remove(next.key);
        next.state = 'missing';
        paintStage();
        continue;
      }
      if (stage !== mine) break;
      next.state = 'ready';
      drawLine();
      wake();
    }
  } finally {
    pumping = false;
    drawLine();
  }
  if (stage !== null && stage !== mine) void pump();
}
/** Ahead counts as nearer than behind: most people walk on. */
const cost = (s, at) => (s.key >= at ? s.key - at : at - s.key + 0.5);

// --------------------------------------------------------------- the walk

const stretchAt = (m) =>
  walk.stretches.find((s) => m < s.info.toM - 0.001) ?? walk.stretches.at(-1);

/** The unbroken part of the walk around metre m that somebody can stand on. */
function span(m) {
  const all = walk.stretches;
  let [a, b] = [stretchAt(m).key, stretchAt(m).key];
  while (a > 0 && all[a - 1].state === 'ready') a--;
  while (b < all.length - 1 && all[b + 1].state === 'ready') b++;
  const inside = 0.4;
  return {
    from: all[a].info.fromM + (a > 0 ? inside : 0),
    to: Math.min(walk.endM, all[b].info.toM - (b < all.length - 1 ? inside : 0)),
    before: all[a - 1] ?? null,
    after: all[b + 1] ?? null,
  };
}

/** The next stretch after a gap, or null. */
const beyondGap = (m) => {
  const { after } = span(m);
  return after?.state === 'missing'
    ? (walk.stretches.slice(after.key).find((s) => s.state !== 'missing') ?? null)
    : null;
};

const atEnd = () => me.m > walk.endM - 0.3;
const atGap = () => beyondGap(me.m) !== null && me.m > span(me.m).to - 0.6;

function walkBy(metres) {
  if (walk === null) return;
  const { from, to } = span(me.m);
  me.want = clamp(me.want + metres, from, to);
  look.wantSide *= 0.8;
  hinted.move = true;
  wake();
}

/** To metre m: walked when it is near, else a blink, because rushing past
 *  everything in between is what makes people dizzy. */
let jumping = false;
async function goTo(m) {
  if (walk === null || jumping) return;
  let target = stretchAt(m);
  if (target.state === 'missing') {
    const usable = walk.stretches.filter((s) => s.state !== 'missing');
    const away = (s) => Math.min(Math.abs(s.info.fromM - m), Math.abs(s.info.toM - m));
    target = usable.toSorted((a, b) => away(a) - away(b))[0];
    m = clamp(m, target.info.fromM + 0.5, target.info.toM - 0.5);
  }
  m = Math.min(m, walk.endM);
  hinted.move = true;
  auto = null;
  const here = span(me.m);
  if (Math.abs(m - me.m) < 8 && m >= here.from && m <= here.to && !calm.matches) {
    me.want = m;
    wake();
    return;
  }
  jumping = true;
  const mine = busy;
  await fade(1);
  me.m = me.want = m;
  Object.assign(look, { yaw: 0, pitch: 0, side: 0, wantYaw: 0, wantPitch: 0, wantSide: 0 });
  if (stretchAt(m).state !== 'ready') {
    veil(`Opening stretch ${stretchAt(m).info.number}`);
    void pump();
  }
  wake();
  await ready(mine);
  jumping = false;
  if (mine !== busy) return;
  $('veil-words').textContent = '';
  await fade(0);
}

async function fade(to) {
  const from = blink;
  for (let i = 1; i <= 8; i++) {
    blink = from + ((to - from) * i) / 8;
    $('veil').style.opacity = String(blink);
    await wait(calm.matches ? 12 : 24);
  }
  wake();
}

function playOn() {
  auto = { speed: 0, nextStep: 0 };
  lift.want = 0;
  lift.pinned = false;
  look.wantYaw = look.wantPitch = look.wantSide = 0;
  hinted.move = true;
  closeCard();
  wake();
}

/** The one main action: what it is depends on where the person is. */
function mainAction() {
  if (lift.pinned) return { label: 'Back down', run: comeDown };
  if (Math.abs(look.wantYaw) > 1 || Math.abs(look.wantPitch) > 0.55) return { label: 'Look ahead', run: lookAhead };
  if (atEnd()) return { label: 'Back to the start', run: () => goTo(span(walk.stretches.find((s) => s.state !== 'missing').info.fromM).from) };
  if (atGap()) return { label: 'Go on after the gap', run: () => goTo(beyondGap(me.m).info.fromM + 0.5) };
  return { label: 'Walk', icon: true, run: playOn };
}
function lookAhead() {
  look.wantYaw = look.wantPitch = look.wantSide = 0;
  wake();
}
function comeDown() {
  lift.want = 0;
  lift.pinned = false;
  wake();
}

// -------------------------------------------------------------- each frame

function wake() {
  // The only place that asks for a frame: Spark calls this from inside one,
  // and a second request each time would double the frames without end.
  if (awake) return;
  awake = true;
  delete document.body.dataset.still;
  requestAnimationFrame(frame);
}

function frame(now) {
  awake = false;
  if (stage === null || walk === null || stage.gone || frozen) return;
  // A slow frame moves as far as a quarter of a second, never a leap.
  const dt = lastTime === 0 ? 0.016 : clamp((now - lastTime) / 1000, 0.001, 0.25);
  lastTime = now;
  const moving = step(dt, now);
  render();
  const quiet = now - lastMoved > 700;
  document.body.classList.toggle('moving', !quiet);
  say(now);
  if (moving || !quiet || !stage.settled || jumping || auto !== null || held.size > 0) wake();
  if (!awake) {
    lastTime = 0;
    if (!document.body.hasAttribute('data-waiting')) document.body.dataset.still = '';
  }
}

function step(dt, now) {
  const ease = (from, to, rate) => (calm.matches ? to : from + (to - from) * (1 - Math.exp(-dt * rate)));
  if (held.size > 0) keysHeld(dt);
  if (auto !== null) autoStep(dt, now);
  // Stretches come and go: never stand outside what is there.
  const { from, to } = span(me.m);
  me.want = clamp(me.want, from, to);
  const before = me.m;
  const wanted = ease(me.m, me.want, 7) - me.m;
  me.m += scrub === null && !calm.matches ? clamp(wanted, -TOP_SPEED * dt, TOP_SPEED * dt) : wanted;
  if (Math.abs(me.want - me.m) < 0.004) me.m = me.want;
  me.speed = Math.abs(me.m - before) / dt;

  const old = [look.yaw, look.pitch, look.side, lift.now];
  look.yaw = ease(look.yaw, look.wantYaw, 9);
  look.pitch = ease(look.pitch, look.wantPitch, 9);
  look.side = ease(look.side, look.wantSide, 6);
  lift.now = ease(lift.now, lift.want, 5);
  if (Math.abs(lift.now - lift.want) < 0.002) lift.now = lift.want;
  const turned = [look.yaw, look.pitch, look.side, lift.now].some((v, i) => Math.abs(v - old[i]) > 0.0006);
  if (me.speed > 0.05 || turned) lastMoved = now;

  // Soft edges with speed, and a dimmed view when the dot is dragged fast.
  const soft = params.get('edges') === '0' || lift.now > 0.3 ? 0 : clamp(me.speed / 3, 0, 1) * 0.75;
  $('edges').style.opacity = String(ease(Number($('edges').style.opacity) || 0, soft, 6).toFixed(3));
  if (!jumping) $('veil').style.opacity = String(scrub === null || lift.now > 0.3 ? 0 : clamp((me.speed - 6) / 20, 0, 0.6));
  if (Math.abs(me.want - before) > 0.5) void pump();
  return me.m !== me.want || turned;
}

function autoStep(dt, now) {
  const { to } = span(me.m);
  if (me.m >= to - 0.05) {
    const next = beyondGap(me.m);
    auto = null;
    if (next !== null) void goTo(next.info.fromM + 0.5).then(playOn);
    return;
  }
  if (calm.matches) {
    // Reduced motion: no gliding, a new view every 2.5 m.
    if (now < auto.nextStep || jumping) return;
    if (auto.nextStep > 0) {
      const kept = auto;
      void (async () => {
        jumping = true;
        await fade(1);
        me.want = me.m = clamp(me.m + 2.5, walk.fromM, to);
        wake();
        await ready(busy);
        await fade(0);
        jumping = false;
        kept.nextStep = performance.now() + 2200;
      })();
    }
    auto.nextStep = now + 2200;
    return;
  }
  const bend = Math.abs(wrap(placeAt(walk.lines, me.m + 0.5).yaw - placeAt(walk.lines, me.m).yaw)) / 0.5;
  const fitting = clamp(TURN_RATE / Math.max(bend, 0.01), 0.35, PACE);
  auto.speed = Math.min(fitting, auto.speed + dt * 0.6);
  me.want = Math.min(to, me.want + auto.speed * dt);
}

function keysHeld(dt) {
  if (held.has('forward')) walkBy(1.6 * dt);
  if (held.has('back')) walkBy(-1.6 * dt);
  if (held.has('left')) turnBy(1.1 * dt, 0);
  if (held.has('right')) turnBy(-1.1 * dt, 0);
  if (held.has('stepLeft')) look.wantSide = -SIDE_STEP;
  if (held.has('stepRight')) look.wantSide = SIDE_STEP;
}

function turnBy(yaw, pitch) {
  look.wantYaw = clamp(look.wantYaw + yaw, -Math.PI, Math.PI);
  look.wantPitch = clamp(look.wantPitch + pitch, -0.75, 0.75);
  hinted.move = true;
  wake();
}

function render() {
  const here = stretchAt(me.m);
  const all = walk.stretches;
  for (const s of all) {
    if (s.state !== 'ready') continue;
    // A stretch that ends where its walk ends needs its neighbours to fill
    // in what lies ahead; one that reaches far is drawn alone.
    let shown = 1;
    if (here.farReach) {
      const [a, b] = [s.info.fromM - me.m, me.m - s.info.toM];
      const inside = -Math.max(a, b);
      const alone = (s.key === 0 || all[s.key - 1].state !== 'ready') && inside < SEAM && a > b;
      const last = (s.key === all.length - 1 || all[s.key + 1].state !== 'ready') && inside < SEAM && b >= a;
      shown = s === here && (alone || last) ? 1 : clamp((inside + SEAM) / (2 * SEAM), 0, 1);
    }
    stage.setOpacity(s.key, Math.max(shown, clamp(lift.now * 2, 0, 1)));
  }

  const { p, yaw } = placeAt(walk.lines, me.m);
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const eye = [p[0] + cos * look.side, p[1], p[2] - sin * look.side];
  const pose = { p: eye, yaw: yaw + look.yaw, pitch: look.pitch };
  if (lift.now > 0) {
    walk.above ??= above();
    const t = lift.now * lift.now * (3 - 2 * lift.now);
    pose.p = eye.map((v, k) => v + (walk.above.p[k] - v) * t);
    // Up first, then back: straight lines would lead through a tree crown.
    pose.p[1] += Math.sin(t * Math.PI) * 4;
    pose.yaw += wrap(walk.above.yaw - pose.yaw) * t;
    pose.pitch += (walk.above.pitch - pose.pitch) * t;
  }
  stage.draw(pose, { lift: lift.now, person: p });

  const share = (me.m - walk.fromM) / (walk.toM - walk.fromM);
  $('dot').style.left = `calc(${share * 100}% - ${share * 18}px)`;
  const metre = Math.round(me.m - walk.fromM);
  $('metres').innerHTML = `${metre} m <span>of ${Math.round(walk.toM - walk.fromM)} m</span>`;
  $('line').setAttribute('aria-valuenow', String(metre));
  $('line').setAttribute('aria-valuetext', `${metre} m, stretch ${here.info.number}, ${wordOf(here)}`);
  if ($('here').dataset.shown !== `${here.key}${here.state}`) {
    $('here').dataset.shown = `${here.key}${here.state}`;
    $('here').dataset.look = lookOf(here);
    $('here').innerHTML = `<i></i><span>Stretch ${here.key + 1} of ${all.length}: ${wordOf(here).toLowerCase()}</span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 8l4-4 4 4" /></svg>`;
    if (!$('card').hidden) fillCard();
  }
}

/** The view from above that holds the whole walk. */
function above() {
  const flat = walk.lines.flat();
  const [a, b] = [flat[0], flat.at(-1)];
  // A tall screen has the walk going up it; a wide one from left to right,
  // the way the line at the bottom has it.
  const wide = view.clientWidth > view.clientHeight * 1.2;
  const yaw = Math.atan2(-(b[0] - a[0]), -(b[2] - a[2])) + (wide ? Math.PI / 2 : 0);
  const some = flat.filter((_, i) => i % 8 === 0 || i === flat.length - 1).map((p) => [p[0], p[1] - 1.2, p[2]]);
  return { p: stage.overviewFor(some, yaw, UP), yaw, pitch: UP };
}

// --------------------------------------------------------------- the words

function say(now) {
  const quiet = now - lastMoved > 700;
  let words = '';
  const here = stretchAt(me.m);
  const { after } = span(me.m);
  const touch = coarse.matches;
  if (lift.now > 0.4) {
    words = walk.guessed
      ? 'This is roughly your walk. The way through it is a guess.'
      : 'This is your walk. It only looks right from the line you walked.';
  } else if (Math.abs(look.side) > SIDE_STEP * 0.8) {
    words = 'Further off, it falls apart. It only looks right from where you walked.';
  } else if (atEnd()) {
    words = 'Your walk ends here.';
  } else if (atGap()) {
    const gapTo = beyondGap(me.m).info.fromM;
    words = `${Math.round(gapTo - after.info.fromM)} m are missing here. That stretch is not in the file.`;
  } else if (after !== null && after.state !== 'missing' && me.m > span(me.m).to - 1) {
    words = 'The next stretch is still opening.';
  } else {
    const next = walk.stretches[here.key + 1];
    const before = walk.stretches[here.key - 1];
    if (next && next.state !== 'missing' && here.info.toM - me.m < WARN_AHEAD) words = seamWords(here, next, here.info.toM - me.m);
    else if (before && before.state !== 'missing' && me.m - here.info.fromM < 4) words = seamWords(before, here, here.info.fromM - me.m);
  }
  if (words === '' && auto === null) {
    if (noteUntil === Infinity && hinted.move) {
      noteUntil = now + 7000;
      setTimeout(wake, 7100); // nothing else would draw the page without it
    }
    if (!hinted.move) words = touch ? 'Swipe up to walk, sideways to look around' : 'Scroll to walk, drag to look around';
    else if (now < noteUntil) words = 'The file does not say where you walked, so this way is a guess.';
    else if (!hinted.rise && quiet && me.m - walk.fromM > 1) words = 'Hold still, then drag up to see the whole walk';
  }
  if (jumping || !$('card').hidden) words = '';
  if ($('say').textContent !== words) $('say').textContent = words;

  const action = mainAction();
  const shown = quiet && auto === null && !jumping && gesture === null && scrub === null && $('card').hidden;
  $('act').classList.toggle('away', !shown);
  if (shown && $('act').dataset.label !== action.label) {
    $('act').dataset.label = action.label;
    $('act').innerHTML = `${action.icon ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13l11-6.500z" /></svg>' : ''}<span>${action.label}</span>`;
  }
}

function drawLine() {
  if (walk === null) return;
  const total = walk.toM - walk.fromM;
  $('stretches').replaceChildren(
    ...walk.stretches.map((s) => {
      const part = document.createElement('div');
      part.className = 'stretch';
      part.dataset.look = lookOf(s);
      part.dataset.state = s.state;
      part.style.flex = `${(s.info.toM - s.info.fromM) / total} 1 0`;
      return part;
    }),
  );
  $('line').setAttribute('aria-valuemax', String(Math.round(total)));
}

function fillCard() {
  const s = stretchAt(me.m);
  const { info } = s;
  $('card-title').textContent = `Stretch ${s.key + 1}: ${Math.round(info.fromM - walk.fromM)} to ${Math.round(info.toM - walk.fromM)} m`;
  $('card-long').textContent = longOf(s);
  const why = reasonsOf(info);
  $('card-why').textContent = why === '' ? '' : `Why: ${why}.`;
  $('card-tip').textContent = tipOf(info);
  const db = (x) => (typeof x === 'number' ? `${x.toFixed(1)} dB` : 'not measured');
  $('card-numbers').replaceChildren(
    ...[
      ['Photos', info.photos],
      ['Times trained', info.attempts],
      ['Match with its own photos', db(info.atCameraDb)],
      ['Match with photos it never saw', db(info.heldOutDb)],
    ].flatMap(([name, value]) => {
      const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
      dt.textContent = name;
      dd.textContent = String(value ?? 'not known');
      return [dt, dd];
    }),
  );
  $('card-guess').hidden = !walk.guessed;
}
function closeCard() {
  if ($('card').hidden) return;
  $('card').hidden = true;
  $('here').setAttribute('aria-expanded', 'false');
  if ($('card').contains(document.activeElement)) $('here').focus();
  wake();
}
function openCard() {
  auto = null;
  fillCard();
  $('card').hidden = false;
  $('here').setAttribute('aria-expanded', 'true');
  wake();
}

// --------------------------------------------------------------- the hands

const view = $('view');
const fingers = new Map();
let gesture = null; // { kind: null | 'walk' | 'look' | 'lift' | 'two', x, y, ... }
let scrub = null; // the dot being dragged: { x, y, moved, fromM }

/** Metres for a drag over one screen height: about ten steps. */
const perPixel = () => 9 / Math.max(500, view.clientHeight);

view.addEventListener('pointerdown', (event) => {
  if (walk === null || event.button > 0) return;
  view.setPointerCapture(event.pointerId);
  fingers.set(event.pointerId, [event.clientX, event.clientY]);
  auto = null;
  me.want = me.m;
  closeCard();
  view.classList.add('held');
  clearTimeout(gesture?.timer);
  if (fingers.size === 2) {
    $('ring').hidden = true;
    lift.want = 0;
    gesture = { kind: 'two', ...pair() };
  } else if (fingers.size === 1) {
    const [x, y] = [event.clientX, event.clientY];
    gesture = { kind: null, x, y, startY: y };
    gesture.timer = setTimeout(() => {
      if (gesture?.kind !== null) return;
      gesture.kind = 'lift';
      $('ring').style.left = `${x}px`;
      $('ring').style.top = `${y}px`;
      $('ring').hidden = false;
      navigator.vibrate?.(12);
    }, 350);
  }
  wake();
});

function pair() {
  const [a, b] = [...fingers.values()];
  return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, apart: Math.hypot(a[0] - b[0], a[1] - b[1]) };
}

view.addEventListener('pointermove', (event) => {
  if (!fingers.has(event.pointerId) || gesture === null) return;
  fingers.set(event.pointerId, [event.clientX, event.clientY]);
  if (gesture.kind === 'two') {
    if (fingers.size < 2) return;
    const now = pair();
    // Spreading two fingers comes nearer, both sideways steps aside.
    walkBy((now.apart - gesture.apart) * perPixel());
    look.wantSide = clamp(look.wantSide - (now.x - gesture.x) * 0.006, -SIDE_STEP, SIDE_STEP);
    Object.assign(gesture, now);
    wake();
    return;
  }
  const [dx, dy] = [event.clientX - gesture.x, event.clientY - gesture.y];
  if (gesture.kind === null) {
    if (Math.hypot(dx, dy) < 8) return;
    clearTimeout(gesture.timer);
    // One hand movement does one thing: walking and turning at once is
    // what a stomach likes least.
    gesture.kind = Math.abs(dy) > Math.abs(dx) ? 'walk' : 'look';
  }
  if (gesture.kind === 'lift') {
    lift.want = clamp((gesture.startY - event.clientY) / (0.3 * view.clientHeight), 0, 1);
    lift.pinned = false;
    if (lift.want > 0.5) hinted.rise = true;
    wake();
    return;
  }
  gesture.x = event.clientX;
  gesture.y = event.clientY;
  if (gesture.kind === 'walk') walkBy(-dy * perPixel());
  else turnBy((dx / view.clientHeight) * 2.6, (dy / view.clientHeight) * 1);
});

function letGo(event) {
  if (!fingers.delete(event.pointerId)) return;
  clearTimeout(gesture?.timer);
  $('ring').hidden = true;
  if (gesture?.kind === 'lift') lift.want = 0;
  if (gesture?.kind === 'two') look.wantSide = 0;
  // A finger left over from a pinch must not start a new movement.
  gesture = fingers.size === 0 ? null : { kind: 'done' };
  if (fingers.size === 0) view.classList.remove('held');
  wake();
}
for (const name of ['pointerup', 'pointercancel']) view.addEventListener(name, letGo);
view.addEventListener('contextmenu', (event) => event.preventDefault());

addEventListener(
  'wheel',
  (event) => {
    if (document.body.dataset.phase !== 'walk') return;
    if (event.target.closest?.('#card, #proto')) return;
    event.preventDefault();
    auto = null;
    const unit = event.deltaMode === 1 ? 33 : 1;
    if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) turnBy(-event.deltaX * unit * 0.002, 0);
    // A trackpad pinch arrives as a wheel with ctrl: spreading comes nearer.
    else walkBy(event.deltaY * unit * (event.ctrlKey ? -0.03 : 0.01));
  },
  { passive: false },
);
for (const name of ['gesturestart', 'gesturechange', 'touchmove']) {
  addEventListener(name, (event) => {
    if (document.body.dataset.phase === 'walk' && !event.target.closest?.('#card, #proto')) event.preventDefault();
  }, { passive: false });
}

const line = $('line');
const metreAt = (x) => {
  const box = $('stretches').getBoundingClientRect();
  return walk.fromM + clamp((x - box.left) / box.width, 0, 1) * (walk.toM - walk.fromM);
};
line.addEventListener('pointerdown', (event) => {
  if (document.body.dataset.phase !== 'walk' || jumping) return;
  line.setPointerCapture(event.pointerId);
  auto = null;
  closeCard();
  scrub = { x: event.clientX, y: event.clientY, moved: false };
  wake();
});
line.addEventListener('pointermove', (event) => {
  if (scrub === null) return;
  if (!scrub.moved && Math.hypot(event.clientX - scrub.x, event.clientY - scrub.y) < 6) return;
  scrub.moved = true;
  document.body.classList.add('scrubbing');
  const { from, to } = span(me.m);
  me.want = clamp(metreAt(event.clientX), from, to);
  scrub.beyond = metreAt(event.clientX) > to + 1 || metreAt(event.clientX) < from - 1;
  // Pulling the dot up off its line rises over the walk.
  lift.want = clamp((scrub.y - event.clientY - 50) / (0.3 * innerHeight), 0, 1);
  lift.pinned = false;
  if (lift.want > 0.5) hinted.rise = true;
  hinted.move = true;
  wake();
});
for (const name of ['pointerup', 'pointercancel']) {
  line.addEventListener(name, (event) => {
    if (scrub === null) return;
    const { moved, beyond } = scrub;
    scrub = null;
    document.body.classList.remove('scrubbing');
    lift.want = 0;
    lift.pinned = false;
    if (name === 'pointerup' && (!moved || beyond)) void goTo(metreAt(event.clientX));
    wake();
  });
}
line.addEventListener('keydown', (event) => {
  if (document.body.dataset.phase !== 'walk') return;
  const here = stretchAt(me.m).key;
  const to = {
    ArrowRight: me.want + 1,
    ArrowUp: me.want + 1,
    ArrowLeft: me.want - 1,
    ArrowDown: me.want - 1,
    Home: walk.fromM,
    End: walk.toM,
    PageUp: walk.stretches[here + 1]?.info.fromM + 0.5,
    PageDown: walk.stretches[here - 1]?.info.fromM + 0.5,
  }[event.key];
  if (to === undefined) return;
  event.preventDefault();
  event.stopPropagation();
  if (!Number.isNaN(to)) void goTo(clamp(to, walk.fromM, walk.toM));
});

const KEYS = {
  ArrowUp: 'forward', w: 'forward', ArrowDown: 'back', s: 'back',
  ArrowLeft: 'left', ArrowRight: 'right', a: 'stepLeft', d: 'stepRight', u: 'up',
};
addEventListener('keydown', (event) => {
  if (document.body.dataset.phase !== 'walk' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Escape') {
    auto = null;
    closeCard();
    lookAhead();
    comeDown();
    return;
  }
  if (event.target.closest?.('#card, #proto')) return;
  if (event.key === ' ' && event.target === document.body) {
    event.preventDefault();
    if (auto !== null) auto = null;
    else $('act').click();
    wake();
    return;
  }
  const what = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (what === undefined) return;
  event.preventDefault();
  auto = null;
  if (what === 'up') {
    lift.want = 1;
    hinted.rise = true;
  }
  held.add(what);
  wake();
});
addEventListener('keyup', (event) => {
  const what = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!held.delete(what)) return;
  if (what === 'up') comeDown();
  if (what === 'stepLeft' || what === 'stepRight') look.wantSide = 0;
  wake();
});
addEventListener('blur', () => {
  if (held.delete('up')) comeDown();
  held.clear();
});

$('act').addEventListener('click', () => {
  if (walk !== null && !jumping) mainAction().run();
});
$('here').addEventListener('click', () => ($('card').hidden ? openCard() : closeCard()));
$('card-close').addEventListener('click', closeCard);
$('card-other').addEventListener('click', () => $('file').click());
$('choose').addEventListener('click', () => $('file').click());
$('example').addEventListener('click', () => void openExample());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) void openFile(file);
});
$('refusal-action').addEventListener('click', () => {
  const { kind } = $('refusal').dataset;
  if (kind === 'newer') location.reload();
  else if (kind === 'lost' && walk !== null) {
    $('refusal').hidden = true;
    document.body.dataset.phase = 'reading';
    void showStage(++busy);
  } else $('file').click();
});

let over = 0;
const carriesFile = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
addEventListener('dragenter', (event) => {
  if (!carriesFile(event)) return;
  over++;
  $('drop').hidden = false;
});
addEventListener('dragleave', (event) => {
  if (carriesFile(event) && --over <= 0) $('drop').hidden = true;
});
addEventListener('dragover', (event) => event.preventDefault());
addEventListener('drop', (event) => {
  event.preventDefault();
  over = 0;
  $('drop').hidden = true;
  const [file] = event.dataTransfer?.files ?? [];
  if (file) void openFile(file);
});

addEventListener('resize', () => {
  stage?.resize();
  if (walk !== null) walk.above = null;
  wake();
});
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  paintStage();
  wake();
});

// ----------------------------------------------------- the prototype's own

function demo() {
  const pkg = buildDemoPackage({ density: Number(params.get('density')) || 1 });
  if (params.get('reach') === 'wide') widen(pkg);
  return pkg;
}

/** Each stretch given its neighbours' splats up to 32 m away, as a trained
 *  one has them, to see the change from one into the next. */
function widen(pkg) {
  const parts = pkg.stretches.map(({ ply }) => {
    const bytes = new Uint8Array(ply);
    const start = new TextDecoder('latin1').decode(bytes.subarray(0, 4096)).indexOf('end_header\n') + 11;
    return { bytes, start, view: new DataView(ply), rows: (bytes.length - start) / 56 };
  });
  pkg.stretches.forEach((s, i) => {
    const chosen = [];
    parts.forEach((part, j) => {
      for (let r = 0; r < part.rows; r++) {
        const at = part.start + r * 56;
        const m = -part.view.getFloat32(at + 8, true);
        if (j === i || (m > s.info.fromM - 32 && m < s.info.toM + 32)) chosen.push(part.bytes.subarray(at, at + 56));
      }
    });
    const head = new TextEncoder().encode(
      new TextDecoder().decode(parts[i].bytes.subarray(0, parts[i].start)).replace(/vertex \d+/, `vertex ${chosen.length}`),
    );
    const out = new Uint8Array(head.length + chosen.length * 56);
    out.set(head);
    chosen.forEach((row, k) => out.set(row, head.length + k * 56));
    s.wide = out.buffer;
  });
  for (const s of pkg.stretches) s.ply = s.wide;
}

async function openExample(change = () => {}) {
  if (!hasWebGl2()) return refuse('no-webgl');
  const mine = ++busy;
  $('refusal').hidden = true;
  document.body.dataset.phase = 'reading';
  veil('Drawing the example');
  await wait(30);
  const pkg = demo();
  change(pkg);
  if (params.get('line') === 'guess') {
    // Saved and read back: exactly what a real file goes through.
    return openFile(packageFile(pkg));
  }
  await begin(pkg, mine);
}

/** Broken files, sent through the real reader rather than drawn. */
async function openBroken(kind) {
  if (kind === 'not-a-package') return openFile(new File(['no zip'], 'holiday.jpg'));
  const pkg = buildDemoPackage({ density: 0.02 });
  if (kind === 'practice') pkg.manifest.placeholder = true;
  if (kind === 'newer') pkg.manifest.version = 2;
  if (kind === 'unfinished') for (const s of pkg.stretches) s.ply = null;
  let blob = packageFile(pkg);
  if (kind === 'damaged') blob = blob.slice(0, blob.size * 0.6);
  return openFile(new File([blob], 'courtyard-splat.zip'));
}

async function enter(state) {
  const stand = (m, turn = {}) => {
    me.m = me.want = m;
    Object.assign(look, turn);
    hinted.move = hinted.rise = true;
  };
  const m = params.get('m');
  switch (state) {
    case 'empty':
      return;
    case 'drag':
      $('drop').hidden = false;
      return;
    case 'opening':
      document.body.dataset.phase = 'reading';
      veil('Opening your walk', 42);
      return;
    case 'no-webgl':
      return refuse('no-webgl');
    case 'not-a-package':
    case 'practice':
    case 'newer':
    case 'damaged':
    case 'unfinished':
      return openBroken(state);
    case 'missing':
      await openExample((pkg) => {
        pkg.stretches[1].ply = null;
        pkg.stretches[1].info.splat = null;
      });
      stand(29.6);
      break;
    case 'loading': {
      const opened = openExample();
      const hold = setInterval(() => {
        if (walk !== null) walk.hold = true;
      }, 1);
      await opened;
      clearInterval(hold);
      break;
    }
    default:
      await openExample();
  }
  // Every other stretch is ready before a state that stands in one.
  if (state !== 'loading') while (walk?.stretches.some((s) => ['waiting', 'loading'].includes(s.state))) await wait(50);
  if (state === 'weak') stand(33);
  if (state === 'poor') stand(63);
  if (state === 'end') stand(84);
  if (state === 'card') stand(38);
  if (state === 'away') stand(16, { yaw: 1.9, wantYaw: 1.9 });
  if (m !== null) stand(Number(m));
  if (state === 'whole') {
    stand(m === null ? 20 : Number(m));
    lift = { now: 1, want: 1, pinned: true };
  }
  if (state === 'card') openCard();
  if (state === 'walking') playOn();
  if (state === 'lost') stage.lose();
  wake();
}

function buildPanel() {
  const link = (change, label) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(change)) v === null ? next.delete(k) : next.set(k, v);
    const a = document.createElement('a');
    a.href = `?${next}`;
    a.textContent = label;
    if (Object.entries(change).every(([k, v]) => (params.get(k) ?? null) === v)) a.setAttribute('aria-current', 'true');
    return a;
  };
  const group = (title, links) => {
    const h = document.createElement('h3');
    h.textContent = title;
    $('proto-body').append(h, ...links);
  };
  group('State', STATES.map(([state, label]) => link({ state, m: null }, label)));
  group('The walked line', [link({ line: null }, 'in the package'), link({ line: 'guess' }, 'guessed, as a real file')]);
  group('Stretches', [link({ reach: null }, 'end where they end'), link({ reach: 'wide' }, 'overlap, as a real file')]);
  group('Soft edges while moving', [link({ edges: null }, 'on'), link({ edges: '0' }, 'off')]);
  group('Theme', [link({ theme: null }, 'system'), link({ theme: 'dark' }, 'dark'), link({ theme: 'light' }, 'light')]);
}

buildPanel();
// For a check in a browser: where the person is, without reading pixels.
globalThis.prototypeState = () => ({ me, look, lift, auto, walk, settled: stage?.settled ?? false });
globalThis.prototypeFreeze = () => (frozen = true);
enter(wish).then(
  () => (document.body.dataset.entered = ''),
  (error) => {
    console.error(error);
    refuse('damaged');
  },
);
