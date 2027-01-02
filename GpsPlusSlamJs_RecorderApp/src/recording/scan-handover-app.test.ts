/**
 * Why these tests matter: the way on to the splat page may open only for a
 * recording that is safe in its file, and must open then, also when the copy
 * for that page cannot be made. Nothing here may touch the recording itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ScanHandover from 'gps-plus-slam-app-framework/storage/scan-handover';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import {
  add2dImage,
  resetSlamAppState,
} from 'gps-plus-slam-app-framework/state';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  MIN_SPLAT_PHOTOS,
  selectScanHandover,
} from '../state/scan-handover-slice';
import { createScanHandOver } from './scan-handover-app';
import type { ReleaseOutcome } from './unfinished-recordings';

const { copy } = vi.hoisted(() => ({ copy: vi.fn() }));
vi.mock(
  'gps-plus-slam-app-framework/storage/scan-handover',
  async (original) => ({
    ...(await original<typeof ScanHandover>()),
    handOverScan: copy,
  })
);

const nothing = () => Promise.resolve();
const blob = new Blob(['zip-bytes']);
const zip = {
  handle: { name: 'scan.zip' } as FileSystemFileHandle,
  size: 9,
  lastModified: 1,
  blob,
};
const files = {
  remember: vi.fn(nothing),
  forget: vi.fn(nothing),
  recall: vi.fn(() => Promise.resolve(null)),
};
let store: RecorderStore;
const state = () => selectScanHandover(store.getState());
const create = (atOnce: boolean) =>
  createScanHandOver({ nav: {}, files, getStore: () => store, atOnce });
const handOver = (outcome: ReleaseOutcome | Promise<ReleaseOutcome>) =>
  create(true).offer(zip, Promise.resolve(outcome));
const photo = () =>
  add2dImage({
    imageFile: 'images/frame-000001.jpg',
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    screenRotation: 0,
    capturedAt: 1,
  });
const depth = () =>
  recordDepthSample({
    timestamp: 1,
    cameraPos: [0, 0, 0],
    cameraRot: [0, 0, 0, 1],
    points: [],
  });
const forever = new Promise<never>(() => {});

beforeEach(() => {
  vi.clearAllMocks();
  copy.mockReset().mockResolvedValue({ kind: 'kept', scan: {} });
  store = createRecorderStore();
  for (let i = 0; i < MIN_SPLAT_PHOTOS; i += 1) store.dispatch(photo());
  store.dispatch(depth());
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createScanHandOver', () => {
  it.each(['released', 'interrupted'] as const)(
    'copies the zip once the browser copy is %s, then opens the way on',
    async (kind) => {
      let release = (_: ReleaseOutcome): void => {};
      handOver(new Promise((resolve) => (release = resolve)));
      expect(state().status).toBe('saving');
      await nothing();
      expect(copy).not.toHaveBeenCalled();
      release({ kind });
      await vi.waitFor(() => expect(state().status).toBe('ready'));
      const { scanId } = state();
      expect(copy).toHaveBeenCalledExactlyOnceWith(
        {},
        { id: scanId, fileName: 'scan.zip', zip: blob }
      );
      expect(files.remember).toHaveBeenCalledWith(scanId, zip.handle);
    }
  );

  // Why: a refused release says that the file may not hold the whole
  // recording. A copy of it would be offered as if it did.
  it('makes no copy and opens no way for a recording that was refused', async () => {
    handOver({ kind: 'refused', reason: 'unproven' });
    await vi.waitFor(() => expect(state().status).toBe('none'));
    expect(copy).not.toHaveBeenCalled();
    expect(files.remember).not.toHaveBeenCalled();
  });

  it('opens the way without a copy when it cannot be made', async () => {
    copy.mockResolvedValue({ kind: 'failed', why: 'not-written' });
    handOver({ kind: 'released' });
    await vi.waitFor(() => expect(state().status).toBe('ready'));
  });

  // Why: a new copy takes the place of the older one. A scan of which no
  // splat can be made would push out one that is good.
  it.each([
    ['photos', depth],
    ['depth', photo],
  ])('keeps a scan without %s to itself', async (_what, only) => {
    store.dispatch(resetSlamAppState());
    store.dispatch(only());
    handOver({ kind: 'released' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(state().status).toBe('none');
    expect(copy).not.toHaveBeenCalled();
    expect(files.remember).not.toHaveBeenCalled();
  });

  // Why: the scan is safe in its file; a storage that never answers must not
  // keep the person on "Saving your scan...".
  it.each(['the copy', 'the handle'])(
    'opens the way when %s never answers',
    async (what) => {
      vi.useFakeTimers();
      if (what === 'the copy') copy.mockReturnValue(forever);
      else files.remember.mockReturnValueOnce(forever);
      handOver({ kind: 'released' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(state().status).toBe('saving');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(state().status).toBe('ready');
    }
  );

  it('does not speak into the next recording', async () => {
    let kept = (_: unknown): void => {};
    copy.mockReturnValue(new Promise((resolve) => (kept = resolve)));
    handOver({ kind: 'released' });
    await vi.waitFor(() => expect(copy).toHaveBeenCalled());
    store.dispatch(resetSlamAppState());
    kept({ kind: 'kept', scan: {} });
    await new Promise((resolve) => setTimeout(resolve));
    expect(state().status).toBe('none');
  });
});

/** Why these tests matter: the copy takes the room of a second zip and the
 *  place of an older scan, so a normal recording makes it only when asked. */
describe('createScanHandOver, for a recording of which no splat was asked', () => {
  it('only offers the recording, then copies it once it is asked for', async () => {
    const scans = create(false);
    scans.offer(zip, Promise.resolve({ kind: 'released' }));
    await new Promise((resolve) => setTimeout(resolve));
    expect(state().status).toBe('offered');
    expect(copy).not.toHaveBeenCalled();
    expect(files.remember).not.toHaveBeenCalled();
    const { scanId } = state();

    const begun = scans.begin();
    expect(state().status).toBe('saving');
    await expect(begun).resolves.toBe(scanId);
    expect(copy).toHaveBeenCalledOnce();
    expect(state().status).toBe('ready');
    // A second tap, as after the way back from the splat page.
    await expect(scans.begin()).resolves.toBe(scanId);
    expect(copy).toHaveBeenCalledOnce();
  });

  it('takes the offer back when the release is refused', async () => {
    const scans = create(false);
    scans.offer(zip, Promise.resolve({ kind: 'refused', reason: 'unproven' }));
    await vi.waitFor(() => expect(state().status).toBe('none'));
    await expect(scans.begin()).resolves.toBeNull();
    expect(copy).not.toHaveBeenCalled();
  });

  it('waits for the release when asked before it is over, and may be refused', async () => {
    const scans = create(false);
    let release = (_: ReleaseOutcome): void => {};
    scans.offer(zip, new Promise((resolve) => (release = resolve)));
    const begun = scans.begin();
    expect(state().status).toBe('saving');
    release({ kind: 'refused', reason: 'unproven' });
    await expect(begun).resolves.toBeNull();
    expect(state().status).toBe('none');
    expect(copy).not.toHaveBeenCalled();
  });

  it('has nothing to begin once the recording was left', async () => {
    const scans = create(false);
    scans.offer(zip, Promise.resolve({ kind: 'released' }));
    scans.forget();
    store.dispatch(resetSlamAppState());
    await expect(scans.begin()).resolves.toBeNull();
    expect(state().status).toBe('none');
  });
});
