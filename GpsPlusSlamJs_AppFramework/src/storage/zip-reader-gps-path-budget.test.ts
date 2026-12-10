/**
 * Why these tests matter: `loadGpsPathFromBlob` reads a recording's WHOLE
 * action stream under one `DecompressionBudget`, and that budget never
 * passes `maxTotalBytes` (2048 MiB) however large the archive. With depth
 * on, depth samples are nearly all of a recording's action bytes, so the
 * recording's length and its depth settings decide when the replay
 * picker's GPS path read starts to return `[]`. These tests measure the
 * action bytes per hour from actions serialised as the Recorder writes
 * them (`JSON.stringify(packDepthAction(action))`, one stored entry each),
 * confirm on a zipped minute that those are the bytes the read charges
 * to its budget, and pin the lengths `zip-reader.ts.md` states, swept over
 * the depth settings the Recorder allows.
 *
 * The rates the estimate rests on: one GPS fix a second (with the
 * orientation sensor's reading, as on Chrome for Android), an image a
 * second (the Recorder's default; each writes one `gpsData/add2dImage`
 * action), and a depth sample every `DEFAULT_RECONSTRUCTION_DEPTH_INTERVAL_MS`
 * on a `DEFAULT_RECONSTRUCTION_DEPTH_GRID_SIZE` grid with colour, packed.
 * The Recorder allows a depth interval of 100 to 5000 ms and a grid of 2
 * to 64 (`DEPTH_CONSTRAINTS` in the RecorderApp's `recording-options.ts`).
 */

import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import type {
  Add2dImagePayload,
  Matrix4,
  RawAbsoluteOrientation,
  RawGpsPoint,
  RecordGpsEventPayload,
} from 'gps-plus-slam-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_RECONSTRUCTION_DEPTH_GRID_SIZE,
  DEFAULT_RECONSTRUCTION_DEPTH_INTERVAL_MS,
} from '../ar/depth-sampler';
import type { DepthPoint, DepthSample } from '../types/ar-types';
import { DEFAULT_ARCHIVE_LIMITS, totalBytesAllowance } from './archive-limits';
import { DecompressionBudget } from './capped-zip-entries';
import {
  DEPTH_SAMPLE_ACTION_TYPE,
  packDepthAction,
} from './depth-sample-codec';
import { formatActionFilename } from './file-system-utils';
import { loadGpsPathFromBlob } from './zip-reader';

const GPS_INTERVAL_MS = 1000;
const IMAGE_INTERVAL_MS = 1000;
const HOUR_MS = 3_600_000;
const CEILING = DEFAULT_ARCHIVE_LIMITS.maxTotalBytes;

/** Full-precision floats, as a phone's sensors report them. */
const jitter = (i: number, scale: number): number =>
  Math.sin(i * 12.9898 + scale) * scale;

function gpsAction(i: number): unknown {
  const timestamp = 1_765_000_000_000 + i * GPS_INTERVAL_MS;
  return {
    type: 'gpsData/recordGpsEvent',
    // As `buildRecordGpsEventPayload` writes it where the orientation
    // sensor reads (Chrome on Android): every field, the orientation too.
    // Each level is `Required` (that type is shallow), so a field any of
    // these types gains fails the type check. `source` is left out: a
    // device fix is written without it.
    payload: {
      odomPosition: [jitter(i, 40.1), jitter(i, 1.7), jitter(i, 38.3)],
      odomRotation: [jitter(i, 0.3), jitter(i, 0.7), jitter(i, 0.2), 0.62],
      rawGpsPoint: {
        id: `gps-${String(i + 1)}`,
        latitude: 48.137154 + jitter(i, 0.0011),
        longitude: 11.576124 + jitter(i, 0.0013),
        altitude: 519.3 + jitter(i, 3.1),
        latLongAccuracy: 4.7 + Math.abs(jitter(i, 2.1)),
        altitudeAccuracy: 3.9 + Math.abs(jitter(i, 1.3)),
        heading: 180 + jitter(i, 170),
        speed: 1.2 + Math.abs(jitter(i, 0.4)),
        timestamp,
      } satisfies Required<Omit<RawGpsPoint, 'source'>>,
      rawAbsoluteOrientation: {
        quaternion: [jitter(i, 0.5), jitter(i, 0.4), jitter(i, 0.6), 0.48],
        referenceFrame: 'device',
        screenAngleDeg: 0,
        sampleTimestamp: timestamp - 37,
      } satisfies Required<RawAbsoluteOrientation>,
      // The pose read time on the capture clock, as a fractional millisecond
      // value (the widest number the field takes), as the builder fills it
      // from the XR frame time of the pose read.
      odomCapturedAt: timestamp - 61 + jitter(i, 8),
    } satisfies Required<RecordGpsEventPayload>,
  };
}

