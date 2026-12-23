/**
 * The page round the table: opening a file, the labels, the words, and what a
 * finger, a mouse and the keys do. Everything drawn in 3D is stage.js.
 */
import { buildDemoPackage, packageFile, PackageError, readPackage } from '../splat-viewer-shared/splat-demo-package.mjs';
import { measureSplats, readSplats, walkLine } from './walk.js';

const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const prefers = (what) => matchMedia(what).matches;
const reduced = prefers('(prefers-reduced-motion: reduce)');
const still = query.get('still') === '1';
const phone = prefers('(pointer: coarse)');
const numberOf = (key, fallback) => {
  const value = Number(query.get(key) ?? Number.NaN);
  return Number.isFinite(value) ? value : fallback;
};
/** Splats a phone draws at once; above it the table shows a share of them. */
const BUDGET = numberOf('budget', phone ? 600_000 : 2_500_000);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

const REFUSALS = {
  'not-a-package': ['This is not a saved walk', 'Choose the zip that the training page saved for you. Its name ends in -splat.zip.'],
  practice: ['This file is from a practice run', 'It holds no picture of your place. Train the walk once more without practice, then save it again.'],
  newer: ['This file is newer than this page', 'Reload the page. If that does not help, this viewer has to be updated first.'],
  damaged: ['This file is damaged', 'It may not have been copied to the end. Copy it once more and open the new copy.'],
  empty: ['No stretch was finished', 'The file is fine, but there is nothing to look at in it yet. Finish at least one stretch and save again.'],
};
const VERDICTS = {
  good: { word: 'Good', head: 'This stretch turned out well', say: 'Near your path it looks as you saw it.' },
  weak: { word: 'Weak', head: 'This stretch came out soft', say: 'You will recognise the place, but it is blurred.' },
  poor: { word: 'Poor', head: 'This stretch did not turn out', say: 'Only rough shapes are there, and a lot of haze.' },
  missing: { word: 'Not in the file', head: 'This stretch is missing', say: 'It was not finished when the file was saved, so there is nothing to show between these two lines.' },
  unknown: { word: 'Not checked', head: 'Nobody checked this stretch', say: 'It may look right or not. See for yourself.' },
};
const HINTS = {
  table: 'Tap a place to stand in it. Drag to turn it.',
  inside: 'Drag to look around. Tap the path to walk on.',
  normal: 'Near your path it looks right. Further off it falls apart, and that is normal.',
};

const app = { mode: 'start', stage: null, making: null, pkg: null, open: null, run: 0, seen: new Set(), afterCard: null, loading: null, looks: 0 };
const themeOf = () => query.get('theme') ?? (prefers('(prefers-color-scheme: light)') ? 'light' : 'dark');
document.documentElement.dataset.theme = themeOf();

// --- the page's words -------------------------------------------------------

const verdictOf = (part) => (part.status === 'missing' || part.info.splat === null ? 'missing' : (part.info.verdict in VERDICTS ? part.info.verdict : 'unknown'));

function showCard(head, say, action, go, example = false) {
  $('card-head').textContent = head;
  $('card-say').textContent = say;
  $('card-go').textContent = action;
  app.afterCard = go;
  $('card-example').hidden = !example;
  $('card').hidden = false;
}

function refresh() {
  const { stage, mode } = app;
  const here = mode === 'walk' && stage !== null && stage.line !== null;
  const inside = here && (stage.diving ? stage.diving.to === 1 : stage.dive > 0.5);
  const card = !$('card').hidden;
  $('walk').hidden = !here || card;
  $('tags').hidden = !here || inside || card || stage.dive > 0.02;
  if ($('main').hidden !== !(here && !card && app.open === null && (inside || !stage.isWhole))) $('main').hidden = !$('main').hidden;
  $('main').textContent = inside ? 'Back to the table' : 'Whole walk';
  const where = $('where');
  where.hidden = !inside || card || app.open !== null;
  if (inside) {
    const part = stage.partAt(stage.eye.m);
    const verdict = verdictOf(part);
    const metres = Math.max(0, Math.round(stage.eye.m));
    const tail = { weak: 'came out soft', poor: 'did not turn out' }[verdict];
    const text = tail ? `At ${metres} m: ${tail}` : `At ${metres} m of your walk`;
    if (where.dataset.text !== text) {
      where.dataset.text = text;
      where.dataset.verdict = verdict;
      where.replaceChildren(document.createElement('i'), text);
    }
  }
  let hint = '';
  if (app.loading) hint = app.loading;
  else if (here && app.open === null && !card) {
    if (!inside && !app.seen.has('table') && stage.isWhole) hint = HINTS.table;
    if (inside && !app.seen.has('inside')) hint = HINTS.inside;
    else if (inside && !app.seen.has('normal')) hint = HINTS.normal;
  }
  if ($('hint').textContent !== hint) $('hint').textContent = hint;
}

