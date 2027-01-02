/**
 * Puts the advice, a message and the ring together into what the controls
 * show. No DOM, no store.
 *
 * @see hud-model.ts.md
 */
import type { MeasurementsView } from 'gps-plus-slam-app-framework/state/measurements-view';
import type { MeasuringNotice } from '../state/measuring-mode-slice';
import type { Advice } from './advise';
import type { Aim } from './aim';
import type { CardContent } from './describe';
import type { HudModel } from './measuring-hud';

export function hudModel({
  view,
  aim,
  advice,
  notice,
  card,
  isBusy,
}: {
  readonly view: MeasurementsView;
  readonly aim: Aim;
  readonly advice: Advice;
  /** Shown in place of the advice while it lasts. */
  readonly notice: MeasuringNotice | null;
  readonly card: CardContent | null;
  readonly isBusy: boolean;
}): HudModel {
  const { text, detail } = notice ?? advice;
  const { kind, label } = advice.shutter;
  const isReady = kind === 'ready';
  const isJustSet = isReady && notice?.isDone === true;
  return {
    text,
    detail,
    shutter: {
      kind: isJustSet ? 'done' : kind,
      label: isJustSet ? 'Next point' : label,
      isHot: isReady && Boolean(view.open?.rays.length),
      isBusy,
    },
    // The shutter does it already then.
    canUndo: view.canUndo && kind !== 'undo',
    extra: advice.extra,
    side: advice.side,
    ring: view.open && { live: aim.live, locked: aim.locked },
    card,
  };
}
