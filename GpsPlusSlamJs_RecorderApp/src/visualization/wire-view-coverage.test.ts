/**
 * Why these tests matter: the count is right only when a photo meets the
 * depth of its own moment in the tracking frame of today, and none of that is
 * visible when it goes wrong: the lines just stay pale, or turn green on a
 * spot nobody photographed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cellKey } from 'gps-plus-slam-app-framework/ar/cell-key';
import { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import { ViewCoverage } from 'gps-plus-slam-app-framework/ar/view-coverage';
import { resetSlamAppState } from 'gps-plus-slam-app-framework/state';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import type { DepthSample } from 'gps-plus-slam-app-framework/types/ar-types';
import { createRecorderStore } from '../state/recorder-store';
import {
  wireViewCoverage,
  type ViewCoverageHandle,
} from './wire-view-coverage';

/** 90 degrees both ways, near 0.1 m, far 100 m. */
const LENS = [
  ...[1, 0, 0, 0],
  ...[0, 1, 0, 0],
  ...[0, 0, -1.002, -1],
  ...[0, 0, -0.2, 0],
] as unknown as NonNullable<DepthSample['projectionMatrix']>;

/** One reading straight ahead, from the origin. */
const sample = (timestamp: number, depthM = 2): DepthSample => ({
  timestamp,
  cameraPos: [0, 0, 0],
  cameraRot: [0, 0, 0, 1],
  points: [{ screenX: 0.5, screenY: 0.5, depthM }],
  projectionMatrix: LENS,
});
const photo = (timestamp: number, x = 0) => ({
  timestamp,
  position: { x, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});
/** The camera was at the origin and is `x` metres to the right of it now. */
const jumpTo = (x: number, t: number) =>
  relocalizationObserved({
    t,
    tLast: t - 10,
    lastPose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    tPrev: null,
    prevPose: null,
    newPose: { position: [x, 0, 0], rotation: [0, 0, 0, 1] },
  });

describe('wireViewCoverage', () => {
  const AHEAD: [number, number, number] = [0, 0, -2];
  let store: ReturnType<typeof createRecorderStore>;
  let grid: OccupancyGrid;
  let coverage: ViewCoverage;
  const onChanged = vi.fn();
  const onError = vi.fn();
  const levelAt = (p: [number, number, number]) =>
    coverage.level(cellKey(grid.cellForPosition(p)));

  beforeEach(() => {
    vi.clearAllMocks();
    // No zero position and no GPS: a scan works without a fix, and the store
    // keeps no photo before one.
    store = createRecorderStore({ storageBackend: new NullStorageBackend() });
    grid = new OccupancyGrid({ cellSizeM: 0.1 });
    grid.addSample(sample(0));
    coverage = new ViewCoverage({ enough: 4 });
  });
  const wire = () =>
    wireViewCoverage({
      store,
      grid,
      coverage,
      minConfidence: 1,
      onChanged,
      onError,
    });

  /** Two photos of the spot from sides far enough apart: half of enough. */
  const fromBothSides = (lines: ViewCoverageHandle, t: number) => {
    lines.onCapture(photo(t, -1));
    lines.onCapture(photo(t, 1));
  };

  it('counts photos without any GPS, and says that the levels changed', () => {
    const lines = wire();
    store.dispatch(recordDepthSample(sample(1000)));
    fromBothSides(lines, 1010);
    expect(levelAt(AHEAD)).toBe(0.5);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  // Why: a photo arrives when it is encoded, after later depth samples.
  it('takes the depth nearest to the photo in time, not the latest', () => {
    const lines = wire();
    store.dispatch(recordDepthSample(sample(1000, 2)));
    store.dispatch(recordDepthSample(sample(1200, 0.5)));
    fromBothSides(lines, 1010);
    expect(levelAt(AHEAD)).toBe(0.5);
    fromBothSides(lines, 1190);
    expect(levelAt(AHEAD)).toBe(0.5);
  });

  // Why: without depth of its moment nobody knows what hid the spot.
  it('counts nothing without depth close in time', () => {
    const lines = wire();
    lines.onCapture(photo(1000));
    store.dispatch(recordDepthSample(sample(1000)));
    lines.onCapture(photo(2500));
    expect(coverage.size).toBe(0);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('takes the counts along when the tracking jumps', () => {
    const lines = wire();
    store.dispatch(recordDepthSample(sample(1000)));
    fromBothSides(lines, 1010);
    store.dispatch(jumpTo(1, 1100));
    expect(levelAt(AHEAD)).toBe(0);
    expect(levelAt([1, 0, -2])).toBe(0.5);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  // Why: such a photo or depth has a pose in a frame that is gone.
  it('uses no photo and no depth from before the jump', () => {
    const lines = wire();
    store.dispatch(recordDepthSample(sample(1090)));
    store.dispatch(jumpTo(1, 1100));
    lines.onCapture(photo(1110));
    store.dispatch(recordDepthSample(sample(1110)));
    lines.onCapture(photo(1095));
    expect(coverage.size).toBe(0);
    lines.onCapture(photo(1111));
    expect(coverage.size).toBe(1);
  });

  it('starts each recording from nothing', () => {
    const lines = wire();
    store.dispatch(recordDepthSample(sample(1000)));
    lines.onCapture(photo(1010));
    store.dispatch(resetSlamAppState());
    expect(coverage.size).toBe(0);
    lines.onCapture(photo(1020));
    expect(coverage.size).toBe(0);
  });

  it('follows nothing after dispose', () => {
    const lines = wire();
    store.dispatch(recordDepthSample(sample(1000)));
    fromBothSides(lines, 1010);
    lines.dispose();
    store.dispatch(jumpTo(1, 1100));
    expect(levelAt(AHEAD)).toBe(0.5);
  });

  // Why: the lines are a help. A fault in them must not cost the recording.
  it('reports an error and lets the store and the capture go on', () => {
    const lines = wire();
    store.dispatch(recordDepthSample(sample(1000)));
    const fault = new Error('no grid');
    vi.spyOn(coverage, 'addPhoto').mockImplementationOnce(() => {
      throw fault;
    });
    expect(() => lines.onCapture(photo(1010))).not.toThrow();
    vi.spyOn(coverage, 'move').mockImplementationOnce(() => {
      throw fault;
    });
    expect(() => store.dispatch(jumpTo(1, 1100))).not.toThrow();
    expect(onError.mock.calls).toEqual([[fault], [fault]]);
  });
});