function placeTags(stage) {
  if (app.mode !== 'walk' || stage.line === null || $('tags').hidden) return;
  const width = stage.canvas.clientWidth;
  const height = stage.canvas.clientHeight;
  const order = { poor: 0, missing: 1, weak: 2, unknown: 3, good: 4 };
  const taken = [];
  const border = stage.cut.border + 2.2;
  // All labels stand on the side of the walk that is nearer to the window's front.
  const [a, b] = [-border, border].map((side) => stage.project((stage.line.from + stage.line.to) / 2, side));
  const front = Math.abs(a.y - b.y) > 40 ? (a.y > b.y ? -border : border) : a.x > b.x ? -border : border;
  const tags = stage.parts.map((part) => ({ part, el: part.tag, ...stage.project(part.info.fromM + 1.5, front) }));
  tags.sort((p, q) => order[verdictOf(p.part)] - order[verdictOf(q.part)]);
  for (const t of tags) {
    const off = t.behind || t.x < -30 || t.x > width + 30 || t.y < -30 || t.y > height + 30;
    t.el.hidden = off || t.part.status === 'waiting' || t.part.status === 'loading';
    if (t.el.hidden) continue;
    t.el.dataset.small = 'false';
    let w = t.el.offsetWidth;
    const blocked = () => taken.some((k) => Math.abs(k.x - t.x) < (k.w + w) / 2 + 4 && Math.abs(k.y - t.y) < 34);
    if (blocked()) {
      t.el.dataset.small = 'true';
      w = t.el.offsetWidth;
    }
    t.x = Math.min(width - w / 2 - 6, Math.max(w / 2 + 6, t.x));
    t.y = Math.min(t.y, height - $('foot').offsetHeight - 40);
    taken.push({ x: t.x, y: t.y, w });
    t.el.style.transform = `translate(${(t.x - w / 2).toFixed(1)}px, ${(t.y - 22).toFixed(1)}px)`;
  }
}

function makeTags(stage) {
  $('tags').replaceChildren();
  for (const part of stage.parts) {
    const el = document.createElement('button');
    const verdict = verdictOf(part);
    el.type = 'button';
    el.className = 'tag';
    el.dataset.verdict = verdict;
    el.hidden = true;
    el.setAttribute('aria-expanded', 'false');
    const inner = document.createElement('span');
    const word = document.createElement('b');
    word.textContent = VERDICTS[verdict].word;
    inner.append(document.createElement('i'), word);
    el.append(inner);
    el.setAttribute('aria-label', `${VERDICTS[verdict].word}: metre ${Math.round(part.info.fromM)} to ${Math.round(part.info.toM)}`);
    el.addEventListener('click', () => openSheet(part));
    part.tag = el;
    $('tags').append(el);
  }
}

function openSheet(part) {
  closeSheet(false);
  const verdict = verdictOf(part);
  const { info } = part;
  const words = VERDICTS[verdict];
  const reasons = (info.reasons ?? []).filter((r) => typeof r === 'string');
  $('sheet-where').textContent = `Stretch ${info.number}, metre ${Math.round(info.fromM)} to ${Math.round(info.toM)}`;
  $('sheet-head').textContent = words.head;
  $('sheet-say').textContent = verdict !== 'missing' && reasons.length > 0 ? `${words.say} The reason: ${reasons.join(', ')}.` : words.say;
  const numbers = [['Photos', info.photos], ['Times trained', info.attempts], ['Match with your photos', info.atCameraDb && `${info.atCameraDb} dB`], ['Match with unused photos', info.heldOutDb && `${info.heldOutDb} dB`]];
  $('sheet-numbers').replaceChildren(
    ...numbers.filter(([, v]) => v !== null && v !== undefined).flatMap(([k, v]) => {
      const [dt, dd] = [document.createElement('dt'), document.createElement('dd')];
      dt.textContent = k;
      dd.textContent = String(v);
      return [dt, dd];
    }),
  );
  $('sheet-more').open = false;
  $('sheet-more').hidden = verdict === 'missing';
  $('sheet-go').hidden = part.status !== 'ready';
  app.open = part;
  part.tag.setAttribute('aria-expanded', 'true');
  $('sheet').hidden = false;
  $('walk-about').hidden = true;
  $('walk-name').setAttribute('aria-expanded', 'false');
  const upright = innerWidth <= 640;
  const { offsetWidth, offsetHeight } = $('sheet');
  app.stage.asideGoal = upright ? { x: 0, y: offsetHeight / 2 - 20 } : { x: offsetWidth / 2, y: 0 };
  app.stage.focus(part);
  refresh();
  $('sheet').focus({ preventScroll: true });
}

