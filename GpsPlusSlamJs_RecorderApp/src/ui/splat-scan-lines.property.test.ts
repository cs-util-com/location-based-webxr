/**
 * Why these tests matter: ticks, photos, lost tracking and depth come in any
 * order on a phone, and one wrong order ends a person's scan or blames them
 * for a speed they did not have.
 */
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import {
  createSplatScanLines,
  HOLD_STILL_LINE,
  SLOWER_LINE,
} from './splat-scan-lines';

type Phase = 'initializing' | 'tracking' | 'lost';
type ScanEvent =
  | { kind: 'tick'; ms: number }
  | { kind: 'phase'; phase: Phase }
  | { kind: 'photo' | 'photoLost' | 'noDepth' };

const event: fc.Arbitrary<ScanEvent> = fc.oneof(
  // Mostly the usual tick, sometimes a page that slept.
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant('tick' as const),
      ms: fc.oneof(
        { weight: 5, arbitrary: fc.integer({ min: 200, max: 1000 }) },
        { weight: 1, arbitrary: fc.integer({ min: 1000, max: 60_000 }) }
      ),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant('phase' as const),
      // Twice, so that most of a scan is tracked.
      phase: fc.constantFrom<Phase>(
        'tracking',
        'tracking',
        'initializing',
        'lost'
      ),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constantFrom('photo' as const, 'photoLost' as const),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({ kind: fc.constant('noDepth' as const) }),
  }
);
const events = fc.array(event, { minLength: 20, maxLength: 120 });

const ticks = (count: number): ScanEvent[] =>
  Array.from({ length: count }, () => ({ kind: 'tick', ms: 1000 }));
const TRACKING: ScanEvent = { kind: 'phase', phase: 'tracking' };
/** Whatever came before, a scan without depth ends in here. */
const TO_THE_END: ScanEvent[] = [TRACKING, { kind: 'noDepth' }, ...ticks(15)];
/** Whatever came before, the speed is blamed in here. */
const TO_THE_BLAME: ScanEvent[] = [TRACKING, { kind: 'photo' }, ...ticks(3)];

/** Runs one scan and hands every tick to `check`. */
function play(
  list: readonly ScanEvent[],
  depthSamples: number,
  check: (seen: {
    line: string | null;
    phase: Phase;
    photos: number;
    trackedMs: number;
    ends: number;
  }) => void
): void {
  let now = 1000;
  let phase: Phase = 'tracking';
  let photos = 0;
  let trackedMs = 0;
  const endScan = vi.fn();
  const lines = createSplatScanLines({
    phase: () => phase,
    depthSamples: () => depthSamples,
    endScan,
  });
  lines.start(now);
  for (const e of list) {
    if (e.kind === 'tick') {
      now += e.ms;
      // Sleep counts for a second at most.
      if (phase === 'tracking') trackedMs += Math.min(e.ms, 1000);
      const line = lines.tick(now);
      const ends = endScan.mock.calls.length;
      check({ line, phase, photos, trackedMs, ends });
    } else if (e.kind === 'phase') phase = e.phase;
    else if (e.kind === 'photo') {
      photos += 1;
      lines.photoDone(now);
    } else if (e.kind === 'photoLost') lines.photoLost(now);
    else lines.depthUnavailable();
  }
}

describe('createSplatScanLines, in any order of events', () => {
  it('never ends a scan that has depth', () => {
    fc.assert(
      fc.property(events, fc.integer({ min: 1, max: 9 }), (list, samples) => {
        play(list, samples, ({ ends }) => expect(ends).toBe(0));
      })
    );
  });

  it('ends a scan without depth once at most, and not before 15 s of tracking', () => {
    fc.assert(
      fc.property(events, (list) => {
        let last = 0;
        play([...list, ...TO_THE_END], 0, ({ ends, trackedMs }) => {
          expect(ends).toBeLessThanOrEqual(1);
          expect(ends === 0 || trackedMs >= 15_000).toBe(true);
          last = ends;
        });
        expect(last).toBe(1);
      })
    );
  });

  it('blames the speed only after a photo, and never while tracking is lost', () => {
    fc.assert(
      fc.property(events, (list) => {
        let blamed = false;
        play([...list, ...TO_THE_BLAME], 1, ({ line, phase, photos }) => {
          const blames = line === SLOWER_LINE;
          expect(phase !== 'lost' || line === HOLD_STILL_LINE).toBe(true);
          expect(!blames || photos > 0).toBe(true);
          blamed = blames;
        });
        expect(blamed).toBe(true);
      })
    );
  });
});
