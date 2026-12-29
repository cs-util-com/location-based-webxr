// Line first: the picture is the trigger, the line lies below as a tape.
import { createMeasuring } from '../measure-shared/controller.js';
import { createDrawing, nearestOnScreen } from '../measure-shared/draw.js';
import { createLog } from '../measure-shared/log.js';
import { readSettings } from '../measure-shared/settings.js';
import {
  formatArea,
  formatLength,
  lengthOf,
  middleOf,
} from '../measure-shared/shape.js';
import { canStartAr, createStage } from '../measure-shared/stage.js';
import { angleDeg, distance } from '../measure-shared/vec.js';
import { button, leaveCard, lengthCard, pointCard } from './cards.js';
import {
  about,
  describeResult,
  drawSketch,
  guideOpenPoint,
  planStep,
} from './guide.js';
import { createTape, segmentId } from './tape.js';

const YELLOW = '#ffd21f';
const INK = '#14130f';
const COLOURS = {
  line: YELLOW,
  point: YELLOW,
  area: YELLOW,
  ray: '#ffffff',
  good: '#35d07f',
  weak: '#ff8a1f',
  uncertain: '#ff8a1f',
  conflict: '#ff5340',
  badRay: '#ff5340',
};
/** The crosshair is on a point when it is this close on the screen. */
const ON_POINT_PX = 20;
const GUIDE_MS = 120;
/** The same condition as in `style.css`. */
const LOW_SCREEN = matchMedia(
  '(orientation: landscape) and (max-height: 520px)'
);
const JUMPED = 'The view jumped, so this point starts again.';

const el = (id) => document.getElementById(id);
const overlay = el('overlay');
const settings = readSettings(location.search);
const log = createLog({
  page: 'measure-3-line-first',
  settings,
  screen: [screen.width, screen.height, devicePixelRatio],
  browser: navigator.userAgent,
});
const buzz = (...pattern) => navigator.vibrate?.(pattern);

// What only this view knows; the measuring itself is in the controller.
let stage;
let drawings = null;
/** A card that is no question of the controller: `{ segment }` or leaving. */
let sideCard = null;
let isFromPicture = false;
/** The measurement the tape shows while no line is active. */
let restingId = null;
let news = '';
let isReady = false;
let canAr = false;
let guideAtMs = 0;

const measuring = createMeasuring({
  settings,
  log,
  onChange: render,
  onMessage,
});
const tape = createTape(el('tape'), {
  point: choose,
  segment(segment) {
    sideCard = { segment };
    if (!measuring.answer(null)) render();
  },
  close: () => choose(measuring.view().active.points[0].id),
});

const allPoints = () => measuring.view().measurements.flatMap((m) => m.points);
const holderOf = (pointId) =>
  measuring
    .view()
    .measurements.find((m) => m.points.some((p) => p.id === pointId));
const numberIn = (measurement, pointId) =>
  measurement.points.findIndex((p) => p.id === pointId) + 1;

function onMessage(name, { pointId, isRetake } = {}) {
  if (name === 'point-finished') {
    const holder = holderOf(pointId);
    const number = numberIn(holder, pointId);
    const { errorM } = holder.points[number - 1].quality;
    restingId = holder.id;
    news = `Point ${number} ${isRetake ? 'measured again' : 'is set'}, ${about(errorM)}.`;
    buzz(25, 50, 45);
    flash('done');
  } else if (name === 'rays-dropped') {
    news = JUMPED;
    buzz(60);
  }
  render();
}

// ----------------------------------------------------------------- actions

function choose(pointId, fromPicture = false) {
  sideCard = null;
  isFromPicture = fromPicture;
  measuring.choose(pointId);
}
function closeCard() {
  sideCard = null;
  measuring.answer(null);
}
const hasCard = () => Boolean(sideCard || measuring.question());

function flash(kind) {
  const { classList } = el('aim');
  classList.remove('shot', 'done', 'no');
  // Reading a size lets the same animation start again.
  void el('aim').offsetWidth;
  classList.add(kind);
}

