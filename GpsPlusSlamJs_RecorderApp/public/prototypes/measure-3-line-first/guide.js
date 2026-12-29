// What to do next, in one sentence and one small picture from above. It looks
// at the person's place all the time, not only when they tap: that is how the
// page can say "good place" before the next look.
import {
  formatArea,
  formatError,
  formatLength,
} from '../measure-shared/shape.js';
import {
  angleDeg,
  distance,
  dot,
  mean,
  plus,
  sub,
  toDeg,
  toRad,
} from '../measure-shared/vec.js';

export const about = (errorM) =>
  `about ${formatError(errorM).replace('±', '± ')}`;

/** Where two looks pass each other, or null when they clearly do not meet. */
function meeting(a, b) {
  const [u, v, w] = [a.direction, b.direction, sub(a.origin, b.origin)];
  const [uv, uw, vw] = [dot(u, v), dot(u, w), dot(v, w)];
  const apart = 1 - uv * uv;
  if (apart < 0.01) return null;
  const alongA = (uv * vw - uw) / apart;
  const alongB = (vw - uv * uw) / apart;
  if (alongA < 0.2 || alongB < 0.2) return null;
  const ends = [plus(a.origin, u, alongA), plus(b.origin, v, alongB)];
  return distance(...ends) < 0.08 * alongA ? mean(ends) : null;
}

const onCircle = (far, turn) => [
  far * Math.sin(toRad(turn)),
  far * Math.cos(toRad(turn)),
];

/**
 * The places around the spot, seen from above: the spot at 0, the first look
 * straight below it. `turn` is the angle around the spot, right is positive.
 * @param here the current ray
 * @param usualM how far a spot may be while only one look is known
 * @param wasReady keeps "good place" from flickering
 */
export function planStep({ rays, quality }, here, usualM, wasReady) {
  if (!rays.length || !here) return null;
  const [first] = rays;
  const spot =
    quality.point ??
    meeting(first, here) ??
    plus(first.origin, first.direction, usualM);
  const way = sub(spot, first.origin);
  const level = Math.hypot(way[0], way[2]);
  // Straight down there is no direction on the floor; any one will do.
  const [x, z] = level > 0.05 ? [way[0] / level, way[2] / level] : [0, -1];
  const flat = (p) => {
    const [dx, , dz] = sub(p, spot);
    const right = dz * x - dx * z;
    const back = -(dx * x + dz * z);
    return {
      far: Math.hypot(right, back),
      turn: toDeg(Math.atan2(right, back)),
    };
  };

  const shots = rays.filter((_, i) => i !== quality.badRay);
  const looks = shots.map((ray) => flat(ray.origin));
  const you = flat(here.origin);
  const turns = looks.map((l) => l.turn);
  const [low, high] = [Math.min(...turns), Math.max(...turns)];
  const isAlone = shots.length === 1;
  const isTooFar = quality.reason === 'large-error';
  const step = isAlone ? 40 : Math.min(45, Math.max(25, 60 - (high - low)));
  const usual = looks.reduce((sum, l) => sum + l.far, 0) / looks.length;
  const far = usual * (isTooFar ? 0.6 : 1);
  const [near, other] = [high + step, low - step]
    .map((turn) => ({ far, turn }))
    .sort((a, b) => Math.abs(a.turn - you.turn) - Math.abs(b.turn - you.turn));
  // From the first place both sides are as good.
  const isOpenChoice = isAlone && Math.abs(you.turn - low) < 6;

  const lookFrom = (p) => sub(spot, p);
  const apartDeg = Math.min(
    ...shots.map((s) => angleDeg(lookFrom(s.origin), lookFrom(here.origin)))
  );
  const enoughDeg = (isAlone ? 20 : 14) * (wasReady ? 0.8 : 1);
  const nearest = Math.min(...shots.map((s) => distance(s.origin, spot)));
  const isCloser = distance(here.origin, spot) < 0.75 * nearest;

  const [a, b] = [onCircle(you.far, you.turn), onCircle(near.far, near.turn)];
  return {
    looks,
    you,
    next: isOpenChoice ? [near, other] : [near],
    isReady: apartDeg >= enoughDeg || (isTooFar && isCloser),
    /** Null while nobody knows how far away the spot is. */
    stepM: quality.point ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null,
    side: isOpenChoice ? 'side' : near.turn > you.turn ? 'right' : 'left',
  };
}

function stepText({ stepM, side }) {
  if (stepM === null) return `Take a big step to the ${side}.`;
  if (stepM < 0.5) return `Step a little further to the ${side}.`;
  if (stepM > 2) return `Take a few steps to the ${side}.`;
  return `Step about ${Math.round(stepM * 2) / 2} m to the ${side}.`;
}