function closeSheet(back = true) {
  if (app.open === null) return;
  const { tag } = app.open;
  tag.setAttribute('aria-expanded', 'false');
  app.open = null;
  app.stage.asideGoal = { x: 0, y: 0 };
  app.stage.invalidate();
  $('sheet').hidden = true;
  refresh();
  if (back && !tag.hidden) tag.focus({ preventScroll: true });
}

// --- opening ------------------------------------------------------------------

/** The file as readPackage wants it, telling how much of it was read. */
function counted(file, onRead) {
  let read = 0;
  const tell = (n) => onRead(Math.min(1, (read += n) / file.size));
  return {
    size: file.size,
    slice(from, to) {
      const piece = file.slice(from, to);
      const stream = () => piece.stream().pipeThrough(new TransformStream({ transform(chunk, out) { tell(chunk.byteLength); out.enqueue(chunk); } }));
      return {
        stream,
        async arrayBuffer() {
          const whole = new Uint8Array(piece.size);
          let at = 0;
          const reader = stream().getReader();
          for (let next = await reader.read(); !next.done; next = await reader.read()) {
            whole.set(next.value, at);
            at += next.value.length;
          }
          return whole.buffer;
        },
      };
    },
  };
}

function setLoading(text, share = null) {
  app.loading = text;
  $('bar').hidden = share === null;
  if (share !== null) {
    $('bar').firstElementChild.style.width = `${Math.round(share * 100)}%`;
    $('bar').setAttribute('aria-valuenow', String(Math.round(share * 100)));
  }
  refresh();
}

function hasWebGL2() {
  try {
    return query.get('state') !== 'no-webgl' && document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

/** One table for the page, however many callers ask for it at once. */
function makeStage() {
  app.making ??= buildStage();
  return app.making;
}

async function buildStage() {
  const { Stage } = await import('./stage.js');
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Your walk as a model. Arrow keys turn it, plus and minus zoom, Enter goes down to the figure, Escape comes back up.');
  $('stage').replaceChildren(canvas);
  const pixels = numberOf('pixels', Math.min(devicePixelRatio, phone ? 1.5 : 2));
  const stage = new Stage(canvas, { theme: themeOf(), reduced, pixels, onFrame });
  stage.still = still;
  Object.assign(stage.cut, { height: Number($('height').value), border: Number($('border').value), honest: $('honest').checked });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    stage.stopped = true;
    app.loading = null;
    $('bar').hidden = true;
    closeSheet(false);
    showCard('The picture stopped', 'The graphics card had to let go of it. Your walk is still here, nothing is lost.', 'Show it again', () => {
      const { pkg } = app;
      dropStage();
      if (pkg === null) start();
      else show(pkg);
    });
    refresh();
  });
  hands(canvas, stage);
  app.stage = stage;
  resize();
  return stage;
}

function dropStage() {
  app.stage?.dispose();
  app.stage = null;
  app.making = null;
  app.mode = 'start';
  $('tags').replaceChildren();
  $('stage').replaceChildren();
}

function onFrame(stage) {
  placeTags(stage);
  refresh();
  const total = stage.parts.reduce((n, p) => n + (p.count ?? 0), 0);
  $('proto-count').textContent = `Drawn now: ${stage.spark.activeSplats.toLocaleString('en')} of ${total.toLocaleString('en')} splats.`;
}

function reset() {
  app.run++;
  app.loading = null;
  $('bar').hidden = true;
  $('card').hidden = true;
  $('drop').hidden = true;
  closeSheet(false);
  $('walk-about').hidden = true;
  $('walk-name').setAttribute('aria-expanded', 'false');
}

