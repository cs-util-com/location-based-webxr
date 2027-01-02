/**
 * What the splat mode puts on the page: the mark by which `styles/app.css`
 * hides what is not for a scan, one line and the number of photos over the
 * camera picture, and on the end page why a scan ended by itself.
 *
 * It follows the store's recording, whichever way that starts or ends, and
 * changes nothing in it.
 *
 * @see splat-scan-surface.ts.md
 */
import { selectTrackingPhase } from 'gps-plus-slam-app-framework/state/tracking-slice';
import type { RecorderStore } from '../state/recorder-store';
import { selectSessionExport } from '../state/session-export-slice';
import { createSplatScanLines } from './splat-scan-lines';

/** A line may come a quarter of a second late, which nobody notices. */
const TICK_MS = 250;

interface SplatScanSurfaceDeps {
  readonly store: RecorderStore;
  /** The page's root, which also is the AR overlay. */
  readonly app: HTMLElement;
  /** Depth samples of the running recording so far. */
  readonly depthSamples: () => number;
  /** End the scan like a tap on Done. */
  readonly endScan: () => void;
}

export interface SplatScanSurface {
  /** A photo was kept; `count` is the number of photos so far. */
  photoSaved(count: number): void;
  /** A photo was lost for another reason than the speed. */
  photoLost(): void;
  /** The depth sampler gave up waiting for depth. */
  depthUnavailable(): void;
  /** Give the normal recorder back. */
  remove(): void;
}

/** A paragraph that is hidden while it has no text. */
function paragraph(id: string, className: string) {
  const element = document.createElement('p');
  element.id = id;
  element.className = className;
  element.hidden = true;
  return {
    element,
    say(text: string | null): void {
      if (element.textContent !== (text ?? '')) element.textContent = text;
      element.hidden = text === null;
    },
  };
}

export function mountSplatScanSurface(
  deps: SplatScanSurfaceDeps
): SplatScanSurface {
  const { store, app } = deps;
  const line = paragraph('splat-scan-line', '');
  line.element.setAttribute('role', 'status');
  const photos = paragraph('splat-scan-photos', '');
  const reason = paragraph('splat-scan-reason', 'end-reason');
  app.dataset.scanFor = 'splat';
  document.getElementById('hud')?.append(line.element, photos.element);
  document
    .querySelector('#session-summary-panel header')
    ?.append(reason.element);

  let timer: ReturnType<typeof setInterval> | null = null;
  let endReason: string | null = null;
  const lines = createSplatScanLines({
    phase: () => selectTrackingPhase(store.getState()),
    depthSamples: deps.depthSamples,
    endScan: (why) => {
      endReason = why;
      deps.endScan();
    },
  });

  const tick = (): void => line.say(lines.tick(performance.now()));
  const stopTimer = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };

  const follow = (): void => {
    const state = store.getState();
    const { isRecording } = state.recording;
    const { stopStep } = selectSessionExport(state);
    const scanning = isRecording && stopStep === null;
    if (scanning && timer === null) {
      endReason = null;
      photos.say(null);
      lines.start(performance.now());
      timer = setInterval(tick, TICK_MS);
      tick();
    } else if (!scanning && timer !== null) {
      stopTimer();
    }
    reason.say(scanning ? null : endReason);
    if (!scanning) {
      // While the files are saved, a scan ended without a tap says why.
      line.say(isRecording ? endReason : null);
      if (!isRecording) photos.say(null);
    }
  };
  follow();
  const unsubscribe = store.subscribe(follow);

  return {
    photoSaved(count) {
      if (timer === null) return;
      lines.photoDone(performance.now());
      photos.say(`${count} photo${count === 1 ? '' : 's'}`);
    },
    photoLost: () => lines.photoLost(performance.now()),
    depthUnavailable: () => lines.depthUnavailable(),
    remove() {
      unsubscribe();
      stopTimer();
      delete app.dataset.scanFor;
      for (const { element } of [line, photos, reason]) element.remove();
    },
  };
}
