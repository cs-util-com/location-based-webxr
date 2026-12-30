/**
 * The measuring mode of a running recording: ties the button, the controls,
 * the store and the XR frames together.
 *
 * Nothing in here may reach the recording: every entry point (a press, a
 * frame, a store change) is guarded, and a failure closes the mode, which
 * brings the recording controls back.
 *
 * @see wire-measuring.ts.md
 */
import type { XrFrameContext } from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  measurePoint,
  type PointQuality,
} from 'gps-plus-slam-app-framework/utils/measured-point';
import {
  areaClosed,
  lineFinished,
  lineReopened,
  measuringLeft,
  openRaysDropped,
  pointDeleted,
  rayFired,
  retakeStarted,
  stepUndone,
} from '../state/measurements-slice';
import {
  selectMeasurementsView,
  type MeasurementsView,
} from '../state/measurements-view';
import {
  cardClosed,
  cardOpened,
  modeClosed,
  modeOpened,
  noticeCleared,
  noticeShown,
  selectMeasuringMode,
  type MeasuringModeState,
} from '../state/measuring-mode-slice';
import type { CombinedRootState, RecorderStore } from '../state/recorder-store';
import { isRecordingActive } from '../state/recording-active';
import { advise, type Advice, type Target } from './advise';
import { readAim, type Aim } from './aim';
import { cardContent, type CardAction } from './describe';
import { hudModel } from './hud-model';
import { aboutError, capital } from './measure-format';
import { createMeasuringHud } from './measuring-hud';
import { doesPointEnd } from './point-end';
import { centreRay, screenPlacer, sightOf, type Sight } from './sight';
import { createSteadyAim } from './steady-aim';
import { targetAt } from './target';

const log = createLogger('Measuring');

/** Twelve times a second is as fast as anyone reads. */
const TICK_MS = 80;
/** A shot waits this long for a hand that still moves. */
const STEADY_WAIT_MS = 600;
/** A second press within this time shoots although the phone did not move. */
const INSIST_MS = 4000;
/** A second tap this soon after the shutter did something belongs to the first. */
const DOUBLE_TAP_MS = 400;
/** A finger is less exact than the crosshair. */
const CROSSHAIR_REACH_PX = 24;
const FINGER_REACH_PX = 34;

export interface MeasuringDeps {
  readonly store: Pick<RecorderStore, 'getState' | 'dispatch' | 'subscribe'>;
  /** The element that an AR session shows over the camera. */
  readonly app: HTMLElement;
  /** Opens the mode; shown only while a recording runs. */
  readonly button: HTMLElement | null;
  /** Epoch ms. */
  readonly now?: () => number;
  /** `performance.timeOrigin`: XR times are counted from it. */
  readonly timeOriginMs?: number;
  readonly vibrate?: (pattern: number[]) => void;
}

export interface Measuring {
  /** For `registerXrFrameUpdate`, in every AR session. */
  readonly onXrFrame: (
    context: Pick<XrFrameContext, 'pose' | 'elapsed'>
  ) => void;
  dispose(): void;
}

const buzz = (pattern: number[]): void => {
  globalThis.navigator?.vibrate?.(pattern);
};