function tapPicture() {
  if (overlay.dataset.screen !== 'measure') return;
  if (hasCard()) {
    closeCard();
    render();
    return;
  }
  const isFree = !measuring.view().open && !stage.isTrackingLost();
  const under =
    isFree &&
    nearestOnScreen(allPoints(), stage.camera, stage.size(), {
      radiusPx: ON_POINT_PX,
    });
  if (under) {
    buzz(15);
    choose(under.id, true);
  } else {
    shoot();
  }
}

/** A second look from the first place teaches nothing, so it is not taken. */
const isSamePlace = ({ rays, quality }, ray) =>
  ['one-ray', 'same-view'].includes(quality.reason) &&
  rays.some(
    (r) =>
      angleDeg(r.direction, ray.direction) < 5 ||
      distance(r.origin, ray.origin) < 0.1
  );

function shoot() {
  news = '';
  const ray = stage.fireRay();
  const { open, canAddRay } = measuring.view();
  const isSame = ray && open && isSamePlace(open, ray);
  if (!ray || !canAddRay || isSame) {
    if (isSame) {
      news = 'That was the same place again.';
      log.addEvent('same-place');
    }
    flash('no');
    buzz(60);
    render();
    return;
  }
  buzz(15);
  flash('shot');
  isReady = false;
  if (measuring.fire(ray)?.state === 'conflict') buzz(60, 40, 60);
}

function answer(option, message = '') {
  restingId = measuring.question().measurementId;
  news = message;
  measuring.answer(option);
}
const ACTIONS = {
  accept: measuring.accept,
  keep: measuring.cancelRetake,
  restart() {
    const { pointId, isRetake } = measuring.view().open;
    measuring.leave();
    if (isRetake && measuring.choose(pointId)) measuring.answer('retake');
  },
  close: () => answer('close'),
  retake: () => answer('retake'),
  delete: () => answer('delete', 'The point is gone. Undo brings it back.'),
  here() {
    closeCard();
    shoot();
  },
  dismiss: closeCard,
  stop: leave,
  undo: measuring.undo,
  finish() {
    restingId = measuring.view().active.id;
    measuring.finishLine();
    buzz(25);
  },
  reopen: () => measuring.reopen(shownMeasurement().id),
};
overlay.addEventListener('click', (e) => {
  const { action } = e.target.closest('[data-action]')?.dataset ?? {};
  if (!action) return;
  news = '';
  if (action !== 'here') sideCard = null;
  ACTIONS[action]();
  render();
});

// ------------------------------------------------------------------ screens

el('leave').onclick = () => {
  if (!measuring.view().measurements.length) {
    leave();
    return;
  }
  measuring.answer(null);
  sideCard = { isLeaving: true };
  render();
};
function leave() {
  if (stage.isAr()) stage.endAr();
  else showStart();
}
function showStart() {
  sideCard = null;
  news = '';
  measuring.clear();
  overlay.dataset.screen = 'start';
  el('copy').hidden = !log.entries.length;
  el('begin').disabled = false;
  el('begin').textContent = canAr ? 'Start in AR' : 'Try it in the room';
}
function showMeasuring() {
  overlay.dataset.screen = 'measure';
  el('start-problem').hidden = true;
  el('room-help').hidden = stage.isAr();
  el('room-help').textContent = matchMedia('(pointer: coarse)').matches
    ? 'Practice room: drag to look, two fingers to walk.'
    : 'Practice room: drag to look, W A S D to walk, click to measure.';
  render();
}
el('begin').onclick = async () => {
  if (!canAr) {
    showMeasuring();
    return;
  }
  el('begin').disabled = true;
  el('begin').textContent = 'Starting';
  try {
    await stage.startAr();
  } catch (error) {
    canAr = false;
    showStart();
    el('start-problem').hidden = false;
    el('start-problem').textContent =
      `AR did not start (${error.message}). The practice room works without it.`;
  }
};
el('copy').onclick = async () => {
  el('copy').disabled = true;
  const { isCopied } = await log.copyLog();
  el('copy').disabled = false;
  el('copy').textContent = isCopied
    ? 'Log copied'
    : 'Could not copy, try again';
  setTimeout(() => (el('copy').textContent = 'Copy log'), 2500);
};

