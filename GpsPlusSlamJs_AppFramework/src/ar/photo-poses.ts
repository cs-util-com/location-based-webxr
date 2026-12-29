/**
 * The page side of the photo poses: corrected camera poses and the lens for a
 * stretch of photos, calculated in a worker the app starts from a file that
 * calls `runPhotoPosesWorker(self)` (`photo-poses-worker.ts`). It activates the
 * license, so a page without a store can ask too.
 *
 * Sidecar: `photo-poses.ts.md`.
 */
import {
  requestPhotoPoses as request,
  validateLicenseKey,
  type PhotoPosesJob,
  type PhotoPosesOptions,
  type PhotoPosesOutcome,
  type PhotoPosesWorkerLike,
} from 'gps-plus-slam-js';
import { COMMUNITY_LICENSE_KEY } from 'gps-plus-slam-js/community-license-key';

export type {
  PhotoPosesJob,
  PhotoPosesLens,
  PhotoPosesOutcome,
  PhotoPosesProgress,
  PhotoPosesReport,
  PhotoPosesWorkerLike,
} from 'gps-plus-slam-js';

/**
 * Poses to train a stretch with: the corrected ones, or the recorded ones with
 * the reason. `startWorker` is called at most once, and its worker has ended
 * before the promise resolves. Without a `licenseKey` the community key is
 * used, as in `createSlamAppStore`.
 *
 * Rejects only when the license key is refused; every other failure resolves.
 */
export async function requestPhotoPoses(
  startWorker: () => PhotoPosesWorkerLike,
  job: PhotoPosesJob,
  options: Partial<PhotoPosesOptions> = {}
): Promise<PhotoPosesOutcome> {
  const { licenseKey = COMMUNITY_LICENSE_KEY } = options;
  validateLicenseKey(licenseKey);
  return request(startWorker, job, { ...options, licenseKey });
}

/** The longest the calculation of one piece of a walk may take: this long, or
 *  this long a photo when that is more. Picked, not measured on a phone: 100 photos of the usual size took
 *  16 to 38 s on one core of a computer. */
const LIMIT_S = { least: 180, perPhoto: 3 } as const;

/** `timeLimitMs` for a piece of `photos` photos. */
export const photoPosesLimitMs = (photos: number): number =>
  1000 * Math.max(LIMIT_S.least, LIMIT_S.perPhoto * photos);
