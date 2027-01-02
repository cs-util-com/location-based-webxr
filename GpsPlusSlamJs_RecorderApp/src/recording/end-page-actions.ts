/**
 * What the two ways on from the page after a recording do: show the recording
 * in 3D and come back, and hand it to the splat page. Neither changes what the
 * store knows of the recording, so the page is the same after the way back.
 *
 * @see end-page-actions.ts.md
 */
import { scanAddress } from 'gps-plus-slam-app-framework/storage/scan-handover';
import type { ReplayHandlers } from '../replay/replay-handlers';
import {
  replayNotOpened,
  replayOpened,
  replayOpening,
  selectEndPage,
} from '../state/end-page-slice';
import type { RecorderStore } from '../state/recorder-store';
import { selectScanHandover } from '../state/scan-handover-slice';
import { selectSessionExport } from '../state/session-export-slice';
import type { ScanHandOver } from './scan-handover-app';

/** The splat page, where it asks for a file. */
const SPLAT_PAGE = '/splat/';

interface EndPageActionsDeps {
  readonly getStore: () => Pick<RecorderStore, 'dispatch' | 'getState'>;
  readonly replay: Pick<
    ReplayHandlers,
    'startReplayOfZip' | 'setIsReplayMode' | 'leave'
  >;
  readonly scanHandOver: Pick<ScanHandOver, 'begin'>;
  /** The finished zip of this recording, while the page holds it. */
  readonly keptZipOf: (sessionName: string) => Blob | null;
  /** Lets go of what the ended AR session still draws: the replay uses the
   *  same markers, which would stay in the dead scene. */
  readonly clearArScene: () => void;
  /** One step further in the history, so Back leads to this page. */
  readonly pushReplay: () => void;
  readonly showWayBack: (shown: boolean) => void;
  readonly updateStatus: (text: string) => void;
  /** Go to another page of the site in place of this one. */
  readonly leaveFor: (address: string) => void;
}

export interface EndPageActions {
  /** Never rejects; how it went is in the store. A tap while it opens does
   *  nothing. */
  showIn3d(): Promise<void>;
  /** The step back was taken: ends the replay. */
  backFrom3d(): void;
  /** Never rejects. */
  createSplat(): Promise<void>;
}

export function createEndPageActions(deps: EndPageActionsDeps): EndPageActions {
  const exported = () => selectSessionExport(deps.getStore().getState());
  /** Is the page after this recording still what the person sees? */
  const stillAt = (sessionName: string): boolean =>
    deps.getStore().getState().routing.currentScreen === 'summary' &&
    exported().sessionName === sessionName;

  return {
    async showIn3d() {
      const { dispatch, getState } = deps.getStore();
      const { sessionName } = exported();
      if (sessionName === null) return;
      if (selectEndPage(getState()).replay === 'opening') return;
      const zip = deps.keptZipOf(sessionName);
      dispatch(replayOpening());
      deps.clearArScene();
      const started = zip !== null && (await deps.replay.startReplayOfZip(zip));
      if (started && stillAt(sessionName)) {
        deps.replay.setIsReplayMode(true);
        dispatch(replayOpened());
        deps.showWayBack(true);
        deps.pushReplay();
        return;
      }
      // Left while it was loading, or it could not be opened.
      deps.replay.leave();
      dispatch(replayNotOpened());
    },

    backFrom3d() {
      deps.replay.leave();
      deps.showWayBack(false);
      deps.updateStatus('Recording finished');
    },

    async createSplat() {
      const { sessionName, shared } = exported();
      if (sessionName === null) return;
      const { status } = selectScanHandover(deps.getStore().getState());
      if (status === 'none') {
        // No copy is proven: the splat page asks for the shared file.
        if (shared) deps.leaveFor(SPLAT_PAGE);
        return;
      }
      const id = await deps.scanHandOver.begin();
      if (id !== null && stillAt(sessionName)) deps.leaveFor(scanAddress(id));
    },
  };
}
