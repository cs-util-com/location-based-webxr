/**
 * After a recording: hands the finished zip to the splat page, from the bytes
 * in memory, and says in the store how far that is. At once after a scan for a
 * splat; else once the person asks for the splat.
 *
 * It waits for what came of the release of the browser copy, which it neither
 * delays nor causes.
 *
 * @see scan-handover-app.ts.md
 */
import type { KeptFileHandles } from 'gps-plus-slam-app-framework/storage/kept-file-handles';
import {
  handOverScan,
  newScanId,
  type ScanHandoverNavigator,
} from 'gps-plus-slam-app-framework/storage/scan-handover';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { RecorderStore } from '../state/recorder-store';
import {
  handoverBegun,
  handoverEnded,
  handoverOffered,
  handoverRefused,
  scanLacks,
  selectScanHandover,
} from '../state/scan-handover-slice';
import type { WrittenZip } from './add-photo-positions';
import type { ReleaseOutcome } from './unfinished-recordings';

const log = createLogger('ScanHandoverApp');

/** When a storage that does not answer is given up: far above what a phone
 *  needs, 1 MB a second included. */
const giveUpMs = (bytes: number): number => 30_000 + bytes / 1_000;

interface ScanHandOverDeps {
  readonly nav: ScanHandoverNavigator;
  readonly files: KeptFileHandles;
  readonly getStore: () => Pick<RecorderStore, 'dispatch' | 'getState'>;
  /** Make the copy without being asked. Else it waits for `begin`: the copy
   *  takes the room of a second zip, and the place of an older scan. */
  readonly atOnce: boolean;
}

/** Hands one recording over. `released`: what came of the browser copy. */
export type HandOverScan = (
  zip: WrittenZip,
  released: Promise<ReleaseOutcome>
) => void;

export interface ScanHandOver {
  readonly offer: HandOverScan;
  /** The person asks for the splat. Resolves with the scan's id once the way
   *  on is open, or with null: nothing is offered, or it was refused. Never
   *  rejects. */
  begin(): Promise<string | null>;
  /** The recording is left: lets go of its zip. */
  forget(): void;
}

interface Offer {
  readonly id: string;
  readonly zip: WrittenZip;
  readonly released: Promise<ReleaseOutcome>;
}

export function createScanHandOver(deps: ScanHandOverDeps): ScanHandOver {
  let offered: Offer | null = null;

  const copy = async (id: string, { handle, blob }: WrittenZip) => {
    // The handle opens the file again where the copy is missing.
    const [done] = await Promise.all([
      handOverScan(deps.nav, { id, fileName: handle.name, zip: blob }),
      deps.files.remember(id, handle),
    ]);
    if (done.kind !== 'kept') log.warn('No copy for the splat page:', done);
  };

  const hand = async ({ id, zip, released }: Offer): Promise<string | null> => {
    const { dispatch } = deps.getStore();
    dispatch(handoverBegun(id));
    if ((await released).kind === 'refused') {
      dispatch(handoverRefused(id));
      return null;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        log.warn('The storage did not answer: going on without the copy');
        resolve();
      }, giveUpMs(zip.size));
    });
    await Promise.race([copy(id, zip), tooLong]);
    clearTimeout(timer);
    dispatch(handoverEnded(id));
    return id;
  };

  return {
    offer(zip, released) {
      const { dispatch, getState } = deps.getStore();
      // It would take the place of an older scan that may be good.
      if (scanLacks(selectScanHandover(getState())) !== null) return;
      const offer = { id: newScanId(), zip, released };
      if (deps.atOnce) {
        void hand(offer);
        return;
      }
      offered = offer;
      dispatch(handoverOffered(offer.id));
      void released.then((outcome) => {
        if (outcome.kind === 'refused') dispatch(handoverRefused(offer.id));
      });
    },
    async begin() {
      const { status, scanId } = selectScanHandover(deps.getStore().getState());
      if (status === 'ready') return scanId;
      if (status !== 'offered' || offered?.id !== scanId) return null;
      const offer = offered;
      offered = null;
      return offer && hand(offer);
    },
    forget() {
      offered = null;
    },
  };
}
