// The check page: every part of this folder behind a plain button.
import { createMeasuring } from './controller.js';
import { createDrawing, nearestOnScreen } from './draw.js';
import { createLog } from './log.js';
import { compareKnownDistance, repeatOneMark } from './repeat.js';
import { nearestTruth } from './room-points.js';
import { readSettings } from './settings.js';
import { formatArea, formatError, formatLength } from './shape.js';
import { canStartAr, createStage } from './stage.js';

const REASONS = {
  'no-rays': 'Aim at a point and fire a ray.',
  'one-ray': 'Step to the side, aim at the same spot, fire again.',
  'same-view': 'Too close to the last view. Step further to the side.',
  degenerate: 'These rays do not meet. Drop the point and start again.',
  'behind-camera': 'These rays do not meet in front of you. Undo the last one.',
  'too-far': 'The rays meet too far away. Go closer or step further aside.',
  'few-rays': 'Good start. One more view.',
  'small-angle': 'Not exact yet. Step further to the side.',
  'large-error': 'Not exact yet. Go closer or add a ray.',
  'views-disagree': 'The views disagree. Aim once more.',
  ok: 'Good.',
};
const WHY_NOT_CLOSE = {
  'few-points': 'An area needs three points.',
  'open-point': 'Finish or drop the open point to close the area.',
  crosses: 'The outline crosses itself, so it has no area.',
};
const MESSAGES = {
  'point-finished': 'Point finished.',
  'rays-dropped': 'The tracking moved. The rays of this point were dropped.',
  'no-more-rays': 'No more rays for this point. Accept it or drop it.',
};

const el = (id) => document.getElementById(id);
const settings = readSettings(location.search);
const log = createLog({
  page: 'measure-shared',
  settings,
  screen: [screen.width, screen.height, devicePixelRatio],
  browser: navigator.userAgent,
});
let stage;
let drawing;
let message = '';
const measuring = createMeasuring({
  settings,
  log,
  onChange: render,
  onMessage: (name) => {
    message = MESSAGES[name] ?? '';
    render();
  },
});

try {
  stage = createStage({ overlay: el('overlay'), settings, onFrame });
  drawing = createDrawing(stage.scene);
} catch (error) {
  el('status').textContent = `This page needs WebGL: ${error.message}`;
  throw error;
}
stage.on('frameMoved', (data) => measuring.frameMoved(data));
stage.on('trackingLost', () => {
  log.addEvent('tracking-lost');
  render();
});
stage.on('trackingBack', render);
stage.on('worldChanged', ({ isAr }) => {
  // The two worlds share no place, so nothing measured can stay.
  measuring.clear();
  log.addEvent('world', { isAr, viewport: stage.size() });
  el('ar').textContent = isAr ? 'End AR' : 'Start AR';
  el('help').hidden = isAr;
});

const press = (id, action) =>
  el(id).addEventListener('click', () => {
    message = '';
    action();
    render();
  });
press('fire', () => measuring.fire(stage.fireRay()));
press('accept', measuring.accept);
press('undo', measuring.undo);
press('cancel', measuring.leave);
press('finish-line', measuring.finishLine);
press('choose', () => {
  const points = measuring.view().measurements.flatMap((m) => m.points);
  const point = nearestOnScreen(points, stage.camera, stage.size());
  if (point) measuring.choose(point.id);
  else message = 'Put the crosshair on a finished point first.';
});
press('reopen', () => {
  const last = measuring.view().measurements.at(-1);
  if (last) measuring.reopen(last.id);
});
for (const button of document.querySelectorAll('[data-answer]')) {
  button.addEventListener('click', () => {
    measuring.answer(button.dataset.answer || null);
  });
}

el('copy').addEventListener('click', async () => {
  el('copy').disabled = true;
  const { isCopied } = await log.copyLog();
  el('copy').disabled = false;
  el('copy').textContent = isCopied ? 'Copied' : 'Could not copy';
  setTimeout(() => (el('copy').textContent = 'Copy log'), 2000);
});
el('ar').addEventListener('click', async () => {
  el('ar').disabled = true;
  message = '';
  try {
    await (stage.isAr() ? stage.endAr() : stage.startAr());
  } catch (error) {
    message = `AR did not start: ${error.message}`;
  }
  el('ar').disabled = false;
  render();
});
canStartAr().then((can) => (el('ar').hidden = !can));

