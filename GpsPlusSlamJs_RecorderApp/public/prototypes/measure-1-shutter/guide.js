// What the page says and what the shutter does, worked out from the view of
// the measuring and from where the camera is now. No DOM in here.
import { formatError } from '../measure-shared/shape.js';
import { solve } from '../measure-shared/solve.js';
import {
  angleDeg,
  cross,
  distance,
  dot,
  mean,
  sub,
  toDeg,
  toRad,
  unit,
} from '../measure-shared/vec.js';

/** About this angle makes a good point of three shots, near and far alike. */
const NEED_DEG = 45;
/** A shot from less far around than this adds little. */
const STEP_DEG = 18;
const OFF_SPOT_DEG = 4;
/** The ring closes only for a good point. */
const NEARLY = 0.94;

/**
 * How far around the spot the camera has come.
 *
 * Turning on the spot must not count, so the angle is taken at the spot, between
 * the places of the camera. After a single shot the spot is where the view now
 * meets that shot.
 *
 * @returns `{ locked, live, stepDeg, side, isOnSpot }`: the parts of the ring,
 *   0 to 1, from the shots alone and with a shot from here; the angle to the
 *   closest shot; where to walk: 'left', 'right' or 'both'
 */
export function readAim(open, ray, settings) {
  const quality = open?.quality;
  if (!open?.rays.length) {
    return { locked: 0, live: 0, stepDeg: 0, side: null, isOnSpot: true };
  }
  const need = neededAngle(quality, settings);
  const part = (deg) => Math.min(NEARLY, deg / need);
  const locked = quality.state === 'good' ? 1 : part(quality.angleDeg);
  const nowhere = { locked, live: locked, stepDeg: 0, side: 'both' };
  if (!ray) return { ...nowhere, isOnSpot: true };

  const seen = solve([...open.rays, ray], { ...settings, refuseAngleDeg: 1 });
  const spot = quality.point ?? seen.point;
  if (!spot) return { ...nowhere, isOnSpot: true };
  const from = (origin) => sub(origin, spot);
  const used = open.rays.filter((_, i) => i !== quality.badRay);
  const angles = used.map((r) => angleDeg(from(r.origin), from(ray.origin)));
  const missDeg = quality.point
    ? angleDeg(ray.direction, sub(spot, ray.origin))
    : seen.residualDeg;
  const right = unit(cross(ray.direction, [0, 1, 0]));
  const middle = mean(used.map((r) => r.origin));
  const aside =
    dot(sub(ray.origin, middle), right) / distance(spot, ray.origin);
  return {
    locked,
    live: Math.max(locked, part(Math.max(...angles))),
    stepDeg: Math.min(...angles),
    side: Math.abs(aside) < 0.04 ? 'both' : aside > 0 ? 'right' : 'left',
    isOnSpot: missDeg < OFF_SPOT_DEG,
  };
}

/** The error shrinks with the sine of half the angle: solved for the angle. */
function neededAngle({ point, used, angleDeg: angle, ...quality }, settings) {
  if (!point || used < 3) return NEED_DEG;
  const limit = Math.max(
    settings.goodErrorM,
    settings.goodErrorPart * quality.distanceM
  );
  const half = Math.sin(toRad(angle / 2)) * (quality.errorM / limit);
  return Math.max(NEED_DEG / 2, 2 * toDeg(Math.asin(Math.min(1, half))));
}

export const aboutError = (metres) =>
  metres < 1
    ? `about ${formatError(metres).replace('±', '± ')}`
    : 'more than 1 m off';
const capital = (text) => text[0].toUpperCase() + text.slice(1);

const shoot = (label = 'Shoot') => ({ kind: 'ready', label });
const wait = { kind: 'wait', label: 'Move first' };
const takeBack = { kind: 'undo', label: 'Undo shot' };

/**
 * One instruction at a time.
 *
 * @param focus what the crosshair is on: `{ kind: 'point' | 'segment' |
 *   'shape', isFirst, isLast }` or null; first and last of the active line
 * @returns `{ text, detail, shutter: { kind, label }, extra, side }`; `extra`
 *   is the one quiet action beside the undo, `{ action, label }` or null
 */