// ------------------------------------------------------------------- render

/** The one line on the tape: what a card or an open point is about first. */
function shownMeasurement() {
  const { measurements, active, open } = measuring.view();
  const id =
    measuring.question()?.measurementId ??
    (sideCard?.segment && holderOf(sideCard.segment.fromId)?.id) ??
    open?.measurementId ??
    active?.id ??
    restingId;
  return measurements.find((m) => m.id === id) ?? measurements.at(-1) ?? null;
}

/** How full the bead of the open point is: looks first, then exactness. */
function fillOf(open) {
  if (!open) return null;
  const { state, errorM, distanceM } = open.quality;
  const goodM = Math.max(
    settings.goodErrorM,
    settings.goodErrorPart * distanceM
  );
  const level = {
    none: open.rays.length ? 0.25 : 0,
    conflict: 0.4,
    weak: 0.4 + 0.35 * Math.min(1, goodM / errorM),
    good: 0.88,
  }[state];
  return { pointId: open.pointId, isRetake: open.isRetake, state, level };
}

function render() {
  if (!drawings) return;
  const view = measuring.view();
  const question = measuring.question();
  const shown = shownMeasurement();
  const { active, open } = view;
  const segment = sideCard?.segment ?? null;

  drawings.edge.show({
    measurements: view.measurements.map((m) => ({ ...m, area: null })),
  });
  drawings.main.show(view);
  drawings.lit.show({ measurements: litParts(shown, question, segment) });

  const fill = fillOf(open);
  const isGrowing = shown ? shown === active : true;
  tape.show({
    measurement: shown,
    fill,
    hasEnd: isGrowing,
    canClose: isGrowing && !view.whyNotClose,
    selected: segment ? segmentId(segment) : question?.pointId,
  });

  const canFinish = active?.points.length > 1 && !open;
  const canGoOn = !active && !open && shown && !shown.isClosed;
  el('case').disabled = !canFinish && !canGoOn;
  el('case').dataset.action = canGoOn ? 'reopen' : 'finish';
  el('case-action').textContent = canGoOn ? 'Go on' : 'Finish';
  el('total').textContent = totalOf(shown);

  el('aim').dataset.state = fill?.state ?? 'none';
  el('aim').style.setProperty('--fill', fill?.level ?? 0);
  el('undo').hidden = !view.canUndo;
  if (allPoints().length) el('room-help').hidden = true;
  overlay.classList.toggle('has-card', hasCard());
  renderCard(shown, question, segment);
  renderGuide();
}

function totalOf(shown) {
  const { area, totalM = 0 } = shown ?? {};
  if (!area || area.crosses) return formatLength(totalM);
  return formatArea(area.headline === 'level' ? area.levelM2 : area.planeM2);
}

/** The chosen thing again, larger, over the drawing of everything. */
function litParts(shown, question, segment) {
  const lit = (ids, segments) => [
    {
      points: shown.points
        .filter((p) => ids.includes(p.id))
        .map((p) => ({ ...p, acceptedAs: 'good', isRetaken: false })),
      segments,
      area: null,
    },
  ];
  if (segment) return lit([segment.fromId, segment.toId], [segment]);
  if (!question) return [];
  if (!question.options.includes('close')) return lit([question.pointId], []);
  // The side that closing would add.
  const [from, to] = [shown.points.at(-1), shown.points[0]].map(
    (p) => p.position
  );
  const side = { from, to, lengthM: lengthOf(from, to), isUncertain: false };
  return lit([question.pointId], [side]);
}

