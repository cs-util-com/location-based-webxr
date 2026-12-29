// Measuring without a shutter: one tap begins a point, then every view is taken
// by itself while the phone is held still, and only from a new place.
import { createMeasuring } from '../measure-shared/controller.js';
import { createDrawing, nearestOnScreen } from '../measure-shared/draw.js';
import { createLog } from '../measure-shared/log.js';
import { readSettings } from '../measure-shared/settings.js';
import {
  formatArea,
  formatError,
  formatLength,
  middleOf,
} from '../measure-shared/shape.js';
import { canStartAr, createStage } from '../measure-shared/stage.js';
import { angleDeg, plus, sub } from '../measure-shared/vec.js';
import { createGlow, toScreen } from './glow.js';
import {
  createHold,
  guessSpot,
  HOLD,
  isNewView,
  isOnSpot,
  passing,
  placesAround,
} from './hold.js';

const el = (id) => document.getElementById(id);
const settings = readSettings(location.search);
const log = createLog({
  page: 'measure-2-hold-still',
  settings,
  hold: HOLD,
  browser: navigator.userAgent,
});
const hold = createHold();
const hints = [...document.querySelectorAll('.hint')];
const quietButtons = [...el('quiet').children];

let stage;
let drawing;
let glow;
/** A point was begun by a tap. Without it nothing is ever taken. */
let isBegun = false;
/** The begin tap itself shakes the phone: wait this long. */
let notBefore = 0;
/** The spot being aimed at, a guess until two views tell. */
let spot = null;
let floorY = null;
/** What the crosshair is on: `{ kind, id, item }`. */
let aimed = null;
/** The crosshair is still on a point just made: that is no choice of it. */
let justMade = null;
/** An open card: `{ kind: 'point' | 'size' | 'leave', ... }`. */
let card = null;
/** What just happened, one short sentence. */
let news = '';
let actions = {};

const measuring = createMeasuring({
  settings,
  log,
  onChange: refresh,
  onMessage(name) {
    if (name === 'point-finished') {
      isBegun = false;
      vibrate([30, 60, 30]);
      const point = lastTouchedPoint();
      justMade = point.id;
      news = `Point set, ${about(point.quality.errorM)}`;
    }
    if (name === 'rays-dropped') {
      news = 'The view jumped, so this point starts again';
    }
  },
});
let finishing = null;
const lastTouchedPoint = () =>
  measuring
    .view()
    .measurements.flatMap((m) => m.points)
    .find((p) => p.id === finishing);

const about = (errorM) => `about ${formatError(errorM).replace('±', '± ')}`;
const vibrate = (pattern) => navigator.vibrate?.(pattern);

try {
  stage = createStage({ overlay: el('overlay'), settings, onFrame });
} catch {
  el('about').textContent =
    'This browser cannot show 3D pictures. Try another one.';
  el('begin').hidden = true;
  throw new Error('No WebGL');
}
drawing = createDrawing(stage.scene, {
  area: '#ccff4a',
  uncertain: '#ffc24a',
  weak: '#ffc24a',
  labelPx: 30,
  pointPx: 20,
});
glow = createGlow(stage.scene);
stage.on('frameMoved', (data) => measuring.frameMoved(data));
stage.on('trackingLost', () => log.addEvent('tracking-lost'));
stage.on('tap', (at) => at.x !== undefined && tapAt(at));
el('glass').addEventListener('click', (e) =>
  tapAt({ x: e.clientX, y: e.clientY })
);
stage.on('worldChanged', ({ isAr }) => {
  // The two worlds share no place, so nothing measured can stay.
  measuring.clear();
  log.addEvent('world', { isAr, viewport: stage.size() });
  reset();
  el('glass').hidden = !isAr;
  el('help').hidden = isAr;
  showStart(!isAr);
});

function reset() {
  isBegun = false;
  spot = aimed = justMade = card = floorY = null;
  news = '';
  hold.reset();
}

// ------------------------------------------------------------ start and end