const degrees = (value) => (value === null ? '-' : `${value.toFixed(2)}°`);
const showResult = (kind, result, text) => {
  log.addEvent(kind, { result });
  el('result').textContent = text;
};
press('repeat', () => {
  const { active, measurements } = measuring.view();
  const points = (active ?? measurements.at(-1))?.points ?? [];
  const found = repeatOneMark(
    points.map((p) => p.rays),
    settings
  );
  showResult(
    'repeat-one-mark',
    found,
    `Measured ${found.times} times, scatter ${formatLength(found.spreadM ?? NaN)}, farthest ${formatLength(found.farthestM ?? NaN)}, aiming error ${degrees(found.aimDeg)}`
  );
});
press('known-test', () => {
  const knownM = Number(el('known').value);
  if (!(knownM > 0)) {
    el('result').textContent = 'Type how far the marks are apart.';
    return;
  }
  const visits = measuring
    .view()
    .measurements.filter((m) => m.points.length === 2 && !m.isUncertain)
    .map(({ points: [a, b] }) => ({ a: a.rays, b: b.rays }));
  const found = compareKnownDistance(visits, knownM, settings);
  const rows = found.visits.map(
    (v) =>
      `from ${v.fromM.toFixed(1)} m: ${(v.lengthM * 100).toFixed(1)} cm, off by ${(v.errorM * 100).toFixed(1)} cm`
  );
  showResult(
    'repeat-two-marks',
    { knownM, ...found },
    rows.length
      ? `${rows.join('\n')}\naiming error ${degrees(found.aimDeg)}, crosshair off: right ${degrees(found.offsetRightDeg)}, up ${degrees(found.offsetUpDeg)}`
      : 'Measure both marks as a line of two points, from about 2 m, then a new line from about 5 m.'
  );
});

function statusOf({ open }) {
  if (stage.isTrackingLost()) return 'Tracking lost. Hold on.';
  if (message) return message;
  if (!open) return REASONS['no-rays'];
  const { quality } = open;
  const again = open.isRetake ? 'Measuring again. ' : '';
  const bad = quality.badRay === null ? '' : ' One ray missed and is left out.';
  return `${again}${REASONS[quality.reason]}${bad}`;
}

function factsOf({ open, active, measurements }) {
  if (open?.quality.point) {
    const { quality } = open;
    return `${open.rays.length} rays, ${quality.angleDeg.toFixed(0)}° apart, ${formatError(quality.errorM)}`;
  }
  if (open) return `${open.rays.length} rays`;
  const shown = active ?? measurements.at(-1);
  if (!shown) return '';
  const count = shown.points.length;
  const parts = [count === 1 ? '1 point' : `${count} points`];
  if (shown.segments.length) parts.push(formatLength(shown.totalM));
  if (shown.area?.crosses) parts.push(WHY_NOT_CLOSE.crosses);
  else if (shown.area) {
    parts.push(
      `level area ${formatArea(shown.area.levelM2)}`,
      `in its plane ${formatArea(shown.area.planeM2)}`
    );
  }
  if (shown.isUncertain) parts.push('uncertain: the tracking moved');
  const last = shown.points.at(-1);
  if (!stage.isAr()) {
    const { name, distanceM } = nearestTruth(last.position);
    parts.push(`last point ${(distanceM * 100).toFixed(1)} cm from ${name}`);
  }
  return parts.join(', ');
}

function render() {
  if (!drawing) return;
  const view = measuring.view();
  drawing.show(view);
  const isLost = stage.isTrackingLost();
  el('status').textContent = statusOf(view);
  el('facts').textContent = factsOf(view);
  el('crosshair').dataset.state = view.open?.quality.state ?? 'none';
  el('fire').disabled = isLost || !view.canAddRay;
  el('accept').disabled = !view.canAccept;
  el('accept').textContent =
    view.open?.quality.state === 'weak' ? 'Accept anyway' : 'Accept point';
  el('undo').disabled = !view.canUndo;
  el('cancel').disabled = !view.open;
  el('finish-line').disabled = !view.active;
  el('choose').disabled = !view.measurements.some((m) => m.points.length);

  const question = measuring.question();
  el('question').hidden = !question;
  for (const button of document.querySelectorAll('[data-answer]')) {
    const { answer } = button.dataset;
    button.hidden = Boolean(answer) && !question?.options.includes(answer);
  }
  el('question-text').textContent = question?.options.includes('close')
    ? 'Close this as an area?'
    : `What to do with this point? ${WHY_NOT_CLOSE[question?.closeProblem] ?? ''}`;
}

function onFrame() {
  drawing?.update(stage.camera, stage.size());
}

render();
// For checks from the browser's console.
window.measureCheck = { stage, measuring, log };
