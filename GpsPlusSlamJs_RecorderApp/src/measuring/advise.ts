/**
 * What the measuring mode says and what its shutter does: one instruction at
 * a time. No DOM, no store.
 *
 * @see advise.ts.md
 */
import type {
  MeasurementsView,
  OpenPointView,
} from '../state/measurements-view';
import { NEARLY_FULL, type Aim, type WalkSide } from './aim';
import { aboutError, capital } from './measure-format';

/** What the crosshair is on. First and last are those of the active line. */
export type Target =
  | {
      readonly kind: 'point';
      readonly id: string;
      readonly isFirst: boolean;
      readonly isLast: boolean;
    }
  | { readonly kind: 'segment'; readonly fromId: string; readonly toId: string }
  | { readonly kind: 'shape'; readonly id: string };

/**
 * - `ready` shoots; `aside` too, but the crosshair is not on the spot.
 * - `wait` warns first that a shot from here adds nothing.
 * - `close` asks about the area, `undo` takes the last shot back.
 * - `off` does nothing.
 */
export type ShutterKind = 'ready' | 'aside' | 'wait' | 'close' | 'undo' | 'off';

export interface Advice {
  readonly text: string;
  readonly detail: string;
  readonly shutter: { readonly kind: ShutterKind; readonly label: string };
  /** The one quiet action beside the shutter. */
  readonly extra: {
    readonly action: 'finish-line' | 'edit-point' | 'details';
    readonly label: string;
  } | null;
  /** Where the arrow points. */
  readonly side: WalkSide | null;
}

const EDIT = { action: 'edit-point', label: 'Edit point' } as const;
const FINISH = { action: 'finish-line', label: 'Finish line' } as const;
const DETAILS = { action: 'details', label: 'Details' } as const;

const shoot = (label = 'Shoot') => ({ kind: 'ready', label }) as const;
const TAKE_BACK = { kind: 'undo', label: 'Undo shot' } as const;
const MOVE_FIRST = { kind: 'wait', label: 'Move first' } as const;
const FIRST = shoot('First shot');

/** Fewer than two points have no length to finish. */
const ENOUGH_FOR_LINE = 2;
const ENOUGH_FOR_AREA = 3;

type Words = Pick<Advice, 'text' | 'shutter'> & Partial<Advice>;

export function advise({
  view,
  aim,
  target,
  isLost,
}: {
  readonly view: MeasurementsView;
  readonly aim: Aim;
  readonly target: Target | null;
  readonly isLost: boolean;
}): Advice {
  const words = isLost
    ? LOST
    : view.open
      ? aiming(view, aim)
      : idle(view, target);
  return { detail: '', extra: null, side: null, ...words };
}

const LOST: Words = {
  text: 'View lost',
  detail: 'Point at something with detail and hold still.',
  shutter: { kind: 'off', label: 'Wait' },
};

// ----------------------------------------------------------- between points

function idle(view: MeasurementsView, target: Target | null): Words {
  const count = view.active?.points.length ?? 0;
  const isBack = target?.kind === 'point' && target.isFirst;
  if (isBack && count >= ENOUGH_FOR_AREA) return backAtFirst(view);
  const extra = quietAction(count, target);
  if (count > 0) {
    const detail =
      count >= ENOUGH_FOR_AREA
        ? 'Or aim at the first one to close an area.'
        : '';
    return { text: 'Aim at the next point', detail, shutter: FIRST, extra };
  }
  return view.measurements.length > 0
    ? { text: 'Aim at the start of a new line', shutter: FIRST, extra }
    : {
        text: 'Aim at a corner or an edge',
        detail: 'Then take the first shot.',
        shutter: FIRST,
        extra,
      };
}

const backAtFirst = ({ closeProblem }: MeasurementsView): Words =>
  closeProblem === 'crosses'
    ? {
        text: 'This outline crosses itself',
        detail: 'Move or delete a point to make an area.',
        shutter: FIRST,
        extra: EDIT,
      }
    : {
        text: 'Back at the first point',
        shutter: { kind: 'close', label: 'Close area' },
        extra: EDIT,
      };

function quietAction(count: number, target: Target | null): Advice['extra'] {
  // Right after its last point is when a line is finished, and the crosshair
  // is still on that point then.
  const isOther = target?.kind === 'point' && !target.isLast;
  if (count >= ENOUGH_FOR_LINE && !isOther) return FINISH;
  if (target?.kind === 'point') return EDIT;
  return target && DETAILS;
}

// -------------------------------------------------------------- at one point

function aiming(view: MeasurementsView, aim: Aim): Words {
  const open = view.open!;
  if (open.rays.length === 0) {
    return {
      text: 'Aim at this point again',
      detail: 'Until it is set, the old position stays.',
      shutter: FIRST,
    };
  }
  return trouble(open, view.canAddRay, aim) ?? nextShot(open, aim);
}

/** What has to be said before any walking: shots that do not make a point. */
function trouble(
  { quality }: OpenPointView,
  canAddRay: boolean,
  aim: Aim
): Words | null {
  if (!canAddRay) {
    return {
      text: 'These shots do not meet',
      detail: 'Take the last ones back and aim again.',
      shutter: TAKE_BACK,
    };
  }
  switch (quality.reason) {
    case 'views-disagree':
      // More shots from one place cannot show which of the others missed.
      return aim.isGoodPlace
        ? {
            text: 'The shots do not match',
            detail: 'Shoot exactly the same spot again, or undo.',
            shutter: shoot(),
          }
        : {
            text: 'The shots do not match',
            detail: 'Shoot the spot from another place, or undo.',
            shutter: MOVE_FIRST,
            side: 'both',
          };
    case 'behind-camera':
    case 'too-far':
    case 'degenerate':
      return {
        text: 'These shots do not meet',
        detail: 'Undo the last one, then aim at the same spot.',
        shutter: TAKE_BACK,
      };
    default:
      return null;
  }
}

function nextShot({ quality, rays }: OpenPointView, aim: Aim): Words {
  const now = quality.point ? `${capital(aboutError(quality.errorM))}.` : '';
  if (quality.state === 'good') {
    // From the place of an earlier shot it would only repeat that one.
    return aim.isGoodPlace
      ? {
          text: 'Good. One more shot',
          detail: `${now} The last shot confirms it.`,
          shutter: shoot('Last shot'),
        }
      : {
          text: 'Good. One more shot',
          detail: `${now} Take it from another place.`,
          shutter: MOVE_FIRST,
          side: 'both',
        };
  }
  if (!aim.isOnSpot) {
    return {
      text: 'Aim at the same spot',
      detail: now,
      shutter: { kind: 'aside', label: 'Shoot' },
    };
  }
  if (aim.isGoodPlace) {
    return {
      text: 'Good place. Shoot the same spot',
      detail: now,
      shutter: shoot(),
    };
  }
  if (aim.locked >= NEARLY_FULL && quality.reason !== 'large-error') {
    return {
      text: 'Now from another place',
      detail: 'Between the shots or further on.',
      shutter: MOVE_FIRST,
      side: 'both',
    };
  }
  return {
    text: walkText(quality.reason, rays.length),
    detail: now || 'Keep aiming at the same spot.',
    shutter: MOVE_FIRST,
    side: quality.reason === 'large-error' ? null : aim.side,
  };
}

function walkText(
  reason: OpenPointView['quality']['reason'],
  rayCount: number
): string {
  if (reason === 'large-error') return 'Go closer, then shoot';
  if (reason === 'same-view') return 'Take a bigger step';
  return rayCount === 1 ? 'Now step to the side' : 'Further to the side';
}