const showStart = (isStart) => {
  el('overlay').dataset.mode = isStart ? 'start' : 'measure';
};
let hasAr = false;
const nameBegin = () => {
  el('begin').textContent = hasAr ? 'Start in AR' : 'Try it in the room';
};
canStartAr().then((can) => {
  hasAr = can;
  nameBegin();
});
el('begin').addEventListener('click', async () => {
  if (!hasAr) {
    showStart(false);
    return;
  }
  el('begin').disabled = true;
  el('begin').textContent = 'Starting';
  try {
    await stage.startAr();
  } catch (error) {
    log.addEvent('ar-refused', { reason: error.message });
    el('about').textContent =
      'AR did not start here. You can try it in a made-up room.';
    hasAr = false;
  }
  el('begin').disabled = false;
  nameBegin();
  el('copy').hidden = false;
});
el('copy').addEventListener('click', async () => {
  el('copy').disabled = true;
  const { isCopied } = await log.copyLog();
  el('copy').disabled = false;
  el('copy').textContent = isCopied ? 'Copied' : 'Could not copy';
  setTimeout(() => (el('copy').textContent = 'Copy log'), 2000);
});
function leave() {
  el('copy').hidden = false;
  isBegun = false;
  card = null;
  measuring.leave();
  if (stage.isAr()) stage.endAr();
  else showStart(true);
}
el('leave').addEventListener('click', () => {
  // Leaving AR loses the measurements, so that needs a second tap.
  if (stage.isAr() && measuring.view().measurements.length) {
    card = { kind: 'leave' };
  } else leave();
});

// ------------------------------------------------------------------- steps

const isAiming = (view = measuring.view()) => isBegun || Boolean(view.open);

/** Opens a card, or shuts it with null; a chosen line lights up. */
function show(next) {
  card = next;
  refresh();
}
function begin() {
  isBegun = true;
  notBefore = performance.now() + 500;
  news = '';
  card = spot = null;
  hold.reset();
}
function stop() {
  isBegun = false;
  news = '';
  measuring.leave();
}
function undo() {
  const wasRetake = measuring.view().open?.isRetake;
  measuring.undo();
  const { open } = measuring.view();
  if (wasRetake && !open) isBegun = false;
  if (open && !open.isRetake) isBegun = true;
  notBefore = performance.now() + 500;
  spot = open?.quality.point ?? null;
  news = '';
}
function accept() {
  finishing = measuring.view().open?.pointId;
  measuring.accept();
}
function answer(option, said) {
  measuring.choose(card?.id ?? aimed?.id);
  measuring.answer(option);
  card = null;
  news = said;
}
function closeArea() {
  const { id } = measuring.view().active;
  isBegun = false;
  answer('close', '');
  show({ kind: 'area', id });
}
function endLine() {
  const { totalM } = measuring.view().active;
  measuring.finishLine();
  news = `Line finished, ${formatLength(totalM)} in all`;
}

function take(ray) {
  finishing = measuring.view().open?.pointId ?? null;
  news = '';
  log.addEvent('held', stage.steadiness());
  // The first view names the point; a point never ends with its first view.
  measuring.fire(stage.fireRay() ?? ray);
  el('help').hidden = true;
  vibrate(20);
  el('burst').classList.remove('is-on');
  void el('burst').getBoundingClientRect();
  el('burst').classList.add('is-on');
}

// -------------------------------------------------- choosing with the aim