function start() {
  reset();
  app.mode = 'start';
  app.pkg = null;
  app.stage?.clear();
  showCard('Put your walk on the table', 'Drop the zip you saved after training here, or choose it.', 'Choose the file', () => $('file').click(), true);
  refresh();
}

function refuse(kind) {
  reset();
  app.mode = 'start';
  app.pkg = null;
  app.stage?.clear();
  const [head, say] = REFUSALS[kind] ?? REFUSALS.damaged;
  showCard(head, say, 'Choose another file', () => $('file').click());
  refresh();
}

function noWebGL() {
  reset();
  app.mode = 'start';
  showCard('This browser cannot show the model', 'It needs 3D graphics (WebGL 2), and they are missing or switched off here. Open this page in a current Chrome, Edge, Firefox or Safari.', 'Try again', () => location.reload());
  refresh();
}

async function openFile(file) {
  if (!hasWebGL2()) return noWebGL();
  reset();
  const run = app.run;
  app.mode = 'reading';
  app.stage?.clear();
  setLoading('Opening your walk', 0);
  try {
    await makeStage();
    const pkg = await readPackage(counted(file, (share) => run === app.run && setLoading('Opening your walk', share)));
    if (run === app.run) await show(pkg);
  } catch (error) {
    if (run !== app.run) return;
    if (!(error instanceof PackageError)) console.warn('The file could not be shown:', error);
    refuse(error instanceof PackageError ? error.kind : 'damaged');
  }
}

/** Puts a read package on the table, one stretch after the other. */
async function show(pkg, { until = Infinity, pace = 0 } = {}) {
  reset();
  const run = app.run;
  app.mode = 'reading';
  setLoading('Laying out your walk');
  await pause(30);
  const stage = await makeStage();
  if (run !== app.run) return;
  const splats = pkg.stretches.map((s) => (s.ply === null ? null : readSplats(s.ply)));
  app.pkg = pkg;
  stage.layOut(walkLine(pkg, splats), pkg.stretches.map((s) => s.info));
  const total = splats.reduce((n, s) => n + (s?.count ?? 0), 0);
  const keep = Math.min(1, BUDGET / total);
  // A guessed line lies a step or two beside the real one: leave more room.
  if (!query.has('border')) $('border').value = stage.line.known ? '8' : '10';
  stage.setCut({ keep: numberOf('keep', keep), border: Number($('border').value) });
  stage.home();
  stage.view = { ...stage.goal };
  syncPanel();
  makeTags(stage);
  const length = Math.round(stage.line.to - stage.line.from);
  const photos = pkg.manifest.walk?.photos;
  $('walk-name').textContent = pkg.stretches.length === 1 ? `Stretch ${pkg.stretches[0].info.number}, ${length} m` : `Your walk, ${length} m`;
  $('walk-facts').textContent = `${photos ? `${photos} photos, ` : ''}${pkg.stretches.length === 1 ? 'one stretch' : `${pkg.stretches.length} stretches`} of about 30 m. ${stage.line.known ? '' : 'The file does not say exactly where you walked, so the path here is a guess.'}`;
  app.mode = 'walk';
  stage.spinning = true;
  for (const [i, s] of pkg.stretches.entries()) if (s.ply === null) stage.setStatus(stage.parts[i], 'missing');
  const there = pkg.stretches.filter((s) => s.ply !== null).length;
  let done = 0;
  for (const [i, s] of pkg.stretches.entries()) {
    if (s.ply === null) continue;
    const part = stage.parts[i];
    setLoading(there === 1 ? 'Building your stretch' : `Building stretch ${done + 1} of ${there}`);
    stage.setStatus(part, 'loading', 0.08);
    for (let k = 1; k <= 6 && pace > 0; k++) {
      await pause(pace / 6);
      if (run !== app.run) return;
      stage.setStatus(part, 'loading', (k / 6) * 0.6);
      if (done >= until && k === 5) return;
    }
    await pause(16);
    const measures = measureSplats(splats[i], stage.line, s.info);
    stage.setStatus(part, 'loading', 0.75);
    await pause(16);
    if (run !== app.run) return;
    await stage.addSplats(part, s.ply, measures, splats[i].position);
    if (run !== app.run) return;
    stage.setStatus(part, 'ready', 1);
    done++;
    await new Promise((shown) => {
      const wait = () => (run !== app.run || part.revealing !== 'asked' ? shown() : setTimeout(wait, 30));
      wait();
    });
  }
  app.loading = null;
  refresh();
  stage.invalidate();
}