export function wireMeasuring({
  store,
  app,
  button,
  now = () => Date.now(),
  timeOriginMs = performance.timeOrigin,
  vibrate = buzz,
}: MeasuringDeps): Measuring {
  const steady = createSteadyAim();
  let sight: Sight | null = null;
  let steadyFrame: number | null = null;
  /** The phone only guesses where it is, which the store does not know. */
  let isGuessed = false;
  /** When the shutter was pressed; null once the shot is taken. */
  let askedAt: number | null = null;
  let warnedAt = -Infinity;
  /** When the shutter last shot or took a shot back. */
  let shutterAt = -Infinity;
  let lastTickAt = -Infinity;
  /** What the person sees, so that a press does what its button says. */
  let shown: { advice: Advice; aim: Aim; target: Target | null } | null = null;

  const mode = (): MeasuringModeState => selectMeasuringMode(store.getState());
  const view = (): MeasurementsView => selectMeasurementsView(store.getState());

  const isBlind = (): boolean => mode().isLost || isGuessed;

  // ------------------------------------------------------------ the guard

  function guarded<A extends unknown[]>(
    run: (...args: A) => void
  ): (...args: A) => void {
    return (...args) => {
      try {
        run(...args);
      } catch (error) {
        log.warn('Measuring failed; the mode is closed:', error);
        closeAfterFailure();
      }
    };
  }

  function closeAfterFailure(): void {
    forgetAim();
    try {
      hud.render(null);
      if (mode().isOpen) store.dispatch(modeClosed());
    } catch (error) {
      log.warn('Closing the measuring mode failed:', error);
    }
  }

  function forgetAim(): void {
    steady.clear();
    sight = null;
    isGuessed = false;
    askedAt = null;
    warnedAt = -Infinity;
    shown = null;
  }

  // ----------------------------------------------------------- the shutter

  function say(text: string, detail: string, forMs: number, isDone = false) {
    const untilMs = now() + forMs;
    store.dispatch(noticeShown({ text, detail, isDone, untilMs }));
  }

  function pressShutter(): void {
    if (!shown || isDoubleTap()) return;
    const { advice, target } = shown;
    switch (advice.shutter.kind) {
      case 'wait':
        return warnOrShoot(advice);
      case 'undo':
        shutterAt = now();
        return undo();
      case 'close':
        return openCard(target);
      case 'off':
        return;
      default:
        askShot();
    }
  }

  /** Never for a clock that was set back, or the shutter would be dead. */
  function isDoubleTap(): boolean {
    return [shutterAt, warnedAt].some((at) => {
      const sinceMs = now() - at;
      return sinceMs >= 0 && sinceMs < DOUBLE_TAP_MS;
    });
  }

  function askShot(): void {
    if (mode().notice) store.dispatch(noticeCleared());
    askedAt ??= now();
    render();
  }

  /** From here a shot adds nothing. Who insists knows better. */
  function warnOrShoot({ side }: Advice): void {
    if (now() - warnedAt < INSIST_MS) return askShot();
    warnedAt = now();
    vibrate([15, 60, 15]);
    hud.play('not-yet');
    say(
      side ? 'Step to the side first' : 'Go closer first',
      'Or press again to shoot from here.',
      2500
    );
  }

  function shootWhenSteady(): void {
    if (askedAt === null) return;
    if (!steady.isStill() && now() - askedAt <= STEADY_WAIT_MS) return;
    askedAt = null;
    warnedAt = -Infinity;
    shoot();
  }

  function shoot(): void {
    const shot = steady.shot();
    if (!shot) return;
    shutterAt = now();
    const { open } = view();
    const { origin, direction, capturedAt } = shot;
    const ray = { origin, direction, capturedAt, frame: mode().frame };
    const rays = [...(open?.rays ?? []), ray];
    const quality = measurePoint(rays);
    const { isGoodPlace } = readAim(open, shot, shown?.aim.isGoodPlace);
    const completesPoint = doesPointEnd(quality, rays.length, isGoodPlace);
    store.dispatch(rayFired({ ray, completesPoint }));
    if (completesPoint) return sayPointSet(quality, open?.isRetake === true);
    vibrate([14]);
    hud.play('shot');
    if (quality.badRay !== null) {
      say(
        'One shot missed the spot',
        'It does not count. Aim once more.',
        2500
      );
    }
  }

  function sayPointSet(quality: PointQuality, isRetake: boolean): void {
    vibrate([18, 50, 34]);
    hud.play('point-set');
    say(
      isRetake ? 'New position set' : 'Point set',
      pointSetDetail(quality),
      quality.state === 'good' && quality.badRay === null ? 2000 : 3000,
      true
    );
  }

  // --------------------------------------------------------- other presses

  function undo(): void {
    askedAt = null;
    if (mode().notice) store.dispatch(noticeCleared());
    store.dispatch(stepUndone());
  }

  function pressExtra(): void {
    if (!shown?.advice.extra) return;
    askedAt = null;
    if (shown.advice.extra.action !== 'finish-line') {
      return openCard(shown.target);
    }
    const id = view().active?.id;
    store.dispatch(lineFinished());
    if (id) store.dispatch(cardOpened({ kind: 'shape', id }));
  }

  function openCard(target: Target | null): void {
    if (!target) return;
    askedAt = null;
    store.dispatch(
      cardOpened(
        target.kind === 'point' ? { kind: 'point', id: target.id } : target
      )
    );
  }

  function pressCard(action: CardAction): void {
    const { card } = mode();
    askedAt = null;
    store.dispatch(cardClosed());
    if (!card || card.kind === 'segment') return;
    const { id } = card;
    switch (action) {
      case 'close-area': {
        const area = view().active?.id;
        store.dispatch(areaClosed());
        if (area) store.dispatch(cardOpened({ kind: 'shape', id: area }));
        return;
      }
      case 'retake-point':
        store.dispatch(retakeStarted({ pointId: id }));
        return;
      case 'delete-point':
        store.dispatch(pointDeleted({ pointId: id }));
        return say('Point deleted', 'Undo brings it back.', 1800);
      case 'add-points':
        store.dispatch(lineReopened({ measurementId: id }));
        return;
      case 'dismiss':
        return;
    }
  }

  function tapPicture(x: number, y: number): void {
    if (mode().card) {
      store.dispatch(cardClosed());
      return;
    }
    const target = sight && findTarget(sight, { x, y }, FINGER_REACH_PX);
    if (!target) return;
    if (view().open?.rays.length) {
      return say('Finish this point first', 'Or undo its shots.', 1800);
    }
    openCard(target);
  }

  function leave(): void {
    store.dispatch(measuringLeft());
    store.dispatch(modeClosed());
  }

  function openMode(): void {
    if (!isRecording(store.getState())) return;
    forgetAim();
    store.dispatch(modeOpened());
  }

  // ------------------------------------------------------------- the frames

  function takeFrame({
    pose,
    elapsed,
  }: Pick<XrFrameContext, 'pose' | 'elapsed'>): void {
    const { isOpen, frame } = mode();
    if (!isOpen) return;
    if (frame !== steadyFrame) {
      steady.clear();
      steadyFrame = frame;
    }
    dropOldRays(frame);
    // With a guessed position the phone only turns, and a ray would start
    // from where it no longer is.
    isGuessed = pose?.emulatedPosition === true;
    const seen = isBlind() ? undefined : pose?.views[0];
    if (seen) {
      sight = sightOf(seen);
      const capturedAt = timeOriginMs + elapsed * 1000;
      steady.add({ ...centreRay(sight), capturedAt });
      shootWhenSteady();
    } else {
      steady.clear();
      sight = null;
      askedAt = null;
    }
    if (now() - lastTickAt >= TICK_MS) render();
  }

  /** Asked at every frame rather than at the move, because undo can bring a
   *  point from before the move back. */
  function dropOldRays(frame: number): void {
    const { open } = view();
    if (!open?.rays.some((ray) => ray.frame !== frame)) return;
    askedAt = null;
    store.dispatch(openRaysDropped());
    say('The view jumped', 'Start this point again. The others stay.', 3000);
  }

  // ------------------------------------------------------------ the picture

  function findTarget(
    from: Sight,
    at: { readonly x: number; readonly y: number },
    reachPx: number
  ): Target | null {
    const size = { width: window.innerWidth, height: window.innerHeight };
    return targetAt(view(), screenPlacer(from, size), at, reachPx);
  }

  const middle = () => ({
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
  });

  function render(): void {
    const { isOpen, notice, card } = mode();
    const isLost = isBlind();
    if (!isOpen) {
      if (shown) forgetAim();
      hud.render(null);
      return;
    }
    lastTickAt = now();
    const seen = view();
    const content = cardContent(card, seen);
    const aim = readAim(seen.open, steady.now(), shown?.aim.isGoodPlace);
    const isFree = !seen.open && !content;
    const target =
      sight && isFree ? findTarget(sight, middle(), CROSSHAIR_REACH_PX) : null;
    const advice = advise({ view: seen, aim, target, isLost });
    shown = { advice, aim, target };
    hud.render(
      hudModel({
        view: seen,
        aim,
        advice,
        // A lost view is more urgent than any message.
        notice: notice && !isLost && now() < notice.untilMs ? notice : null,
        card: content,
        isBusy: askedAt !== null,
      })
    );
  }

  // ------------------------------------------------------------- the wiring

  const hud = createMeasuringHud(app, {
    onShutter: guarded(pressShutter),
    onUndo: guarded(undo),
    onExtra: guarded(pressExtra),
    onDone: guarded(leave),
    onCard: guarded(pressCard),
    onPicture: guarded(tapPicture),
  });
  const onButton = guarded(openMode);
  button?.addEventListener('click', onButton);

  let drawn: readonly unknown[] = [];
  const onStoreChange = guarded(() => {
    const state = store.getState();
    const isShown = isRecording(state);
    const inputs = [state.measurements, state.measuringMode, isShown];
    // The store changes at every frame; this changes at a press.
    if (inputs.every((input, i) => input === drawn[i])) return;
    drawn = inputs;
    button?.classList.toggle('hidden', !isShown);
    render();
  });
  onStoreChange();
  const unsubscribe = store.subscribe(onStoreChange);

  return {
    onXrFrame: guarded(takeFrame),
    dispose() {
      unsubscribe();
      button?.removeEventListener('click', onButton);
      hud.dispose();
    },
  };
}

function pointSetDetail(quality: PointQuality): string {
  if (quality.state === 'none') return '';
  const weak = quality.state === 'weak' ? ', a weak point' : '';
  const missed =
    quality.badRay === null ? '' : ' One shot missed and does not count.';
  return `${capital(aboutError(quality.errorM))}${weak}.${missed}`;
}

/** From the first step of Stop on, nothing new may come into the recording. */
const isRecording = (state: CombinedRootState): boolean =>
  isRecordingActive(state, state.sessionExport.stopStep !== null);
