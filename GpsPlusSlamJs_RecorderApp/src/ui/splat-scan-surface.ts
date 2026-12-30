/**
 * What the splat mode puts on the page: the mark by which `styles/app.css`
 * hides what is not for a scan, one line and the number of photos over the
 * camera picture, and on the end page the way on to the splat.
 *
 * It follows the store's recording, whichever way that starts or ends, and
 * changes nothing in it.
 *
 * @see splat-scan-surface.ts.md
 */
import { selectTrackingPhase } from 'gps-plus-slam-app-framework/state/tracking-slice';
import type { RecorderStore } from '../state/recorder-store';
import { scanLacks, selectScanHandover } from '../state/scan-handover-slice';
import { selectSessionExport } from '../state/session-export-slice';
import { scanAddress } from 'gps-plus-slam-app-framework/storage/scan-handover';
import { createSplatScanLines } from './splat-scan-lines';

/** A line may come a quarter of a second late, which nobody notices. */
const TICK_MS = 250;

export const NO_SPLAT_LINES = {
  photos: 'This scan has no photos, so no splat can be made of it.',
  depth: 'This scan has no 3D data, so no splat can be made of it.',
};
export const NOT_SAFE_LINE =
  'This scan is not safe in a file yet. Tap Share to save it, then choose that file on the splat page.';
/** Nothing is known of the file that arrived, so nothing is promised of it. */
export const SHARED_LINE =
  'To make the splat, open the splat page and choose the file you shared or downloaded.';

interface SplatScanSurfaceDeps {
  readonly store: RecorderStore;
  /** The page's root, which also is the AR overlay. */
  readonly app: HTMLElement;
  /** Depth samples of the running recording so far. */
  readonly depthSamples: () => number;
  /** End the scan like a tap on Done. */
  readonly endScan: () => void;
  /** Go to another page of the site in place of this one. */
  readonly leaveFor: (address: string) => void;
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

function continueLink(leaveFor: (address: string) => void) {
  const link = document.createElement('a');
  link.id = 'btn-continue-to-splat';
  link.className =
    'block w-full mb-2 px-4 py-3 bg-green-600 hover:bg-green-500 text-white text-center rounded-lg font-medium transition-all';
  link.addEventListener('click', (event) => {
    const address = link.getAttribute('href');
    // With a key held it opens a tab of its own, as every link does.
    const plain = !(event.ctrlKey || event.metaKey || event.shiftKey);
    if (address === null || !plain) return;
    event.preventDefault();
    leaveFor(address);
  });
  return link;
}

/** Where the way on is: an address, `saving`, or null for none. */
function wayOn(state: ReturnType<RecorderStore['getState']>): string | null {
  const scan = selectScanHandover(state);
  const { status, scanId } = scan;
  if (status === 'ready' && scanId !== null) return scanAddress(scanId);
  if (status === 'saving') return 'saving';
  if (scanLacks(scan) !== null) return null;
  const { packaging } = selectSessionExport(state);
  return packaging === 'ready' || packaging === 'failed' ? null : 'saving';
}

/** Why there is no way on, or null: there is one, it may still come, or the
 *  summary itself says that packing failed. */
function whyNoWay(state: ReturnType<RecorderStore['getState']>): string | null {
  const { packaging, shared } = selectSessionExport(state);
  if (packaging === 'idle') return null;
  const lacks = scanLacks(selectScanHandover(state));
  if (lacks !== null) return NO_SPLAT_LINES[lacks];
  if (packaging !== 'ready' || wayOn(state) !== null) return null;
  return shared ? SHARED_LINE : NOT_SAFE_LINE;
}

/** Without its address it cannot be followed: leaving while the files are
 *  written would leave a scan that no page can open. */
function showWayOn(link: HTMLAnchorElement, way: string | null): void {
  link.classList.toggle('hidden', way === null);
  const address = way === 'saving' ? null : way;
  if (link.getAttribute('href') === address && link.textContent !== '') return;
  link.textContent = address === null ? 'Saving your scan...' : 'Continue';
  link.classList.toggle('opacity-60', address === null);
  if (address === null) link.removeAttribute('href');
  else link.href = address;
}

export function mountSplatScanSurface(
  deps: SplatScanSurfaceDeps
): SplatScanSurface {
  const { store, app } = deps;
  const line = paragraph('splat-scan-line', '');
  line.element.setAttribute('role', 'status');
  const photos = paragraph('splat-scan-photos', '');
  const reason = paragraph(
    'splat-scan-reason',
    'mb-4 p-3 rounded-lg bg-amber-500/15 text-sm text-amber-100'
  );
  const onward = continueLink(deps.leaveFor);
  app.dataset.scanFor = 'splat';
  document.getElementById('hud')?.append(line.element, photos.element);
  document.querySelector('#session-summary-panel h1')?.after(reason.element);
  document.getElementById('btn-share-session')?.parentElement?.before(onward);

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
    showWayOn(onward, wayOn(state));
    reason.say(endReason ?? whyNoWay(state));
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
      for (const element of [
        line.element,
        photos.element,
        reason.element,
        onward,
      ]) {
        element.remove();
      }
    },
  };
}