// --- hands --------------------------------------------------------------------

function dive(spot) {
  if (spot === null) return;
  const { stage } = app;
  if (!stage.diveTo(spot)) {
    const part = stage.partAt(spot.m);
    if (part.status === 'missing') openSheet(part);
    return;
  }
  app.seen.add('table');
  closeSheet(false);
  refresh();
}

function rise() {
  const { stage } = app;
  if (stage.dive === 0 && !stage.diving) return;
  if (stage.diving?.to === 0) return;
  if (app.seen.has('inside')) app.seen.add('normal');
  stage.startDive(0);
  refresh();
}

function touched(stage) {
  stage.spinning = false;
}

function lookedAround() {
  if (!app.seen.has('inside')) {
    app.seen.add('inside');
    app.looks = 0;
  } else if (++app.looks > 3) app.seen.add('normal');
}

function hands(canvas, stage) {
  const fingers = new Map();
  let start = null;
  let two = null;
  const spread = () => {
    const [a, b] = [...fingers.values()];
    return { size: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const ready = () => stage.line !== null && !stage.diving;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    touched(stage);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    start = fingers.size === 1 ? { x: e.clientX, y: e.clientY, at: performance.now(), moved: false } : null;
    two = fingers.size === 2 ? { ...spread(), first: spread().size } : null;
    if (!$('walk-about').hidden) $('walk-name').click();
  });
  canvas.addEventListener('pointermove', (e) => {
    const finger = fingers.get(e.pointerId);
    if (finger === undefined) {
      if (e.pointerType === 'mouse' && ready() && stage.dive === 0) {
        const spot = stage.spotAt(e.clientX, e.clientY, false);
        const place = spot && stage.standing(spot.m, spot.side);
        if (place) stage.placeFigure(place.m, place.side);
        canvas.style.cursor = place ? 'pointer' : 'grab';
      }
      return;
    }
    const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!ready()) return;
    const inside = stage.dive > 0.5;
    if (fingers.size === 1 && start !== null) {
      if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return;
      if (!start.moved && inside) lookedAround();
      start.moved = true;
      stage.turn(dx, dy);
    } else if (fingers.size === 2 && two !== null) {
      const now = spread();
      if (inside) {
        // The same movement that goes away from the table lifts one up to it.
        stage.pull = Math.min(1, Math.max(0, (1 - now.size / two.first) / 0.35));
        stage.invalidate();
        if (stage.pull === 1) {
          two = null;
          rise();
        }
      } else {
        stage.zoomBy(two.size / Math.max(1, now.size), now.x, now.y);
        stage.slide(now.x - two.x, now.y - two.y);
        const twist = Math.atan2(Math.sin(now.angle - two.angle), Math.cos(now.angle - two.angle));
        stage.goal.azimuth += twist;
        two = { ...now, first: two.first };
      }
    }
  });
  const up = (e) => {
    if (!fingers.delete(e.pointerId)) return;
    if (two !== null && fingers.size < 2) {
      two = null;
      stage.pull = 0;
      stage.invalidate();
    }
    if (e.type === 'pointerup' && start !== null && !start.moved && performance.now() - start.at < 600 && ready() && e.button === 0) tap(e.clientX, e.clientY);
    start = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  function tap(x, y) {
    if (app.open !== null) return closeSheet(false);
    const spot = stage.spotAt(x, y);
    if (stage.dive === 0) return dive(spot);
    if (spot === null) return;
    const step = Math.max(-14, Math.min(14, spot.m - stage.eye.m));
    if (stage.standing(stage.eye.m + step, spot.side) !== null) {
      stage.eyeGoal.side = Math.max(-1.2, Math.min(1.2, spot.side));
      stage.walkBy(step);
      lookedAround();
    }
  }

  let push = 0;
  let calm = 0;
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      touched(stage);
      if (!ready()) return;
      const amount = e.deltaY * (e.deltaMode === 1 ? 30 : 1) * (e.ctrlKey ? 5 : 1);
      clearTimeout(calm);
      calm = setTimeout(() => {
        push = 0;
        stage.pull = 0;
        stage.invalidate();
      }, 350);
      if (stage.dive > 0.5) {
        if (amount < 0) {
          stage.walkBy((-amount / 100) * 1.5 * stage.facing());
          lookedAround();
          return;
        }
        push += amount;
        stage.pull = Math.min(1, push / 300);
        stage.invalidate();
        if (push >= 300) {
          push = 0;
          rise();
        }
      } else stage.zoomBy(Math.exp(amount * 0.0014), e.clientX, e.clientY);
    },
    { passive: false },
  );

  canvas.addEventListener('keydown', (e) => {
    if (!ready() || e.altKey || e.metaKey || e.ctrlKey) return;
    const inside = stage.dive > 0.5;
    const step = 40;
    const keys = {
      ArrowLeft: () => stage.turn(inside ? step * 2 : step, 0),
      ArrowRight: () => stage.turn(inside ? -step * 2 : -step, 0),
      ArrowUp: () => (inside ? stage.walkBy(2 * stage.facing()) : stage.turn(0, step / 2)),
      ArrowDown: () => (inside ? stage.walkBy(-2 * stage.facing()) : stage.turn(0, -step / 2)),
      '+': () => (inside ? stage.walkBy(2 * stage.facing()) : stage.zoomBy(0.8)),
      '-': () => (inside ? rise() : stage.zoomBy(1.25)),
      Enter: () => !inside && dive(stage.figure.userData),
    };
    const act = keys[e.key === '=' ? '+' : e.key];
    if (act === undefined) return;
    e.preventDefault();
    touched(stage);
    if (inside) lookedAround();
    act();
  });
}

addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || app.stage === null) return;
  if (app.open !== null) return closeSheet();
  if (!$('walk-about').hidden) return $('walk-name').click();
  if (app.stage.dive > 0) return rise();
  if (app.stage.line !== null && !app.stage.isWhole) app.stage.home(true);
});

$('main').addEventListener('click', () => {
  if (app.stage.dive > 0.5) rise();
  else app.stage.home(true);
  app.stage.canvas.focus({ preventScroll: true });
});
$('card-go').addEventListener('click', () => app.afterCard?.());
$('card-example').addEventListener('click', () => example());
$('sheet-close').addEventListener('click', () => closeSheet());
$('sheet-go').addEventListener('click', () => {
  const { info } = app.open;
  app.stage.canvas.focus({ preventScroll: true });
  dive({ m: info.fromM + Math.min(4, (info.toM - info.fromM) / 3), side: 0 });
});
$('walk-name').addEventListener('click', () => {
  const show_ = $('walk-about').hidden;
  closeSheet(false);
  $('walk-about').hidden = !show_;
  $('walk-name').setAttribute('aria-expanded', String(show_));
});
$('walk-other').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', () => {
  const [file] = $('file').files;
  $('file').value = '';
  if (file) openFile(file);
});

let dragged = 0;
const hasFile = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
addEventListener('dragenter', (e) => {
  if (!hasFile(e)) return;
  dragged++;
  $('drop').hidden = false;
});
addEventListener('dragleave', (e) => {
  if (hasFile(e) && --dragged <= 0) $('drop').hidden = true;
});
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  dragged = 0;
  $('drop').hidden = true;
  const file = e.dataTransfer?.files[0];
  if (file) openFile(file);
});

function resize() {
  if (app.stage === null) return;
  const low = innerHeight < 480;
  app.stage.insets = { top: low ? 58 : 70, bottom: low ? 58 : 84 };
  app.stage.resize();
}
addEventListener('resize', resize);
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  document.documentElement.dataset.theme = themeOf();
  app.stage?.setTheme(themeOf());
});

// --- the prototype's own panel --------------------------------------------------

const demo = () => {
  const pkg = buildDemoPackage({ density: numberOf('density', 1) });
  return $('nopath').checked ? { ...pkg, path: null } : pkg;
};

async function example(options = {}) {
  if (!hasWebGL2()) return noWebGL();
  reset();
  app.mode = 'reading';
  setLoading('Laying out your walk');
  await pause(30);
  await show(demo(), { pace: still ? 0 : 900, ...options });
}

function manifestFile(change) {
  const pkg = buildDemoPackage({ density: 0.02 });
  Object.assign(pkg.manifest, change);
  return packageFile(pkg);
}

const calmly = async () => {
  const { stage } = app;
  touched(stage); // the slow turn never rests by itself
  while (stage.moving || stage.parts.some((p) => p.status === 'ready' && p.revealing !== 'done')) await pause(30);
};

