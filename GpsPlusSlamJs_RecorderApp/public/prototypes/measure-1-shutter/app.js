// The shutter page: one button that always does the next right thing.
import { createMeasuring } from '../measure-shared/controller.js';
import { createDrawing, nearestOnScreen } from '../measure-shared/draw.js';
import { createLog } from '../measure-shared/log.js';
import { readSettings } from '../measure-shared/settings.js';
import { formatArea, formatLength } from '../measure-shared/shape.js';
import { canStartAr, createStage } from '../measure-shared/stage.js';
import { plus, sub } from '../measure-shared/vec.js';
import { aboutError, advise, readAim } from './guide.js';

const TICK_MS = 80;
/** A shot waits this long for a hand that still moves. */
const STEADY_WAIT_MS = 600;
/** A second press in this time shoots although the camera did not move. */
const INSIST_MS = 4000;

const el = (id) => document.getElementById(id);
const overlay = el('overlay');
const settings = readSettings(location.search);
const log = createLog({
  page: 'measure-1-shutter',
  settings,
  screen: [screen.width, screen.height, devicePixelRatio],
  browser: navigator.userAgent,
});

let stage;
let drawing;
let isArOffered = false;
/** A short message instead of the guidance: `{ text, detail, untilMs }`. */
let notice = null;
/** `{ kind: 'segment' | 'shape' | 'leave', ... }`; points: `question()`. */
let card = null;
let focus = null;
let advice = null;
let shotAskedMs = null;
let warnedMs = -Infinity;
let shotCount = 0;
let lastTickMs = 0;

const measuring = createMeasuring({
  settings,
  log,
  onChange: () => {
    if (!drawing) return;
    drawing.show(measuring.view());
    render();
  },
  onMessage,
});

try {
  stage = createStage({ overlay, settings, onFrame });
  drawing = createDrawing(stage.scene, {
    line: '#ffa62b',
    area: '#ffa62b',
    good: '#ffa62b',
    ray: '#ffffff',
    weak: '#ffe2b5',
    conflict: '#ffffff',
    badRay: '#8d97a3',
    uncertain: '#cdd5de',
    openPointPx: 30,
  });
} catch (error) {
  el('problem').textContent = 'This page needs 3D graphics in the browser.';
  throw error;
}
stage.on('frameMoved', (data) => measuring.frameMoved(data));
stage.on('trackingLost', () => {
  log.addEvent('tracking-lost');
  shotAskedMs = null;
  render();
});
stage.on('trackingBack', render);
stage.on('worldChanged', ({ isAr }) => {
  // The two worlds share no place, so nothing measured can stay.
  measuring.clear();
  log.addEvent('world', { isAr, viewport: stage.size() });
  if (!isAr) showStart();
});
stage.on('tap', pick);

// ------------------------------------------------------------- the shutter

const vibrate = (pattern) => navigator.vibrate?.(pattern);
const isOpenPoint = () => Boolean(measuring.view().open?.rays.length);