function renderCard(shown, question, segment) {
  const card = el('card');
  card.hidden = !hasCard();
  if (card.hidden) return;
  let anchor = null;
  if (question) {
    const { pointId } = question;
    const number = numberIn(shown, pointId);
    const [first, last] = [shown.points[0], shown.points.at(-1)];
    const canClose = question.options.includes('close');
    const isAiming = Boolean(measuring.view().open?.rays.length);
    card.innerHTML = pointCard({
      number,
      point: shown.points[number - 1],
      question,
      isAiming,
      isFromPicture,
      closingM: canClose ? lengthOf(last.position, first.position) : null,
    });
    anchor = tape.find(pointId);
  } else if (segment) {
    const [a, b] = [segment.fromId, segment.toId].map((id) =>
      numberIn(shown, id)
    );
    card.innerHTML = lengthCard(a, b, segment);
    anchor = tape.find(segmentId(segment));
  } else {
    card.innerHTML = leaveCard();
  }
  // The card grows out of what was tapped.
  const area = el('dock').getBoundingClientRect();
  const from = (anchor ?? el('leave')).getBoundingClientRect();
  const x = from.left + from.width / 2 - area.left;
  const { offsetWidth: width } = card;
  const between = (low, v, high) => Math.max(low, Math.min(high, v));
  const right = area.width - width - 10;
  // On a low screen it stays beside the middle: it must not cover what it is
  // about, and a second tap on the picture must not land on its buttons.
  const left = LOW_SCREEN.matches
    ? x < area.width / 2
      ? 10
      : right
    : between(10, x - width / 2, right);
  card.style.left = `${left}px`;
  card.style.setProperty('--tip', `${between(26, x - left, width - 26)}px`);
  card.classList.toggle('no-tip', !anchor);
}

function guideNow() {
  if (stage.isTrackingLost()) {
    return {
      title: 'Hold on, the phone lost its place.',
      note: 'Point it at something with detail and move slowly.',
    };
  }
  const { active, open, canAddRay, whyNotClose } = measuring.view();
  const shown = shownMeasurement();
  if (open) {
    const usualM = active?.points.at(-1)?.quality.distanceM ?? 2;
    // A full or disagreeing point needs something else than a step.
    const canStep = canAddRay && open.quality.state !== 'conflict';
    const plan = canStep
      ? planStep(open, stage.currentRay(), usualM, isReady)
      : null;
    // Old news must not stand in the way of what to do now.
    if (plan?.isReady) news = '';
    isReady = Boolean(plan?.isReady);
    const number = open.isRetake ? numberIn(shown, open.pointId) : null;
    return {
      plan,
      ...guideOpenPoint({ open, number, plan, canAddRay, news }),
    };
  }
  if (active) {
    const more = whyNotClose ? '' : 'Tap 1 on the tape to close an area.';
    return {
      title: 'Aim at the next point and tap.',
      note: `${news} ${more}`.trim(),
    };
  }
  if (shown && news !== JUMPED) {
    const { title, note } = describeResult(shown);
    return { isResult: true, title, note: `${news} ${note}`.trim() };
  }
  return {
    title: 'Put the dot on a corner and tap.',
    note: news || 'Tap anywhere on the picture.',
  };
}

const setText = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

function renderGuide() {
  const { title, note, buttons = [], plan = null, isResult } = guideNow();
  setText(el('title'), title);
  setText(el('note'), note);
  el('guide').classList.toggle('result', Boolean(isResult));
  const html = buttons
    .map(([action, text, isMain]) => button(action, text, isMain ? 'main' : ''))
    .join('');
  // A button must not be replaced between press and release.
  if (el('guide-buttons').dataset.html !== html) {
    el('guide-buttons').dataset.html = html;
    el('guide-buttons').innerHTML = html;
  }
  el('sketch').toggleAttribute('hidden', !plan);
  if (plan) drawSketch(el('sketch'), plan);
  const { state } = measuring.view().open?.quality ?? {};
  const mustStep = plan && !plan.isReady && ['none', 'weak'].includes(state);
  el('aim').dataset.step = mustStep ? plan.side : '';
  el('aim').dataset.ready = Boolean(plan?.isReady) && state !== 'good';
}