export function advise({ view, aim, focus = null, isLost = false }) {
  const advice = isLost
    ? {
        text: 'View lost',
        detail: 'Point at something with detail and hold still.',
        shutter: { kind: 'off', label: 'Wait' },
      }
    : view.open
      ? adviseOpen(view, aim)
      : adviseIdle(view, focus);
  return { detail: '', extra: null, side: null, ...advice };
}

function adviseIdle({ active, measurements, whyNotClose }, focus) {
  const count = active?.points.length ?? 0;
  if (focus?.isFirst && count > 2) {
    const extra = { action: 'choose', label: 'Edit point' };
    return whyNotClose === 'crosses'
      ? {
          text: 'This outline crosses itself',
          detail: 'Move or delete a point to make an area.',
          shutter: shoot(),
          extra,
        }
      : {
          text: 'Back at the first point',
          shutter: { kind: 'close', label: 'Close area' },
          extra,
        };
  }
  // Right after its last point is when a line is finished, and the crosshair is
  // still on it then.
  const isOther = focus?.kind === 'point' && !focus.isLast;
  let extra = null;
  if (count > 1 && !isOther) {
    extra = { action: 'finish-line', label: 'Finish line' };
  } else if (focus?.kind === 'point') {
    extra = { action: 'choose', label: 'Edit point' };
  } else if (focus) {
    extra = { action: 'details', label: 'Details' };
  }
  const shutter = shoot('First shot');
  if (count) {
    return {
      text: 'Aim at the next point',
      detail: count > 2 ? 'Or aim at the first one to close an area.' : '',
      shutter,
      extra,
    };
  }
  return {
    text: measurements.length
      ? 'Aim at the start of a new line'
      : 'Aim at a corner or an edge',
    detail: measurements.length ? '' : 'Then take the first shot.',
    shutter,
    extra,
  };
}

function adviseOpen({ open, canAddRay, canAccept }, aim) {
  const { quality, rays } = open;
  const { state, reason } = quality;
  const now = quality.point ? `${capital(aboutError(quality.errorM))}.` : '';
  if (!rays.length) {
    return {
      text: 'Aim at this point again',
      detail: 'Until it is set, the old position stays.',
      shutter: shoot('First shot'),
    };
  }
  if (quality.isComplete) {
    return {
      text: 'This point is good',
      detail: now,
      shutter: { kind: 'accept', label: 'Keep point' },
    };
  }
  if (!canAddRay) {
    return canAccept
      ? {
          text: 'No more shots for this point',
          detail: `${now} Accept it, or undo and go closer.`,
          shutter: { kind: 'accept', label: 'Accept anyway' },
        }
      : {
          text: 'These shots do not meet',
          detail: 'Take the last ones back and aim again.',
          shutter: takeBack,
        };
  }
  if (state === 'conflict') {
    return {
      text: 'The shots do not match',
      detail: 'Shoot exactly the same spot again, or undo.',
      shutter: shoot(),
    };
  }
  if (['behind-camera', 'too-far', 'degenerate'].includes(reason)) {
    return {
      text: 'These shots do not meet',
      detail: 'Undo the last one, then aim at the same spot.',
      shutter: takeBack,
    };
  }
  if (state === 'good') {
    return {
      text: 'Good. One more shot',
      detail: `${now} The last shot confirms it.`,
      shutter: shoot('Last shot'),
      extra: { action: 'accept', label: 'Keep it now' },
    };
  }
  const extra = canAccept ? { action: 'accept', label: 'Accept anyway' } : null;
  if (reason === 'large-error') {
    return {
      text: 'Go closer, then shoot',
      detail: now,
      shutter: shoot(),
      extra,
    };
  }
  const isWide = aim.locked >= NEARLY;
  if (!isWide && aim.stepDeg < STEP_DEG) {
    const isFirstStep = rays.length === 1;
    return {
      text:
        reason === 'same-view'
          ? 'Take a bigger step'
          : isFirstStep
            ? 'Now step to the side'
            : 'Further to the side',
      detail: now || 'Keep aiming at the same spot.',
      shutter: wait,
      extra,
      side: aim.side,
    };
  }
  if (!aim.isOnSpot) {
    return {
      text: 'Aim at the same spot',
      detail: now,
      shutter: { kind: 'plain', label: 'Shoot' },
      extra,
    };
  }
  return { text: 'Shoot the same spot', detail: now, shutter: shoot(), extra };
}