const PROBLEMS = {
  'behind-camera': 'These looks do not meet.',
  degenerate: 'These looks do not meet.',
  'too-far': 'These looks meet too far away.',
  'views-disagree': 'The looks do not agree yet.',
};

/** Title, note and buttons while a point is being aimed at. */
export function guideOpenPoint({ open, number, plan, canAddRay, news }) {
  const { rays, quality, isRetake } = open;
  const { state, reason, canAccept } = quality;
  const buttons = [];
  if (state === 'good') buttons.push(['accept', 'Use this point', true]);
  if (state === 'weak' && canAccept) buttons.push(['accept', 'Use it anyway']);
  if (isRetake) buttons.push(['keep', 'Keep old point']);
  const say = (title, note = '') => ({ title, note: news || note, buttons });

  if (!rays.length) {
    return say(
      `Aim at point ${number} again and tap.`,
      'The old point stays until the new one is done.'
    );
  }
  if (!canAddRay && !canAccept) {
    buttons.unshift(['restart', 'Start it again', true]);
    return say(
      'This point does not come together.',
      'Pick a spot that is easy to see, like a corner.'
    );
  }
  const exact = about(quality.errorM);
  if (!canAddRay) {
    return say(`This point is ${exact}.`, 'Use it, or undo a look.');
  }
  if (PROBLEMS[reason]) {
    return say(
      'Aim at the very same spot and tap.',
      `${PROBLEMS[reason]} Or undo the last look.`
    );
  }
  if (state === 'good') {
    const missed = quality.badRay === null ? '' : ' One look was off.';
    return say(`Good, ${exact}.`, `One more look makes it sure.${missed}`);
  }
  const now = quality.point ? `Now ${exact}.` : '';
  if (plan?.isReady) return say('Good place. Same spot, tap.', now);
  if (reason === 'large-error') {
    return say('Go closer, then the same spot again.', now);
  }
  return say(
    plan ? stepText(plan) : 'Step to the side.',
    now || 'Then aim at the same spot.'
  );
}

/** What a finished line or area says about itself. */
export function describeResult({ points, area, totalM, isUncertain }) {
  const doubt = isUncertain
    ? 'The view jumped in between, so this may be off.'
    : '';
  const next = 'Tap the picture to start a new line.';
  const note = (...parts) => [doubt, ...parts, next].filter(Boolean).join(' ');
  if (area?.crosses) {
    return {
      title: 'The outline crosses itself.',
      note: 'So it has no size. Tap a bead to measure it again or delete it.',
    };
  }
  if (!area) {
    const count = points.length === 1 ? '1 point.' : `${points.length} points.`;
    return { title: `${formatLength(totalM)} in total`, note: note(count) };
  }
  const isLevel = area.headline === 'level';
  const [shown, other] = isLevel
    ? [area.levelM2, area.planeM2]
    : [area.planeM2, area.levelM2];
  const names = ['Seen from above', 'On the surface itself'];
  if (!isLevel) names.reverse();
  const isOtherWorthIt = Math.abs(shown - other) > 0.03 * shown;
  return {
    title: `Area ${formatArea(shown)}`,
    note: note(
      `${names[0]}.`,
      isOtherWorthIt ? `${names[1]}: ${formatArea(other)}.` : '',
      area.isBent ? 'A rough size, as the corners do not lie flat.' : ''
    ),
  };
}

const [MIDDLE, TOP, REACH] = [46, 15, 60];

/** Draws the places of `planStep` into the small picture. */
export function drawSketch(svg, plan) {
  const known = [...plan.looks, ...plan.next].map((p) => p.far);
  const scale = REACH / Math.max(...known, 0.3);
  const inside = (v) => Math.min(84, Math.max(8, v)).toFixed(1);
  const place = ({ far, turn }) => {
    const [right, back] = onCircle(far * scale, turn);
    return [inside(MIDDLE + right), inside(TOP + back)];
  };
  const you = place(plan.you);
  const looks = plan.looks.map(place);
  const next = plan.isReady ? [] : plan.next.map(place);
  const spot = `${MIDDLE} ${TOP}`;
  const line = (kind, [x, y], to) =>
    `<path class="${kind}" d="M${x} ${y}L${to}"/>`;
  const dot = (kind, [x, y], r) =>
    `<circle class="${kind}" cx="${x}" cy="${y}" r="${r}"/>`;
  svg.innerHTML = [
    ...looks.map((at) => line('look', at, spot)),
    line('now', you, spot),
    ...next.map((at) => line('walk', you, at.join(' '))),
    ...next.map((at) => dot('next', at, 7)),
    ...looks.map((at) => dot('shot', at, 4)),
    dot('spot', [MIDDLE, TOP], 6),
    dot(plan.isReady ? 'you ready' : 'you', you, 6),
  ].join('');
}