function imageAction(i: number): unknown {
  return {
    type: 'gpsData/add2dImage',
    payload: {
      imageFile: `images/frame-${String(i).padStart(6, '0')}.jpg`,
      position: [jitter(i, 40.1), jitter(i, 1.7), jitter(i, 38.3)],
      rotation: [jitter(i, 0.3), jitter(i, 0.7), jitter(i, 0.2), 0.62],
      screenRotation: 0,
      capturedAt: 1_765_000_000_000 + i * IMAGE_INTERVAL_MS,
      // A recorded 1920 x 823 camera at the Recorder's default half size.
      width: 960,
      height: 411,
    } satisfies Required<Add2dImagePayload>,
  };
}

/** A phone's projection matrix, each non-zero element jittered. */
const projection = (i: number): Matrix4 => {
  const p = (v: number, k: number): number => v + jitter(i + k, 1e-7);
  return [
    p(1.4979, 0),
    0,
    0,
    0,
    0,
    p(1.9972, 5),
    0,
    0,
    p(0.0021, 8),
    p(-0.0043, 9),
    p(-1.0002, 10),
    -1,
    0,
    0,
    p(-0.020002, 14),
    0,
  ];
};

function depthAction(i: number, grid: number): unknown {
  // `Required`: a point that gains a field is no longer packed
  // (`POINT_KEYS` of `depth-sample-codec.ts`), so it must fail here.
  const points: Required<DepthPoint>[] = [];
  for (let row = 0; row < grid; row++) {
    for (let col = 0; col < grid; col++) {
      points.push({
        screenX: (col + 1) / (grid + 1),
        screenY: (row + 1) / (grid + 1),
        depthM: Math.fround(2.5 + jitter(i + row * grid + col, 1.9)),
        rgb: [(row * 7 + i) % 256, (col * 13) % 256, (row + col) % 256],
      });
    }
  }
  return {
    type: DEPTH_SAMPLE_ACTION_TYPE,
    payload: {
      timestamp: 1_765_000_000_000 + i * 200,
      cameraPos: [jitter(i, 40.1), jitter(i, 1.7), jitter(i, 38.3)],
      cameraRot: [jitter(i, 0.3), jitter(i, 0.7), jitter(i, 0.2), 0.62],
      points,
      projectionMatrix: projection(i),
    } satisfies Required<DepthSample>,
  };
}

/** The bytes the Recorder writes for one action (`opfs-storage.ts`);
 *  `packed: false` is a recording written before the packed depth form. */
const written = (action: unknown, packed = true): number =>
  new TextEncoder().encode(
    JSON.stringify(packed ? packDepthAction(action) : action)
  ).byteLength;

/** Mean bytes of `count` actions from `make`. */
function meanBytes(
  make: (i: number) => unknown,
  count: number,
  packed = true
): number {
  let total = 0;
  for (let i = 0; i < count; i++) total += written(make(i), packed);
  return total / count;
}

interface DepthSetting {
  readonly intervalMs: number;
  readonly grid: number;
  /** False for a recording written before the packed depth form. */
  readonly packed?: boolean;
}

