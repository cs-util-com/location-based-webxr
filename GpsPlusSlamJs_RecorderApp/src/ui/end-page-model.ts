/**
 * What the page after a recording offers: its four actions, which of them is
 * the main one, and the one line above that. Pure: store state in, words out.
 *
 * @see end-page-model.ts.md
 */
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import { formatFileSize } from 'gps-plus-slam-app-framework/utils/format-file-size';
import { selectEndPage, type EndPageState } from '../state/end-page-slice';
import {
  selectPhotoPositions,
  type WithPhotoPositions,
} from '../state/photo-positions-slice';
import {
  MIN_SPLAT_PHOTOS,
  scanLacks,
  selectScanHandover,
  type ScanHandoverState,
} from '../state/scan-handover-slice';
import {
  selectSessionExport,
  type SessionExportState,
} from '../state/session-export-slice';
import { SAVING_LABEL } from './session-export-view';

export type EndActionKey = 'share' | 'show3d' | 'splat' | 'again';

export interface EndAction {
  readonly label: string;
  /** One line: what it does, what it waits for, or why it cannot. */
  readonly text: string;
  readonly disabled: boolean;
  /** Its work runs right now. */
  readonly busy: boolean;
}

export interface EndPageView {
  readonly main: EndActionKey;
  /** The line above the main button. */
  readonly hint: string;
  readonly actions: Readonly<Record<EndActionKey, EndAction>>;
}

export type EndPageSource = WithPhotoPositions & {
  readonly sessionExport?: SessionExportState;
  readonly scanHandover?: ScanHandoverState;
  readonly endPage?: EndPageState;
};

const SHARE_LABEL = 'Share';
const RETRY_LABEL = 'Retry packaging';
const AGAIN_LABEL = 'New recording';
const SPLAT_LABEL = 'Create splat';
const SHOW_LABEL = 'Show recording in 3D';
const WAITS_FOR_ZIP = 'Ready once the zip is packed';
const NEEDS_ZIP = 'Needs the zip: retry the packaging first';

const offer = (label: string, text: string): EndAction => ({
  label,
  text,
  disabled: false,
  busy: false,
});
const notNow = (label: string, text: string, busy = false): EndAction => ({
  label,
  text,
  disabled: true,
  busy,
});

/** The busy label of a zip build: the file count while files are added, then
 *  "Finishing zip…"; plain "Packaging…" before the first report. */
function packagingLabel({ filesDone, filesTotal }: SessionExportState): string {
  if (filesTotal > 0 && filesDone < filesTotal) {
    return `Packaging ${filesDone} / ${filesTotal} files…`;
  }
  return filesTotal > 0 ? 'Finishing zip…' : 'Packaging…';
}

/** What all actions wait for, some seconds at most: `saving` while more is
 *  written into the ready zip, `leaving` once the person goes on. */
type Waiting = 'saving' | 'leaving' | null;

function waitingOf(state: EndPageSource): Waiting {
  const { phase, leaving } = selectPhotoPositions(state);
  if (phase === 'saving') return 'saving';
  return leaving ? 'leaving' : null;
}

function shareAction(s: SessionExportState, waiting: Waiting): EndAction {
  if (s.packaging === 'failed') {
    return offer(RETRY_LABEL, 'The zip could not be built');
  }
  if (s.packaging === 'idle') return notNow(SHARE_LABEL, WAITS_FOR_ZIP);
  if (s.packaging === 'packaging') {
    return notNow(packagingLabel(s), WAITS_FOR_ZIP, true);
  }
  if (waiting === 'saving') return notNow(SHARE_LABEL, SAVING_LABEL, true);
  const ready = offer(SHARE_LABEL, 'Send the zip or save it again');
  return { ...ready, disabled: waiting !== null };
}

/** The only action that leaves the page for good: not while the zip is built
 *  or written, which would end that work and lose the zip. */
function againAction(s: SessionExportState, waiting: Waiting): EndAction {
  if (waiting === 'leaving') return notNow(AGAIN_LABEL, 'One moment', true);
  if (waiting === 'saving') return notNow(AGAIN_LABEL, SAVING_LABEL);
  return s.packaging === 'packaging'
    ? notNow(AGAIN_LABEL, WAITS_FOR_ZIP)
    : offer(AGAIN_LABEL, 'Back to the start page');
}

/** What both ways on from the finished zip wait for, or null. */
function zipWait(s: SessionExportState): string | null {
  if (s.packaging === 'ready') return null;
  return s.packaging === 'failed' ? NEEDS_ZIP : WAITS_FOR_ZIP;
}

