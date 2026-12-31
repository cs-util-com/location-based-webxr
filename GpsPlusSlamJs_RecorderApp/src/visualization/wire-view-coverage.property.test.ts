/**
 * Why these tests matter: photos, depth and tracking jumps arrive in any
 * order. A photo that meets the wrong depth, or a pose of a frame that is
 * gone, turns a spot green that nobody photographed, and nothing else shows it.
 */
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import type { ViewCoverage } from 'gps-plus-slam-app-framework/ar/view-coverage';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import { createRecorderStore } from '../state/recorder-store';
import { wireViewCoverage } from './wire-view-coverage';

/** What the wiring promises, stated here on its own. */
const KEPT = 6;
const WITHIN_MS = 1000;

type Event =
  | { kind: 'depth'; after: number }
  | { kind: 'photo'; ago: number }
  | { kind: 'jump'; after: number };

const event: fc.Arbitrary<Event> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('depth' as const),
      after: fc.integer({ min: 1, max: 700 }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('photo' as const),
      ago: fc.integer({ min: 0, max: 2500 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant('jump' as const),
      after: fc.integer({ min: 1, max: 700 }),
    }),
  }
);

describe('wireViewCoverage, for any order of events', () => {
  it('gives a photo the nearest kept depth of its own frame, or does not count it', () => {
    fc.assert(
      fc.property(fc.array(event, { maxLength: 30 }), (events) => {
        const store = createRecorderStore({
          storageBackend: new NullStorageBackend(),
        });
        const used: number[] = [];
        const taken: number[][] = [];
        const wanted: number[][] = [];
        const moved = vi.fn();
        const onError = vi.fn();
        const lines = wireViewCoverage({
          store,
          grid: {} as OccupancyGrid,
          coverage: {
            clear: vi.fn(),
            move: moved,
            addPhoto: (_: unknown, depth: { timestamp: number }) => {
              used.push(depth.timestamp);
              return true;
            },
          } as unknown as ViewCoverage,
          minConfidence: 1,
          onChanged: vi.fn(),
          onError,
        });

        let now = 10_000;
        let frameSince = -Infinity;
        let jumps = 0;
        let depths: number[] = [];
        for (const e of events) {
          if (e.kind === 'depth') {
            now += e.after;
            depths = [...depths, now].slice(-KEPT);
            store.dispatch(
              recordDepthSample({
                timestamp: now,
                cameraPos: [0, 0, 0],
                cameraRot: [0, 0, 0, 1],
                points: [],
              })
            );
          } else if (e.kind === 'jump') {
            now += e.after;
            jumps++;
            frameSince = now;
            depths = depths.filter((t) => t >= frameSince);
            store.dispatch(
              relocalizationObserved({
                t: now,
                tLast: now - 1,
                lastPose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
                tPrev: null,
                prevPose: null,
                newPose: { position: [1, 0, 0], rotation: [0, 0, 0, 1] },
              })
            );
          } else {
            const at = now - e.ago;
            const before = used.length;
            lines.onCapture({
              timestamp: at,
              position: { x: 0, y: 0, z: 0 },
              rotation: { x: 0, y: 0, z: 0, w: 1 },
            });
            const away = depths.map((t) => Math.abs(t - at));
            const nearest = Math.min(Infinity, ...away);
            const counts = at >= frameSince && nearest <= WITHIN_MS;
            taken.push(used.slice(before).map((frame) => Math.abs(frame - at)));
            wanted.push(counts ? [nearest] : []);
          }
        }
        expect(taken).toEqual(wanted);
        expect(moved).toHaveBeenCalledTimes(jumps);
        expect(onError).not.toHaveBeenCalled();
        lines.dispose();
      }),
      { numRuns: 60 }
    );
  });
});