const SHUTTER = {
  ready: askShot,
  plain: askShot,
  wait() {
    const nowMs = performance.now();
    if (nowMs - warnedMs < INSIST_MS) return askShot();
    warnedMs = nowMs;
    vibrate([15, 60, 15]);
    say('Step to the side first', 'From here a shot adds nothing.', 1400);
    el('sight').animate(
      [0, -10, 10, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      260
    );
  },
  accept: () => measuring.accept(),
  undo: () => measuring.undo(),
  close: () => measuring.choose(focus.id),
  off() {},
};
el('shutter').onclick = () => {
  // Between two ticks the view may have moved on; the person sees the button.
  const act = SHUTTER[advice.shutter.kind];
  if (advice.shutter.kind !== 'wait') notice = null;
  act();
  render();
};

function askShot() {
  shotAskedMs ??= performance.now();
}
function shootWhenSteady() {
  if (shotAskedMs === null) return;
  const isLate = performance.now() - shotAskedMs > STEADY_WAIT_MS;
  if (stage.steadiness().isMoving && !isLate) return;
  shotAskedMs = null;
  warnedMs = -Infinity;
  const finished = measuring.view().active?.points.length;
  const quality = measuring.fire(stage.fireRay());
  if (!quality) return render();
  shotCount++;
  if (measuring.view().active?.points.length === finished) {
    vibrate(14);
    el('ring').animate(
      [{ transform: 'scale(0.9)' }, { transform: 'none' }],
      200
    );
    if (quality.badRay !== null) {
      say(
        'One shot missed the spot',
        'It does not count. Aim once more.',
        2500
      );
    }
  }
  render();
}

function onMessage(name, data) {
  if (name === 'point-finished') {
    const point = measuring
      .view()
      .measurements.flatMap((m) => m.points)
      .find((p) => p.id === data.pointId);
    say(
      data.isRetake ? 'New position set' : 'Point set',
      aboutError(point.quality.errorM).replace('about', 'About'),
      2000,
      true
    );
    vibrate([18, 50, 34]);
    el('ripple').animate(
      [
        { opacity: 1, transform: 'none', strokeWidth: 7 },
        { opacity: 1, transform: 'scale(0.16)', offset: 0.45 },
        { opacity: 0, transform: 'scale(1.15)', strokeWidth: 1 },
      ],
      { duration: 700, easing: 'ease-in-out' }
    );
  } else if (name === 'rays-dropped') {
    say('The view jumped', 'Start this point again. The others stay.', 3000);
  } else {
    render();
  }
}

function say(text, detail = '', forMs = 1800, isDone = false) {
  notice = { text, detail, isDone, untilMs: performance.now() + forMs };
  render();
}

// ---------------------------------------------------------- the quiet ones

el('undo').onclick = () => {
  notice = null;
  measuring.undo();
};
const EXTRA = {
  accept: () => measuring.accept(),
  'finish-line'() {
    const { id } = measuring.view().active;
    measuring.finishLine();
    openCard({ kind: 'shape', id });
  },
  choose: () => measuring.choose(focus.id),
  details: () => openCard(focus),
};
el('extra').onclick = () => {
  notice = null;
  EXTRA[advice.extra.action]();
};
el('leave').onclick = () => {
  if (!measuring.view().measurements.length) leave();
  else openCard({ kind: 'leave' });
};

// ------------------------------------------- what is under the crosshair

/** The point, length or area at a place of the screen, the middle by itself. */
function thingAt(place, radiusPx) {
  const find = (items, factor) =>
    nearestOnScreen(items, stage.camera, stage.size(), {
      ...place,
      radiusPx: radiusPx * factor,
    });
  const { measurements, active } = measuring.view();
  const point = find(
    measurements.flatMap((m) => m.points),
    1
  );
  if (point) {
    return {
      kind: 'point',
      id: point.id,
      isFirst: point === active?.points[0],
      isLast: point === active?.points.at(-1),
    };
  }
  const areas = measurements
    .filter((m) => m.area)
    .map(({ id, points }) => ({
      kind: 'shape',
      id,
      position: points
        .reduce((sum, p) => plus(sum, p.position), [0, 0, 0])
        .map((v) => v / points.length),
    }));
  const places = measurements.flatMap((m) =>
    m.segments.flatMap(({ from, to, fromId, toId }) =>
      Array.from({ length: 41 }, (_, i) => ({
        kind: 'segment',
        fromId,
        toId,
        position: plus(from, sub(to, from), i / 40),
      }))
    )
  );
  return find(areas, 1) ?? find(places, 0.8);
}

/** A tap on the picture. In AR it means what the crosshair is on. */
function pick(place) {
  if (el('hud').hidden) return;
  if (cardContent()) return closeCard();
  const thing = thingAt(place, 34);
  if (!thing) return;
  if (isOpenPoint()) {
    say('Finish this point first', 'Or undo its shots.');
  } else if (thing.kind === 'point') measuring.choose(thing.id);
  else openCard(thing);
}

// ---------------------------------------------------------------- the card

function openCard(next) {
  card = next;
  notice = null;
  render();
}
function closeCard() {
  card = null;
  if (!measuring.answer(null)) render();
}

const answer = (option, text) => () => {
  card = null;
  measuring.answer(option);
  if (text) say(text, 'Undo brings it back.');
};
const button = (label, act, isMain = false) => ({ label, act, isMain });

/** `{ title, value, note, rows, buttons }` or null when no card is open. */
function cardContent() {
  const question = measuring.question();
  if (question) return pointCard(question);
  if (card?.kind === 'segment') return segmentCard(card);
  if (card?.kind === 'shape') return shapeCard(card);
  if (card?.kind === 'leave') {
    return {
      title: 'Leave measuring?',
      note: 'What you measured is not kept.',
      buttons: [
        button('Leave', leave),
        button('Keep measuring', closeCard, true),
      ],
    };
  }
  return null;
}

function pointCard({ pointId, measurementId, options, closeProblem }) {
  const holder = measuring
    .view()
    .measurements.find((m) => m.id === measurementId);
  const index = holder.points.findIndex((p) => p.id === pointId);
  const { quality, acceptedAs } = holder.points[index];
  const canClose = options.includes('close');
  const close = () => {
    answer('close')();
    openCard({ kind: 'shape', id: measurementId });
  };
  const weak = acceptedAs === 'weak' ? ', a weak point' : '';
  const why =
    closeProblem === 'crosses'
      ? ' The outline crosses itself, so it cannot be an area.'
      : '';
  return {
    title: canClose ? 'Close this as an area?' : `Point ${index + 1}`,
    note: canClose
      ? `It joins point ${holder.points.length} with point 1.`
      : `${aboutError(quality.errorM).replace('about', 'About')}${weak}.${why}`,
    buttons: [
      ...(canClose ? [button('Close area', close, true)] : []),
      button('Measure again', answer('retake')),
      button('Delete point', answer('delete', 'Point deleted')),
    ],
  };
}

function segmentCard({ fromId, toId }) {
  const segment = measuring
    .view()
    .measurements.flatMap((m) => m.segments)
    .find((s) => s.fromId === fromId && s.toId === toId);
  if (!segment) return null;
  return {
    title: 'Length',
    value: formatLength(segment.lengthM),
    note: segment.isUncertain
      ? 'Not certain: the view jumped between these two points.'
      : aboutError(segment.errorM).replace('about', 'About'),
    rows: [
      ['Height difference', formatLength(Math.abs(segment.heightM))],
      ['Level distance', formatLength(segment.levelM)],
    ],
  };
}

function shapeCard({ id }) {
  const shape = measuring.view().measurements.find((m) => m.id === id);
  if (!shape) return null;
  const { area, points, totalM } = shape;
  const goOn = button('Add more points', () => {
    card = null;
    measuring.reopen(id);
  });
  const next = button('Next measurement', closeCard, true);
  const doubt = shape.isUncertain
    ? 'Not certain: the view jumped in between.'
    : '';
  if (!area) {
    return {
      title: points.length === 2 ? 'Line' : `Line of ${points.length} points`,
      value: formatLength(totalM),
      note: doubt,
      buttons: [goOn, next],
    };
  }
  if (area.crosses) {
    return {
      title: 'Area',
      note: 'The outline crosses itself, so it has no size. Measure a point again.',
      buttons: [goOn, next],
    };
  }
  const level = ['Level area, from above', formatArea(area.levelM2)];
  const plane = ['Area of the surface', formatArea(area.planeM2)];
  const [main, other] =
    area.headline === 'level' ? [level, plane] : [plane, level];
  return {
    title: main[0],
    value: main[1],
    note: area.isBent ? 'The corners do not lie in one flat surface.' : doubt,
    rows: [other, ['Length around', formatLength(totalM)]],
    buttons: [goOn, next],
  };
}

let shownCard = '';
function renderCard() {
  const content = cardContent();
  // Kept while nothing changed, so that no button goes away under a finger.
  const key = JSON.stringify([content, card, measuring.question()]);
  if (key === shownCard) return;
  shownCard = key;
  overlay.toggleAttribute('data-card', Boolean(content));
  el('card').hidden = !content;
  if (!content) return;
  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const { title, value, note, rows = [], buttons = [] } = content;
  const parts = [make('h2', '', title)];
  if (value) parts.push(make('p', 'value', value));
  if (note) parts.push(make('p', 'note', note));
  if (rows.length) {
    const list = document.createElement('dl');
    for (const [name, size] of rows) {
      list.append(make('dt', '', name), make('dd', '', size));
    }
    parts.push(list);
  }
  if (buttons.length) {
    const row = make('div', 'row', '');
    for (const { label, act, isMain } of buttons) {
      const node = make('button', isMain ? 'main' : 'quiet', label);
      node.onclick = act;
      row.append(node);
    }
    parts.push(row);
  }
  const shut = el('leave').cloneNode(true);
  shut.removeAttribute('id');
  shut.setAttribute('aria-label', 'Close');
  shut.onclick = closeCard;
  el('card').replaceChildren(...parts, shut);
}

// ------------------------------------------------------------- every tick

function onFrame({ timeMs }) {
  drawing?.update(stage.camera, stage.size());
  if (!drawing || el('hud').hidden) return;
  clearTheTarget();
  shootWhenSteady();
  if (timeMs - lastTickMs < TICK_MS) return;
  lastTickMs = timeMs;
  render();
}

/** Fades a size that is written over the spot the crosshair is on. */
function clearTheTarget() {
  const size = stage.size();
  for (const thing of drawing.group.children) {
    if (!thing.isSprite || !thing.userData.ratio) continue;
    const item = { position: thing.position.toArray() };
    // A size stands above its place, so look a little below the middle.
    const place = { y: size.height / 2 + 22, radiusPx: 48 };
    const isInTheWay = nearestOnScreen([item], stage.camera, size, place);
    thing.material.opacity = isInTheWay ? 0.2 : 1;
  }
}

const setText = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

function render() {
  if (!drawing || el('hud').hidden) return;
  renderCard();
  const view = measuring.view();
  const aim = readAim(view.open, stage.currentRay(), settings);
  focus = view.open || cardContent() ? null : thingAt({}, 24);
  advice = advise({ view, aim, focus, isLost: stage.isTrackingLost() });
  if (notice && performance.now() > notice.untilMs) notice = null;
  // A lost view is more urgent than any message.
  const shown = notice && !stage.isTrackingLost() ? notice : advice;
  setText(el('text'), shown.text);
  setText(el('detail'), shown.detail);

  const { kind, label } = advice.shutter;
  const isDone = shown.isDone && kind === 'ready';
  const { dataset } = el('shutter');
  dataset.kind = isDone ? 'done' : kind;
  setText(el('shutter-label'), isDone ? 'Next point' : label);
  el('shutter').toggleAttribute('data-busy', shotAskedMs !== null);
  // The colour says "now": only once a shot continues a point.
  el('shutter').toggleAttribute('data-hot', kind === 'ready' && isOpenPoint());
  el('undo').classList.toggle('is-off', !view.canUndo || kind === 'undo');
  el('extra').classList.toggle('is-off', !advice.extra);
  if (advice.extra) setText(el('extra'), advice.extra.label);

  overlay.toggleAttribute('data-aiming', Boolean(view.open));
  overlay.toggleAttribute('data-full', aim.locked === 1);
  overlay.dataset.side = advice.side ?? '';
  const ring = el('ring');
  ring.querySelector('.ring-live').style.setProperty('--part', aim.live);
  ring.querySelector('.ring-locked').style.setProperty('--part', aim.locked);
  el('walk-help').hidden = stage.isAr() || shotCount > 1;
}

// --------------------------------------------------------------- the start

function showStart() {
  card = null;
  notice = null;
  shotAskedMs = null;
  el('hud').hidden = true;
  el('card').hidden = true;
  shownCard = '';
  overlay.removeAttribute('data-card');
  el('start').hidden = false;
  el('copy').hidden = log.entries.length === 0;
  el('go').textContent = isArOffered ? 'Start in AR' : 'Try it in the room';
  el('go').disabled = false;
}
function showHud() {
  el('start').hidden = true;
  el('hud').hidden = false;
  render();
}
function leave() {
  if (stage.isAr()) stage.endAr();
  else {
    measuring.clear();
    showStart();
  }
}

el('go').onclick = async () => {
  el('problem').textContent = '';
  if (isArOffered) {
    el('go').disabled = true;
    el('go').textContent = 'Starting';
    try {
      await stage.startAr();
    } catch (error) {
      log.addEvent('ar-failed', { reason: error.message });
      isArOffered = false;
      showStart();
      el('problem').textContent =
        'AR did not start. Reload to try again, or look around in the room.';
      return;
    }
  }
  showHud();
};
el('copy').onclick = async () => {
  el('copy').disabled = true;
  const { isCopied } = await log.copyLog();
  el('copy').disabled = false;
  el('copy').textContent = isCopied ? 'Copied' : 'Could not copy';
  setTimeout(() => (el('copy').textContent = 'Copy log'), 2000);
};
canStartAr().then((can) => {
  isArOffered = can;
  showStart();
});

// For checks from the browser's console.
window.measurePage = { stage, measuring, log };