/** The thing next to a place on the screen: a point, a size or a line. */
function findAt(at) {
  const { measurements } = measuring.view();
  const { camera } = stage;
  const screen = stage.size();
  const near = (items, radiusPx) =>
    nearestOnScreen(items, camera, screen, { ...at, radiusPx });
  const point = near(
    measurements.flatMap((m) => m.points),
    at.reach
  );
  if (point) return { kind: 'point', id: point.id, item: point };
  const area = near(
    measurements
      .filter((m) => m.isClosed)
      .map((m) => ({
        id: m.id,
        position: middleOf(m.points.map((p) => p.position)),
      })),
    at.reach * 1.3
  );
  if (area) return { kind: 'area', id: area.id };
  let best = null;
  let bestPx = at.reach;
  for (const segment of measurements.flatMap((m) => m.segments)) {
    const [a, b] = [segment.from, segment.to].map((p) =>
      toScreen(p, camera, screen)
    );
    if (!a.isAhead || !b.isAhead) continue;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const part =
      ((at.x - a.x) * dx + (at.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.max(0, Math.min(1, part));
    const px = Math.hypot(a.x + t * dx - at.x, a.y + t * dy - at.y);
    if (px < bestPx) {
      best = { kind: 'line', id: `${segment.fromId}-${segment.toId}` };
      bestPx = px;
    }
  }
  return best;
}
function tapAt(at) {
  if (el('overlay').dataset.mode === 'start' || isAiming()) return;
  news = '';
  show(findAt({ ...at, reach: 32 }));
}

/** The first point of a line that can be closed: that asks its question. */
const asksToClose = ({ active, whyNotClose }) =>
  aimed?.kind === 'point' && !whyNotClose && aimed.id === active.points[0].id;

// ------------------------------------------------------------- every frame

function onFrame({ timeMs }) {
  if (!glow) return;
  const { camera } = stage;
  const screen = stage.size();
  drawing.update(camera, screen);
  const ray = stage.currentRay();
  if (floorY === null && ray) {
    // Without a floor from AR the height starts at the phone: held at 1.4 m.
    floorY = ray.origin[1] < 0.5 ? ray.origin[1] - 1.4 : 0;
  }
  const isMeasuring = el('overlay').dataset.mode === 'measure';
  const view = measuring.view();
  const { open } = view;

  if (isMeasuring && !card && !open?.rays.length) {
    const reach = aimed ? 34 : 22;
    aimed = findAt({ x: screen.width / 2, y: screen.height / 2, reach });
    if (justMade && aimed?.id !== justMade) justMade = null;
    if (aimed?.id === justMade) aimed = null;
  } else if (!card) aimed = null;

  const guide =
    isMeasuring && open?.rays.length && ray ? guideFor(open, ray) : null;
  const isReady = guide
    ? guide.isOnSpot && isNewView(ray, open.rays)
    : !asksToClose(view);
  const part = hold.update({
    ray,
    steadiness: stage.steadiness(),
    isAllowed:
      isMeasuring &&
      isAiming(view) &&
      !card &&
      view.canAddRay &&
      isReady &&
      performance.now() > notBefore,
    holdMs: open?.rays.length ? HOLD.nextMs : HOLD.firstMs,
  });
  el('ring').classList.toggle('is-on', part > 0);
  // Given up, it fades the way it was; a taken view replaces it by the burst.
  if (part > 0) {
    el('ring').setAttribute('transform', `scale(${1 - 0.45 * part})`);
    el('ring-line').style.strokeDashoffset = 1 - part;
  }

  glow.update(camera, screen, guide, timeMs);
  showHints(guide, camera, screen);
  render(view, guide, isReady);
  if (part === 1) take(ray);
}

function guideFor(open, ray) {
  const [first] = open.rays;
  const isOn = isOnSpot(ray, open);
  spot ??= guessSpot(first, floorY);
  let better = open.quality.point;
  if (!better && isOn) {
    // On the way aside the aim itself tells how far away the spot is.
    const met = passing(first, ray);
    if (met?.angleDeg > 2) better = met.place;
  }
  if (better) spot = plus(spot, sub(better, spot), 0.25);
  const isNewPlace = open.rays.every(
    (r) => angleDeg(sub(r.origin, spot), sub(ray.origin, spot)) >= HOLD.newDeg
  );
  return {
    spot,
    rays: open.rays,
    floorY,
    isOnSpot: isOn,
    isNewPlace,
    isSpotSeen: toScreen(spot, stage.camera, stage.size()).isInView,
    ...placesAround(spot, open.rays, ray.origin),
  };
}

/** Points to what is worth finding and out of view: the spot, or a place. */
function showHints(guide, camera, screen) {
  let goals = [];
  if (guide && measuring.view().canAddRay) {
    if (guide.isSpotSeen && !guide.isNewPlace) {
      const eye = camera.position;
      goals = guide.next.map(({ position }) => {
        const wayM = Math.hypot(position[0] - eye.x, position[2] - eye.z);
        return { position, kind: 'place', text: `${wayM.toFixed(1)} m` };
      });
    } else if (!guide.isSpotSeen) {
      goals = [{ position: guide.spot, kind: 'spot', text: 'Spot' }];
    }
  }
  hints.forEach((hint, i) => {
    const goal = goals[i];
    const at = goal && toScreen(goal.position, camera, screen);
    hint.hidden = !goal || at.isInView;
    if (hint.hidden) return;
    const [x, y] = [Math.cos(at.angle), Math.sin(at.angle)];
    const halfW = screen.width / 2 - 36;
    const halfH = screen.height / 2 - (screen.height > 540 ? 190 : 60);
    const reach = Math.min(
      halfW / Math.max(1e-6, Math.abs(x)),
      halfH / Math.max(1e-6, Math.abs(y))
    );
    hint.dataset.kind = goal.kind;
    hint.style.translate = `${screen.width / 2 + x * reach}px ${screen.height / 2 + y * reach}px`;
    hint.firstElementChild.style.rotate = `${at.angle}rad`;
    setText(hint.lastElementChild, goal.text);
  });
}

// ------------------------------------------------------------- the one pill

const setText = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

/** `{ title, sub, go: [text, action, sub], quiet: [[text, action]] }` */
function render(view, guide, isReady) {
  const {
    title = '',
    sub = '',
    go,
    quiet = [],
  } = stage.isTrackingLost()
    ? {
        title: 'View lost',
        sub: 'Point at something with detail and move slowly',
      }
    : (cardText(view) ??
      (isAiming(view) && !asksToClose(view)
        ? aimingText(view, guide, isReady)
        : idleText(view)));
  el('say').hidden = !title;
  setText(el('title'), title);
  setText(el('sub'), sub);
  el('go').hidden = !go;
  if (go) {
    setText(el('go').firstElementChild, go[0]);
    setText(el('go').lastElementChild, go[2] ?? '');
  }
  quietButtons.forEach((button, i) => {
    button.hidden = !quiet[i];
    setText(button, quiet[i]?.[0] ?? '');
  });
  actions = { go: go?.[1], 0: quiet[0]?.[1], 1: quiet[1]?.[1] };
}
el('go').addEventListener('click', () => actions.go?.());
quietButtons.forEach((button, i) =>
  button.addEventListener('click', () => actions[i]?.())
);

function aimingText({ open, canAccept, canAddRay }, guide, isReady) {
  const keepOld = [
    'Keep the old one',
    () => {
      isBegun = false;
      measuring.cancelRetake();
    },
  ];
  if (!open?.rays.length) {
    return {
      title: 'Aim at a corner, hold still',
      sub: news || 'The circle closes and takes the view',
      quiet: [open?.isRetake ? keepOld : ['Cancel', stop]],
    };
  }
  const { quality, rays } = open;
  const quiet = [
    ['Undo', undo],
    canAccept
      ? [quality.state === 'good' ? 'Use it now' : 'Use it anyway', accept]
      : open.isRetake
        ? keepOld
        : ['Cancel', stop],
  ];
  if (!canAddRay) {
    return canAccept
      ? {
          title: `The spot is known to ${about(quality.errorM)}`,
          sub: 'Use it, or undo and try from further aside',
          quiet,
        }
      : {
          title: 'These views do not fit together',
          sub: 'Undo some of them, or cancel and begin again',
          quiet,
        };
  }
  let how = 'Keep the crosshair on the same spot';
  if (quality.state === 'conflict') how = 'One view was off. Aim once more';
  else if (quality.badRay !== null) how = 'One view was off and is left out';
  else if (quality.state === 'good') {
    how = `Good, ${about(quality.errorM)}. One more makes it sure`;
  } else if (canAccept)
    how = `Now ${about(quality.errorM)}. A wider step helps`;
  if (rays.length > 1 && !quality.point) how = 'Or undo the last view';
  if (!guide) return { title: 'Hold on', sub: '', quiet };
  let title = 'Hold still';
  if (!isReady) {
    const [next, other] = guide.next;
    if (!guide.isSpotSeen || (guide.isNewPlace && !guide.isOnSpot)) {
      title = 'Aim at the same spot';
      if (!quality.point || !canAccept) how = 'Then hold still';
    } else if (!next || other) title = 'Take a step to one side';
    else title = `Step to the ${next.fromMeDeg > 0 ? 'right' : 'left'}`;
  }
  return { title, sub: how, quiet };
}

function idleText(view) {
  const { active, canUndo, whyNotClose } = view;
  if (asksToClose(view)) {
    return {
      title: 'Close this as an area?',
      go: ['Close the area', closeArea],
      quiet: [['Change this point', () => show(aimed)]],
    };
  }
  const count = active?.points.length ?? 0;
  const isCrossed =
    whyNotClose === 'crosses' && aimed?.id === active.points[0].id;
  const sub = isCrossed ? 'The outline crosses itself: no area yet' : news;
  const quiet = [];
  if (count > 1) quiet.push(['Finish line', endLine]);
  if (aimed) {
    const name = aimed.kind === 'point' ? 'Change this point' : 'Details';
    quiet.push([name, () => show(aimed)]);
  } else if (canUndo) quiet.push(['Undo', undo]);
  if (count) return { go: ['Next point', begin, sub], quiet };
  return view.measurements.length
    ? { go: ['Start a new line', begin, sub], quiet }
    : {
        go: ['Set the first point', begin, sub || 'Tap here, then aim'],
        quiet,
      };
}

function cardText({ measurements }) {
  if (!card) return null;
  const shut = () => show(null);
  if (card.kind === 'leave') {
    return {
      title: 'Leave AR?',
      sub: 'The measurements are not kept',
      go: ['Stay here', shut],
      quiet: [['Leave', leave]],
    };
  }
  if (card.kind === 'point') {
    const point = measurements
      .flatMap((m) => m.points)
      .find((p) => p.id === card.id);
    return {
      title: `This point is ${about(point.quality.errorM)}`,
      sub: 'The old one stays until the new one is set',
      go: [
        'Measure it again',
        () => {
          answer('retake', '');
          notBefore = performance.now() + 500;
          spot = null;
        },
      ],
      quiet: [
        ['Delete', () => answer('delete', 'Point deleted')],
        ['Leave it', shut],
      ],
    };
  }
  if (card.kind === 'area') {
    const { area, isUncertain } = measurements.find((m) => m.id === card.id);
    const done = { quiet: [['Done', shut]] };
    if (!area || area.crosses) {
      return {
        title: 'This area has no size',
        sub: 'Its outline crosses itself. Measure a corner again',
        ...done,
      };
    }
    const isLevel = area.headline === 'level';
    const level = `${formatArea(area.levelM2)} seen from above`;
    const plane = `${formatArea(area.planeM2)} along the surface`;
    const lines = [isLevel ? plane : level];
    if (area.isBent) {
      lines.push(`Not flat: a corner is ${about(area.deviationM)} off`);
    }
    if (isUncertain) lines.push('Uncertain, the view jumped in between');
    return {
      title: isLevel ? level : plane,
      sub: lines.join('\n'),
      ...done,
    };
  }
  const segment = chosenSegment(measurements);
  const lines = [
    `Height difference ${formatLength(segment.heightM, { isSigned: true })}`,
    `Level distance ${formatLength(segment.levelM)}`,
  ];
  if (segment.isUncertain) lines.push('Uncertain, the view jumped in between');
  return {
    title: `${formatLength(segment.lengthM)}, ${about(segment.errorM)}`,
    sub: lines.join('\n'),
    quiet: [['Done', shut]],
  };
}

const chosenSegment = (measurements) =>
  card?.kind === 'line'
    ? measurements
        .flatMap((m) => m.segments)
        .find((s) => `${s.fromId}-${s.toId}` === card.id)
    : null;

/** The things in the room. The spot being aimed at is drawn by `glow`. */
function refresh() {
  if (!glow) return;
  const view = measuring.view();
  drawing.show({ ...view, open: null });
  glow.showLines(view, chosenSegment(view.measurements));
}

// For checks from the browser's console.
window.measureCheck = { stage, measuring, log };