const DEFAULT_DEPTH: DepthSetting = {
  intervalMs: DEFAULT_RECONSTRUCTION_DEPTH_INTERVAL_MS,
  grid: DEFAULT_RECONSTRUCTION_DEPTH_GRID_SIZE,
};

/** Action bytes an hour of recording writes, and the depth samples' share. */
function bytesPerHour(depth: DepthSetting): { total: number; depth: number } {
  const gps = (HOUR_MS / GPS_INTERVAL_MS) * meanBytes(gpsAction, 20);
  const images = (HOUR_MS / IMAGE_INTERVAL_MS) * meanBytes(imageAction, 20);
  const samples =
    (HOUR_MS / depth.intervalMs) *
    meanBytes((i) => depthAction(i, depth.grid), 5, depth.packed ?? true);
  return { total: gps + images + samples, depth: samples };
}

/** Hours of recording until the GPS path read passes the ceiling. */
const hoursToCeiling = (depth: DepthSetting): number =>
  CEILING / bytesPerHour(depth).total;

describe('the GPS path read of a long recording with depth on', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('charges its budget exactly the action bytes the estimate counts (one zipped minute)', async () => {
    // Why: the estimate below is only as good as the claim that the read
    // charges each action's written JSON once and nothing else. A minute at
    // the default rates is zipped as the Recorder zips (stored), every fix
    // is read back, and the bytes charged to the read's one budget, summed
    // over every read (an entry read twice counts twice), are the counted
    // ones.
    const actions: unknown[] = [];
    for (let t = 0; t < 60_000; t += DEFAULT_DEPTH.intervalMs) {
      if (t % GPS_INTERVAL_MS === 0) actions.push(gpsAction(t / 1000));
      if (t % IMAGE_INTERVAL_MS === 0)
        actions.push(imageAction(t / IMAGE_INTERVAL_MS));
      actions.push(
        depthAction(t / DEFAULT_DEPTH.intervalMs, DEFAULT_DEPTH.grid)
      );
    }
    const writer = new ZipWriter(new Uint8ArrayWriter(), { level: 0 });
    let counted = 0;
    for (const [i, action] of actions.entries()) {
      const json = JSON.stringify(packDepthAction(action));
      counted += new TextEncoder().encode(json).byteLength;
      await writer.add(
        `actions/${formatActionFilename(i + 1)}`,
        new TextReader(json)
      );
    }
    const zip = await writer.close();

    const charge = vi.spyOn(DecompressionBudget.prototype, 'charge');
    const path = await loadGpsPathFromBlob(new Blob([zip]));

    // `charge` reports a read's running count, which rises with every
    // chunk (`byteCountingStream` skips empty ones); a count that does not
    // rise starts a new read of that entry.
    let charged = 0;
    const last = new Map<number, number>();
    for (const [offset, written] of charge.mock.calls) {
      const before = last.get(offset) ?? 0;
      charged += written > before ? written - before : written;
      last.set(offset, written);
    }
    expect(new Set(charge.mock.contexts).size).toBe(1);
    expect(charged).toBe(counted);

    expect(path).toHaveLength(60);
    // Stored entries: the archive holds the counted bytes plus headers, so
    // the per-archive allowance (20 x its size) is never what binds; only
    // the absolute ceiling can refuse a recording.
    expect(zip.byteLength).toBeGreaterThan(counted);
    expect(totalBytesAllowance(zip.byteLength)).toBeGreaterThan(counted);
    expect(counted * 60).toBeCloseTo(bytesPerHour(DEFAULT_DEPTH).total, -6);
  });

  it('is refused only after many hours at the default depth settings', () => {
    // Why: at 5 packed 24 x 24 samples a second (about 103 MiB an hour)
    // the ceiling is about 20 hours away, past any walk; depth samples are
    // nearly all of it, so the GPS and image payloads' exact shape cannot
    // move the verdict.
    const perHour = bytesPerHour(DEFAULT_DEPTH);
    expect(perHour.depth / perHour.total).toBeGreaterThan(0.9);
    const hours = hoursToCeiling(DEFAULT_DEPTH);
    expect(hours).toBeGreaterThan(15);
    expect(hours).toBeLessThan(25);
  });

  it('is refused within 3 hours only at the densest depth settings', () => {
    // Why: the sweep over the Recorder's allowed range. Only the fastest
    // rate with the largest grids (100 ms with 48 or 64, the dense
    // validation recordings) reaches the ceiling within 3 hours; 200 ms
    // with 64 sits at about 3 hours, and every setting at most as dense as
    // 100 ms with a 32 grid or 200 ms with a 48 grid stays past 5 hours.
    // The sidecar's numbers come from these.
    const at = (intervalMs: number, grid: number): number =>
      hoursToCeiling({ intervalMs, grid });
    expect(at(100, 64)).toBeGreaterThan(1.3);
    expect(at(100, 64)).toBeLessThan(1.8);
    expect(at(100, 48)).toBeLessThan(3);
    expect(at(200, 64)).toBeGreaterThan(2.8);
    expect(at(200, 64)).toBeLessThan(3.4);
    expect(at(100, 32)).toBeGreaterThan(5);
    expect(at(200, 48)).toBeGreaterThan(5);
    expect(at(100, 24)).toBeGreaterThan(9);
    expect(at(5000, 2)).toBeGreaterThan(500);
  });

  it('gives the per-action sizes and every row zip-reader.ts.md states', () => {
    // Why: the sidecar states these numbers as measured. These pins catch a
    // change to the packed depth form, the depth defaults or the ceiling. A
    // field the payload types gain is caught by the type check instead
    // (each generator `satisfies` its `Required` payload type), and these
    // numbers are then re-derived with it. Within 3 %: the sidecar rounds
    // to one decimal (1.54 h reads 1.5).
    const near = (actual: number, stated: number): void => {
      expect(Math.abs(actual / stated - 1)).toBeLessThan(0.03);
    };
    near(meanBytes(gpsAction, 20), 693);
    near(meanBytes(imageAction, 20), 300);
    near(
      meanBytes((i) => depthAction(i, 24), 5),
      5_800
    );
    near(
      meanBytes((i) => depthAction(i, 64), 5),
      38_700
    );
    near(
      meanBytes((i) => depthAction(i, 24), 5, false),
      44_700
    );
    const perHour = bytesPerHour(DEFAULT_DEPTH);
    near(perHour.depth / perHour.total, 0.97);
    near(bytesPerHour(DEFAULT_DEPTH).total / 2 ** 20, 103);
    near(bytesPerHour({ intervalMs: 100, grid: 64 }).total / 2 ** 20, 1_331);
    const stated: readonly (readonly [number, number, number])[] = [
      [24, 100, 10.1],
      [24, 200, 20],
      [24, 500, 47],
      [24, 1000, 88],
      [24, 5000, 276],
      [32, 100, 5.9],
      [32, 200, 11.7],
      [48, 100, 2.7],
      [48, 200, 5.4],
      [48, 500, 13.3],
      [64, 100, 1.5],
      [64, 200, 3.1],
      [64, 500, 7.6],
      [64, 1000, 15.1],
    ];
    for (const [grid, intervalMs, hours] of stated) {
      near(hoursToCeiling({ intervalMs, grid }), hours);
    }
    near(hoursToCeiling({ ...DEFAULT_DEPTH, packed: false }), 2.7);
  });

  it('is refused within 3 hours for a default recording written before the packed depth form', () => {
    // Why: the packed form shrinks a 24 x 24 sample about 7.6 times (with
    // colour). A recording written before it, read today, carries its
    // samples as JSON points, so the same default settings reach the
    // ceiling in under 3 hours.
    const hours = hoursToCeiling({ ...DEFAULT_DEPTH, packed: false });
    expect(hours).toBeGreaterThan(2);
    expect(hours).toBeLessThan(3);
  });
});
