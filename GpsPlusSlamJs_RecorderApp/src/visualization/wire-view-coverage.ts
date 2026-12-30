/**
 * Feeds what is known of how the photos saw each spot (`ViewCoverage`) from a
 * running recording: its depth samples and tracking jumps out of the store,
 * its photos as they are captured.
 *
 * The photos do not come out of the store: it keeps them with the GPS data,
 * which do not exist before the first fix, and a scan works without one.
 *
 * Best-effort: an error goes to `onError` and costs that photo only.
 *
 * @see wire-view-coverage.ts.md
 */
import { rawJumpTransform } from 'gps-plus-slam-app-framework/ar/ar-space-correction';
import type { CapturedImage } from 'gps-plus-slam-app-framework/ar/image-capture';
import type { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import type { ViewCoverage } from 'gps-plus-slam-app-framework/ar/view-coverage';
import {
  selectArSpaceCorrectionEpoch,
  selectArSpaceEpochAt,
  selectArSpaceObservations,
} from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import type { DepthSample } from 'gps-plus-slam-app-framework/types/ar-types';
import type { RecorderStore } from '../state/recorder-store';
import { followRecordings } from '../state/recording-counter';

/** A photo arrives when it is encoded, a few samples after its moment. */
const SAMPLES_KEPT = 6;

/** Depth farther from the photo than this was measured from elsewhere. */
const DEPTH_WITHIN_MS = 1000;

export interface ViewCoverageDeps {
  readonly store: RecorderStore;
  /** Fed by the same store, before this is wired. */
  readonly grid: OccupancyGrid;
  readonly coverage: ViewCoverage;
  /** The confidence floor of the drawn surface. */
  readonly minConfidence: number;
  /** The levels changed: draw them. */
  readonly onChanged: () => void;
  readonly onError: (err: unknown) => void;
}

export interface ViewCoverageHandle {
  /** A photo of the running recording. */
  readonly onCapture: (
    image: Pick<CapturedImage, 'position' | 'rotation' | 'timestamp'>
  ) => void;
  readonly dispose: () => void;
}

export function wireViewCoverage({
  store,
  grid,
  coverage,
  minConfidence,
  onChanged,
  onError,
}: ViewCoverageDeps): ViewCoverageHandle {
  /** The latest depth samples of the current tracking frame, oldest first. */
  let samples: readonly DepthSample[] = [];

  const guarded = (run: () => void): void => {
    try {
      run();
    } catch (err) {
      onError(err);
    }
  };
  const isCurrent = (capturedAt: number): boolean => {
    const state = store.getState();
    return (
      selectArSpaceEpochAt(state, capturedAt) ===
      selectArSpaceCorrectionEpoch(state)
    );
  };

  const stop = followRecordings(store, (recording) => {
    coverage.clear();
    samples = [];
    let latest = recording.getState().recording.latestDepthSample;
    let jumps = selectArSpaceCorrectionEpoch(recording.getState());
    return recording.subscribe(() => {
      const state = recording.getState();
      const observations = selectArSpaceObservations(state);
      if (observations.length !== jumps) {
        const added = observations.slice(jumps);
        jumps = observations.length;
        guarded(() => {
          for (const jump of added) coverage.move(rawJumpTransform(jump), grid);
          samples = samples.filter((s) => isCurrent(s.timestamp));
          onChanged();
        });
      }
      const sample = state.recording.latestDepthSample;
      if (sample !== null && sample !== latest) {
        samples = [...samples, sample].slice(-SAMPLES_KEPT);
      }
      latest = sample;
    });
  });

  return {
    onCapture: ({ position: p, rotation: q, timestamp }) =>
      guarded(() => {
        // Taken before a jump and encoded after it: its pose is of a frame
        // that is gone.
        if (!isCurrent(timestamp)) return;
        const depth = nearestInTime(samples, timestamp);
        if (depth === null) return;
        const changed = coverage.addPhoto(
          { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] },
          depth,
          grid,
          minConfidence
        );
        if (changed) onChanged();
      }),
    dispose: stop,
  };
}

function nearestInTime(
  samples: readonly DepthSample[],
  at: number
): DepthSample | null {
  let nearest: DepthSample | null = null;
  let best = DEPTH_WITHIN_MS;
  for (const sample of samples) {
    const away = Math.abs(sample.timestamp - at);
    if (away <= best) {
      best = away;
      nearest = sample;
    }
  }
  return nearest;
}