// -------------------------------------------------------------------- frame

/** What a card or a retake is about: places in the world, best one first. */
function wantedPlaces() {
  if (sideCard?.segment) {
    const { from, to } = sideCard.segment;
    return [middleOf([from, to]), from, to];
  }
  const { open } = measuring.view();
  const id =
    measuring.question()?.pointId ??
    (open?.isRetake && !open.rays.length ? open.pointId : null);
  return allPoints()
    .filter((p) => p.id === id)
    .map((p) => p.position);
}

/** From the middle of the screen in pixels, for a place behind too. */
function onScreen([px, py, pz]) {
  const { matrixWorldInverse, projectionMatrix } = stage.camera;
  const e = matrixWorldInverse.elements;
  const [x, y, z] = [0, 1, 2].map(
    (i) => e[i] * px + e[i + 4] * py + e[i + 8] * pz + e[i + 12]
  );
  const { width, height } = stage.size();
  const right = (x * projectionMatrix.elements[0] * width) / 2;
  const down = (-y * projectionMatrix.elements[5] * height) / 2;
  const isSeen =
    z < 0 && Math.abs(right / z) < width / 2 && Math.abs(down / z) < height / 2;
  return { right, down, isSeen };
}

/** An arrow leads to a chosen thing that is out of the picture. */
function pointTheWay() {
  const [best, ...others] = wantedPlaces().map(onScreen);
  const pointer = el('pointer');
  pointer.hidden = !best || [best, ...others].some((p) => p.isSeen);
  if (pointer.hidden) return;
  const turn = Math.atan2(best.down, best.right);
  // Close to the middle, where no card or guide is.
  const reach = hasCard() ? 40 : 86;
  pointer.style.transform = `rotate(${turn}rad) translateX(${reach}px)`;
}

function onFrame({ timeMs }) {
  if (!drawings) return;
  for (const drawing of Object.values(drawings)) {
    drawing.update(stage.camera, stage.size());
  }
  if (overlay.dataset.screen !== 'measure') return;
  pointTheWay();
  if (timeMs - guideAtMs > GUIDE_MS) {
    guideAtMs = timeMs;
    renderGuide();
  }
}

try {
  stage = createStage({ overlay, settings, onFrame });
} catch (error) {
  el('start-problem').hidden = false;
  el('start-problem').textContent =
    `This page needs 3D graphics in the browser (${error.message}).`;
  el('begin').hidden = true;
  throw error;
}
drawings = {
  // A dark edge under the yellow line keeps it readable on a white wall.
  edge: createDrawing(stage.scene, {
    line: INK,
    uncertain: INK,
    lineWidthPx: 9,
  }),
  // The ring of an open point is wide enough to leave the target free.
  main: createDrawing(stage.scene, {
    ...COLOURS,
    lineWidthPx: 5,
    openPointPx: 40,
  }),
  lit: createDrawing(stage.scene, {
    ...COLOURS,
    lineWidthPx: 10,
    pointPx: 40,
    labelPx: 36,
  }),
};
// Groups are drawn in the order of these numbers.
Object.values(drawings).forEach(({ group }, i) => {
  group.renderOrder = i + 1;
});

stage.on('tap', tapPicture);
stage.on('frameMoved', (data) => measuring.frameMoved(data));
stage.on('trackingLost', () => {
  log.addEvent('tracking-lost');
  buzz(60);
  render();
});
stage.on('trackingBack', render);
stage.on('worldChanged', ({ isAr }) => {
  // The two worlds share no place, so nothing measured can stay.
  measuring.clear();
  log.addEvent('world', { isAr, viewport: stage.size() });
  if (isAr) showMeasuring();
  else showStart();
});
window.addEventListener('resize', render);

canAr = await canStartAr();
showStart();
// For checks from the browser's console.
window.measureCheck = { stage, measuring, log };