/** Why no splat can ever be made of this recording, or null. */
function whyNoSplat(
  scan: ScanHandoverState,
  zipSizeBytes: number | null
): string | null {
  switch (scanLacks(scan)) {
    case 'photos':
      return 'It has no photos to make a splat from.';
    case 'more-photos':
      return `It has only ${scan.photos} photo${scan.photos === 1 ? '' : 's'}: a splat needs at least ${MIN_SPLAT_PHOTOS}.`;
    case 'depth':
      return 'It has no 3D data to make a splat from.';
    default: {
      const limit = DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes;
      return zipSizeBytes !== null && zipSizeBytes > limit
        ? `The zip is larger than the ${formatFileSize(limit)} the splat page can open.`
        : null;
    }
  }
}

function splatAction(state: EndPageSource, waiting: Waiting): EndAction {
  const exported = selectSessionExport(state);
  const scan = selectScanHandover(state);
  const never = whyNoSplat(scan, exported.zipSizeBytes);
  if (never !== null) return notNow(SPLAT_LABEL, never);
  const wait = zipWait(exported);
  if (wait !== null) return notNow(SPLAT_LABEL, wait);
  const { phase } = selectPhotoPositions(state);
  if (phase === 'running' || phase === 'saving') {
    return notNow(SPLAT_LABEL, 'Ready once the photo positions are done');
  }
  if (waiting !== null) return notNow(SPLAT_LABEL, 'One moment');
  if (scan.status === 'saving') {
    return notNow(SPLAT_LABEL, 'Saving your scan...', true);
  }
  if (scan.status !== 'none') {
    return offer(SPLAT_LABEL, 'A 3D picture made from the photos');
  }
  // Nothing proves the zip in a file: the splat page asks for it.
  return exported.shared
    ? offer(SPLAT_LABEL, 'Choose the file you shared on the next page')
    : notNow(SPLAT_LABEL, 'Share the zip first, the splat is made from it');
}

function showAction(state: EndPageSource, waiting: Waiting): EndAction {
  const wait = zipWait(selectSessionExport(state));
  if (wait !== null) return notNow(SHOW_LABEL, wait);
  if (waiting === 'saving') return notNow(SHOW_LABEL, SAVING_LABEL);
  if (waiting !== null) return notNow(SHOW_LABEL, 'One moment');
  switch (selectEndPage(state).replay) {
    case 'opening':
      return notNow(SHOW_LABEL, 'Opening...', true);
    case 'failed':
      return offer(SHOW_LABEL, 'It could not be opened. Tap to try again.');
    default:
      return offer(SHOW_LABEL, 'Play it back from the start');
  }
}

/** Did it leave by Share, or is it known to be whole in its file? Written is
 *  not enough: it may be in doubt, at Stop or after the positions were added. */
function isSafe(state: EndPageSource): boolean {
  const { shared, delivered, doubted } = selectSessionExport(state);
  const inDoubt = doubted || selectPhotoPositions(state).phase === 'failed';
  return shared || (delivered && !inDoubt);
}

/**
 * Share until the zip has left the page or is known to be saved: until then
 * it is the one thing left to do. Then the 3D view; after a scan for a splat
 * the splat, unless none can be made or the zip has to be shared for it.
 */
function mainAction(
  state: EndPageSource,
  forSplat: boolean,
  splat: EndAction
): EndActionKey {
  const s = selectSessionExport(state);
  const scan = selectScanHandover(state);
  if (s.packaging === 'failed') return 'share';
  if (forSplat && whyNoSplat(scan, s.zipSizeBytes) === null) {
    const waits = s.packaging !== 'ready' || scan.status !== 'none';
    if (waits || !splat.disabled) return 'splat';
  }
  return isSafe(state) ? 'show3d' : 'share';
}

/** The line above the main button: what it waits for, or how safe the
 *  recording is. */
function hintFor(
  state: EndPageSource,
  main: EndActionKey,
  action: EndAction
): string {
  const s = selectSessionExport(state);
  switch (s.packaging) {
    case 'idle':
      return 'The recording is stored on this device.';
    case 'packaging':
      return 'Packaging the zip. Keep this page open until it is ready.';
    case 'failed':
      return `Packaging failed (${s.error ?? 'unknown error'}). The recording is still stored on this device.`;
    default:
  }
  if (main === 'share') {
    return 'Zip ready. The recording is also stored on this device.';
  }
  const says =
    main === 'splat' ||
    action.disabled ||
    selectEndPage(state).replay === 'failed';
  if (says) return action.text;
  return s.shared
    ? 'The zip was shared.'
    : 'The zip is saved in the file you chose.';
}

/** `forSplat`: the recording was a scan for a splat. */
export function describeEndPage(
  state: EndPageSource,
  forSplat = false
): EndPageView {
  const exported = selectSessionExport(state);
  const waiting = waitingOf(state);
  const actions = {
    share: shareAction(exported, waiting),
    show3d: showAction(state, waiting),
    splat: splatAction(state, waiting),
    again: againAction(exported, waiting),
  };
  const main = mainAction(state, forSplat, actions.splat);
  return { main, hint: hintFor(state, main, actions[main]), actions };
}