const STATES = {
  empty: ['Nothing opened', start],
  drag: ['File dragged over', () => {
    start();
    $('drop').hidden = false;
  }],
  reading: ['Reading a file', async () => {
    reset();
    app.mode = 'reading';
    await makeStage();
    setLoading('Opening your walk', 0.43);
  }],
  loading: ['Loading, first is shown', () => example({ until: 1, pace: still ? 120 : 1500 })],
  walk: ['The whole walk', () => example()],
  stretch: ['One stretch', () => {
    const pkg = demo();
    const only = Math.max(0, Math.min(2, numberOf('stretch', 1) - 1));
    pkg.stretches = [pkg.stretches[only]];
    return show(pkg);
  }],
  weak: ['A weak stretch', async () => {
    await example({ pace: 0 });
    openSheet(app.stage.parts[1]);
  }],
  poor: ['A poor stretch', async () => {
    await example({ pace: 0 });
    openSheet(app.stage.parts[2]);
  }],
  missing: ['A stretch is missing', async () => {
    const pkg = demo();
    pkg.stretches[1] = { info: { ...pkg.stretches[1].info, splat: null }, ply: null };
    await show(pkg);
  }],
  inside: ['Standing in it', async () => {
    await example({ pace: 0 });
    await calmly();
    dive({ m: numberOf('m', 5), side: 0 });
  }],
  'not-a-package': ['Refused: another file', () => openFile(new Blob(['just some text']))],
  practice: ['Refused: practice', () => openFile(manifestFile({ placeholder: true }))],
  newer: ['Refused: newer', () => openFile(manifestFile({ version: 2 }))],
  damaged: ['Refused: damaged', async () => {
    const bytes = new Uint8Array(await manifestFile({}).arrayBuffer());
    bytes.fill(0, 60, 90);
    return openFile(new Blob([bytes]));
  }],
  'empty-file': ['Refused: nothing finished', () => {
    const pkg = buildDemoPackage({ density: 0.02 });
    for (const s of pkg.stretches) s.ply = null;
    return openFile(packageFile(pkg));
  }],
  'no-webgl': ['No WebGL 2', noWebGL],
  lost: ['Graphics lost', async () => {
    await example({ pace: 0 });
    await calmly();
    app.stage.loseContext();
  }],
};

function syncPanel() {
  const cut = app.stage?.cut;
  if (cut) $('keep').value = String(cut.keep);
  $('height-out').textContent = `${Number($('height').value).toFixed(1)} m`;
  $('border-out').textContent = `${Number($('border').value).toFixed(1)} m`;
  $('keep-out').textContent = `${Math.round(Number($('keep').value) * 100)} %`;
}

function go(name, push = true) {
  const state = name in STATES ? name : 'empty';
  query.set('state', state);
  if (push) history.replaceState(null, '', `?${query}`);
  for (const a of $('proto-states').children) a.setAttribute('aria-current', String(a.dataset.state === state));
  if (state !== 'no-webgl' && hasWebGL2()) makeStage();
  document.documentElement.dataset.state = state;
  return STATES[state][1]();
}

for (const [name, [label]] of Object.entries(STATES)) {
  const a = document.createElement('a');
  a.href = `?state=${name}`;
  a.dataset.state = name;
  a.textContent = label;
  a.addEventListener('click', (e) => {
    e.preventDefault();
    if (prefers('(max-width: 640px)')) $('proto-open').click();
    go(name);
  });
  $('proto-states').append(a);
}
$('proto-open').addEventListener('click', () => {
  $('proto-body').hidden = !$('proto-body').hidden;
  $('proto-open').setAttribute('aria-expanded', String(!$('proto-body').hidden));
});
$('height').value = String(numberOf('height', 2.4));
$('border').value = String(numberOf('border', 8));
$('keep').value = '1';
$('honest').checked = query.get('honest') !== '0';
$('nopath').checked = query.get('nopath') === '1';
syncPanel();
for (const id of ['height', 'border', 'keep']) {
  $(id).addEventListener('input', () => {
    app.stage?.setCut({ [id]: Number($(id).value) });
    syncPanel();
  });
}
$('honest').addEventListener('change', () => app.stage?.setCut({ honest: $('honest').checked }));
$('nopath').addEventListener('change', () => go(query.get('state') ?? 'walk'));

window.__table = { app, go, calmly };
go(query.get('state') ?? 'empty', query.has('state'));
