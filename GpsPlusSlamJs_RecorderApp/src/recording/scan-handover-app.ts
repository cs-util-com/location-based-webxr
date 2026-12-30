/**
 * After a scan for a splat: hands the finished zip to the splat page, from the
 * bytes in memory, and says in the store how far that is.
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
  handoverRefused,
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
  readonly getStore: () => Pick<RecorderStore, 'dispatch'>;
}

/** Hands one scan over. `released`: what came of the browser copy. */
export type HandOverScan = (
  zip: WrittenZip,
  released: Promise<ReleaseOutcome>
) => void;

export function createScanHandOver(deps: ScanHandOverDeps): HandOverScan {
  const work = async (
    id: string,
    { handle, blob }: WrittenZip
  ): Promise<boolean> => {
    // The handle opens the file again where the copy is missing.
    const [done] = await Promise.all([
      handOverScan(deps.nav, { id, fileName: handle.name, zip: blob }),
      deps.files.remember(id, handle),
    ]);
    return done.kind === 'kept';
  };
  return (zip, released) => {
    const id = newScanId();
    const { dispatch } = deps.getStore();
    dispatch(handoverBegun(id));
    void released.then(async (outcome) => {
      if (outcome.kind === 'refused') {
        dispatch(handoverRefused(id));
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const tooLong = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => {
          log.warn('The storage did not answer: going on without the copy');
          resolve(false);
        }, giveUpMs(zip.size));
      });
      const copied = await Promise.race([work(id, zip), tooLong]);
      clearTimeout(timer);
      dispatch(handoverEnded({ scanId: id, copied }));
    });
  };
}
