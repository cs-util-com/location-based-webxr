/**
 * Tests for the COLMAP ZIP contributor (export plan Iter 3).
 *
 * Why this test file matters:
 * This is the integration seam that turns the live recording state (poses +
 * intrinsics + occupancy grid) into a `sparse/0/` COLMAP model inside the
 * exported ZIP. The tests pin the decisions that make or break a usable export:
 *  - reads the INJECTED live state (poses/grid/matrix), never re-parses actions;
 *  - emits exactly `sparse/0/{cameras,images,points3D}.txt` on the happy path;
 *  - returns 0 files when intrinsics are unavailable (Q4: depth off / no dims),
 *    leaving the rest of the ZIP untouched;
 *  - NAME is the bare image filename (so `image_path` → the ZIP's `images/`);
 *  - points come from the occupancy grid with the SAME world frame as cameras.
 */

import { describe, it, expect, vi } from 'vitest';
import type { ArImageCapture, Matrix4 } from 'gps-plus-slam-app-framework/core';
import { OccupancyGrid } from 'gps-plus-slam-app-framework/ar/occupancy-grid';
import {
  add2dImage,
  recordDepthSample,
  setZeroPos,
  startSession,
} from 'gps-plus-slam-app-framework/state';
import { createSlamAppStore } from 'gps-plus-slam-app-framework/state/create-slam-app-store';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage';
import { packDepthAction } from 'gps-plus-slam-app-framework/storage/depth-sample-codec';
import { MockOPFSDirectoryHandle } from 'gps-plus-slam-app-framework/test-utils/browser-mocks';
import {
  createColmapZipContributor,
  createColmapZipContributorFromSessionFolder,
} from './colmap-zip-contributor';
import { webxrToColmapWorldPoint } from './colmap-conversions';

// A symmetric perspective matrix (column-major): fx=0.5·W·m00, etc.
// m00=m11=1 → fx=W/2, fy=H/2; m20=m21=0 → cx=W/2, cy=H/2.
const PROJECTION: Matrix4 = [
  1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0,
];

function frame(overrides: Partial<ArImageCapture> = {}): ArImageCapture {
  return {
    imageFile: 'images/frame-000001.jpg',
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    screenRotation: 0,
    capturedAt: 1000,
    width: 1280,
    height: 960,
    ...overrides,
  };
}

/** An OPFS session folder with a start, a zero position, one image and one depth sample. */
async function sessionWithActions(): Promise<MockOPFSDirectoryHandle> {
  createSlamAppStore({ storageBackend: new NullStorageBackend() });
  const session = new MockOPFSDirectoryHandle(
    'recording-2026-01-02_10-00-00utc'
  );
  const actions = (await session.getDirectoryHandle('actions', {
    create: true,
  })) as MockOPFSDirectoryHandle;
  actions.setStoredContent(
    '000001.json',
    JSON.stringify(
      startSession({
        contextTag: 'park',
        sessionName: 'recording-2026-01-02_10-00-00utc',
        startTime: 1000,
      })
    )
  );
  actions.setStoredContent(
    '000002.json',
    JSON.stringify(setZeroPos({ lat: 50, lon: 8 }))
  );
  actions.setStoredContent(
    '000003.json',
    JSON.stringify(add2dImage(frame({ capturedAt: 1500 })))
  );
  actions.setStoredContent(
    '000004.json',
    JSON.stringify(
      recordDepthSample({
        timestamp: 1500,
        cameraPos: [0, 0, 0],
        cameraRot: [0, 0, 0, 1],
        projectionMatrix: PROJECTION,
        points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
      })
    )
  );
  return session;
}

/** Collect the files a contributor writes into a path→text map. */
async function runContributor(
  deps: Parameters<typeof createColmapZipContributor>[0]
): Promise<{ count: number; files: Map<string, string> }> {
  const contributor = createColmapZipContributor(deps);
  const files = new Map<string, string>();
  const count = await contributor.contribute(async (relativePath, blob) => {
    files.set(`${contributor.subdir}/${relativePath}`, await blob.text());
  });
  return { count, files };
}

describe('createColmapZipContributor', () => {
  it('owns the sparse/ subdir and emits cameras/images/points3D under 0/', async () => {
    const grid = new OccupancyGrid();
    grid.addSample({
      timestamp: 0,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      projectionMatrix: PROJECTION,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2, rgb: [10, 20, 30] }],
    });

    const { count, files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => grid,
    });

    expect(count).toBe(3);
    expect([...files.keys()].sort()).toEqual([
      'sparse/0/cameras.txt',
      'sparse/0/images.txt',
      'sparse/0/points3D.txt',
    ]);
    // Single PINHOLE camera sized to the JPEG dims (1280×960 → cx/cy = 640/480).
    expect(files.get('sparse/0/cameras.txt')).toContain(
      '1 PINHOLE 1280 960 640 480 640 480'
    );
    // points3D has at least the one occupied cell, carrying its RGB.
    const pointLines = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .filter((l) => l && !l.startsWith('#'));
    expect(pointLines.length).toBeGreaterThanOrEqual(1);
    expect(pointLines[0]).toMatch(/^1 \S+ \S+ \S+ 10 20 30 \S+$/);
  });

  it('emits the exact per-cell surface point, flipped into the COLMAP world frame (Items A+B)', async () => {
    const grid = new OccupancyGrid();
    // depth 2 at center screen → exact point [0,0,-2]; with 0.15 m cells the
    // lattice center is [0,0,-1.95], so exact ≠ center.
    grid.addSample({
      timestamp: 0,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      projectionMatrix: PROJECTION,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
    });
    const cell = grid.getOccupiedCells()[0]!;
    const exact = grid.getCellPoint(cell)!;
    expect(exact).not.toEqual(grid.getCellCenter(cell)); // sanity
    // The export applies the world basis change (Item B, upside-down fix) — the
    // SAME flip folded into the camera extrinsics — so the written point is the
    // exact surface point with Y and Z negated, keeping it registered.
    const expected = webxrToColmapWorldPoint(exact);

    const { files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => grid,
    });
    const xyz = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .find((l) => /^\d+ /.test(l))!
      .split(' ');
    // POINT3D_ID X Y Z R G B ERROR
    expect(Number(xyz[1])).toBeCloseTo(expected[0], 5);
    expect(Number(xyz[2])).toBeCloseTo(expected[1], 5);
    expect(Number(xyz[3])).toBeCloseTo(expected[2], 5);
  });

  it('uses the bare image filename as NAME (image_path → images/)', async () => {
    const { files } = await runContributor({
      getFrames: () => [
        frame({ imageFile: 'images/frame-000007.jpg' }),
        frame({ imageFile: 'frames/frame-000008.jpg' }), // legacy prefix tolerated
      ],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => null,
    });
    const imagesTxt = files.get('sparse/0/images.txt')!;
    const poseLines = imagesTxt.split('\n').filter((l) => /^\d+ /.test(l));
    expect(poseLines[0]!.endsWith(' frame-000007.jpg')).toBe(true);
    expect(poseLines[1]!.endsWith(' frame-000008.jpg')).toBe(true);
  });

  it('returns 0 files when no projection matrix exists (Q4: depth off)', async () => {
    const { count, files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => undefined,
      getOccupancyGrid: () => new OccupancyGrid(),
    });
    expect(count).toBe(0);
    expect(files.size).toBe(0);
  });

  it('returns 0 files when no frame carries pixel dimensions', async () => {
    // Without W/H the normalized matrix cannot yield pixel intrinsics → skip
    // rather than emit a broken camera (generalizes Q4).
    const { count } = await runContributor({
      getFrames: () => [frame({ width: undefined, height: undefined })],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => new OccupancyGrid(),
    });
    expect(count).toBe(0);
  });

  it('emits a valid model with an empty points3D when the grid is null/empty', async () => {
    const { count, files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => null,
    });
    expect(count).toBe(3);
    const pointLines = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .filter((l) => l && !l.startsWith('#'));
    expect(pointLines).toEqual([]);
    // images.txt still has the pose (two lines per image: pose + empty).
    expect(files.get('sparse/0/images.txt')).toMatch(/ frame-000001\.jpg/);
  });

  it('excludes a one-shot cell when getMinConfidence raises the floor above its count', async () => {
    // Behind-surface depth noise lands in a cell ONCE (count 1) and free-space
    // carving can never reach it (no ray traverses occluded space). The COLMAP
    // export must honour the same `occupancy.minConfidence` floor the voxel view
    // uses, or every single-frame phantom is baked into the reconstruction.
    const grid = new OccupancyGrid();
    grid.addSample({
      timestamp: 0,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      projectionMatrix: PROJECTION,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2, rgb: [10, 20, 30] }],
    });
    expect(grid.getOccupiedCells(1)).toHaveLength(1); // sanity: one-shot cell exists

    const { count, files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => grid,
      getMinConfidence: () => 2, // floor above the cell's count of 1
    });

    // The model is still valid (3 files); points3D is empty — the phantom is gone.
    expect(count).toBe(3);
    const pointLines = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .filter((l) => l && !l.startsWith('#'));
    expect(pointLines).toEqual([]);
  });

  it('keeps a well-observed cell at the same floor (real surfaces survive)', async () => {
    // The same surface point seen across 3 samples reaches count 3, so a
    // floor of 3 trusts it — the filter removes noise, not dwelt-on geometry.
    const grid = new OccupancyGrid();
    for (let i = 0; i < 3; i++) {
      grid.addSample({
        timestamp: i,
        cameraPos: [0, 0, 0],
        cameraRot: [0, 0, 0, 1],
        projectionMatrix: PROJECTION,
        points: [{ screenX: 0.5, screenY: 0.5, depthM: 2, rgb: [10, 20, 30] }],
      });
    }
    expect(grid.getOccupiedCells(3)).toHaveLength(1); // sanity: count reached 3

    const { files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => grid,
      getMinConfidence: () => 3,
    });
    const pointLines = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .filter((l) => l && !l.startsWith('#'));
    expect(pointLines.length).toBe(1);
    expect(pointLines[0]).toMatch(/ 10 20 30 /); // carries its RGB
  });

  it('defaults to floor 1 (unfiltered) when getMinConfidence is not provided', async () => {
    // Back-compat: existing call sites that omit the accessor keep today's
    // behaviour — a single-observation cell is still exported.
    const grid = new OccupancyGrid();
    grid.addSample({
      timestamp: 0,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      projectionMatrix: PROJECTION,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
    });
    const { files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => grid,
    });
    const pointLines = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .filter((l) => l && !l.startsWith('#'));
    expect(pointLines.length).toBe(1);
  });

  it('falls back to gray for cells that were never observed with color', async () => {
    const grid = new OccupancyGrid();
    // Sample WITHOUT rgb → cell has no color, getCellColor returns null.
    grid.addSample({
      timestamp: 0,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      projectionMatrix: PROJECTION,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
    });
    const { files } = await runContributor({
      getFrames: () => [frame()],
      getProjectionMatrix: () => PROJECTION,
      getOccupancyGrid: () => grid,
    });
    const pointLine = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .find((l) => /^\d+ /.test(l))!;
    expect(pointLine).toMatch(/ 128 128 128 /); // fallback gray
  });

  // Why this test matters: "Save as a new file" on the unfinished sheet writes
  // without a live recording store; deriving sparse/0/{cameras,images,points3D}.txt
  // directly from the session folder's persisted actions ensures the new file
  // carries the COLMAP model instead of losing it.
  it('derives sparse/0/ from an OPFS session folder actions directory', async () => {
    const session = await sessionWithActions();

    const contributor = createColmapZipContributorFromSessionFolder(session);
    const files = new Map<string, string>();
    const count = await contributor.contribute(async (relativePath, blob) => {
      files.set(`${contributor.subdir}/${relativePath}`, await blob.text());
    });

    expect(count).toBe(3);
    expect([...files.keys()].sort()).toEqual([
      'sparse/0/cameras.txt',
      'sparse/0/images.txt',
      'sparse/0/points3D.txt',
    ]);
    expect(files.get('sparse/0/images.txt')).toContain('frame-000001.jpg');
    expect(
      files
        .get('sparse/0/points3D.txt')!
        .split('\n')
        .filter((l) => l && !l.startsWith('#'))
    ).toHaveLength(1);
  });

  // Why this test matters: a packed depth sample whose grid is damaged
  // cannot be read; like malformed JSON it must be skipped with a warning
  // that names it, never fed to the store as a sample without points.
  it('skips a damaged packed depth sample with a warning', async () => {
    const session = await sessionWithActions();
    const actions = await session.getDirectoryHandle('actions');
    const packed = packDepthAction(
      recordDepthSample({
        timestamp: 1600,
        cameraPos: [0, 0, 0],
        cameraRot: [0, 0, 0, 1],
        projectionMatrix: PROJECTION,
        points: [{ screenX: 0.5, screenY: 0.5, depthM: 3 }],
      })
    ) as { payload: { grid: { depthF32: string } } };
    expect(packed.payload.grid.depthF32.length).toBeGreaterThan(1);
    packed.payload.grid.depthF32 = packed.payload.grid.depthF32.slice(1);
    (actions as MockOPFSDirectoryHandle).setStoredContent(
      '000005.json',
      JSON.stringify(packed)
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const contributor = createColmapZipContributorFromSessionFolder(session);
    const files = new Map<string, string>();
    const count = await contributor.contribute(async (relativePath, blob) => {
      files.set(relativePath, await blob.text());
    });

    expect(count).toBe(3);
    expect(
      warn.mock.calls.some((args) =>
        args.some((arg) => String(arg).includes('000005.json'))
      )
    ).toBe(true);
    warn.mockRestore();
  });

  // Why this test matters: "Complete zip" asks the contributor for its files
  // once to size the append and again when it falls back to a rebuild; the
  // action log must be replayed once, not twice, on an hour-long recording.
  it('replays the session folder once when contribute is called twice', async () => {
    const session = await sessionWithActions();
    const opened = vi.spyOn(session, 'getDirectoryHandle');
    const contributor = createColmapZipContributorFromSessionFolder(session);
    const run = async () => {
      const files = new Map<string, string>();
      const count = await contributor.contribute(async (path, blob) => {
        files.set(path, await blob.text());
      });
      return { count, files };
    };

    const first = await run();
    const second = await run();

    expect(second).toEqual(first);
    expect(first.count).toBe(3);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  // Why this test matters: a recording's options are read back from files
  // on disk, and the occupancy grid only refuses a cell size of zero or
  // less. A tiny recorded cell size would make every depth ray walk millions
  // of cells; the replay must clamp to the recorder's own range, as the live
  // grid does, so a value outside it builds the model of the range's bound.
  it('clamps a recorded occupancy setting outside the recorder range', async () => {
    const pointsFor = async (
      occupancy: Record<string, number>,
      depths = [2.0, 2.04, 2.08, 2.3, 2.5]
    ) => {
      const session = new MockOPFSDirectoryHandle('recording-clamp');
      const actions = (await session.getDirectoryHandle('actions', {
        create: true,
      })) as MockOPFSDirectoryHandle;
      actions.setStoredContent(
        '000001.json',
        JSON.stringify(
          startSession({
            contextTag: 'park',
            sessionName: 'recording-clamp',
            startTime: 1000,
            recordingOptions: { occupancy },
          })
        )
      );
      actions.setStoredContent(
        '000002.json',
        JSON.stringify(setZeroPos({ lat: 50, lon: 8 }))
      );
      actions.setStoredContent(
        '000003.json',
        JSON.stringify(add2dImage(frame({ capturedAt: 1500 })))
      );
      depths.forEach((depthM, i) => {
        actions.setStoredContent(
          `${String(i + 4).padStart(6, '0')}.json`,
          JSON.stringify(
            recordDepthSample({
              timestamp: 1500 + i * 100,
              cameraPos: [0, 0, 0],
              cameraRot: [0, 0, 0, 1],
              projectionMatrix: PROJECTION,
              points: [{ screenX: 0.5, screenY: 0.5, depthM }],
            })
          )
        );
      });
      const contributor = createColmapZipContributorFromSessionFolder(session);
      let points = '';
      await contributor.contribute(async (relativePath, blob) => {
        if (relativePath === '0/points3D.txt') points = await blob.text();
      });
      return points;
    };
    createSlamAppStore({ storageBackend: new NullStorageBackend() });

    const results = {
      above: await pointsFor({ cellSizeM: 0.5, minConfidence: 1 }),
      max: await pointsFor({ cellSizeM: 0.2, minConfidence: 1 }),
      below: await pointsFor({ cellSizeM: 0.001, minConfidence: 1 }),
      min: await pointsFor({ cellSizeM: 0.01, minConfidence: 1 }),
      // Twelve hits on one cell: kept at the 10 bound, dropped at a raw 50.
      overConfident: await pointsFor(
        { cellSizeM: 0.2, minConfidence: 50 },
        Array<number>(12).fill(2.0)
      ),
      maxConfident: await pointsFor(
        { cellSizeM: 0.2, minConfidence: 10 },
        Array<number>(12).fill(2.0)
      ),
      // Nine hits on one cell: dropped at 10, kept at 1. A fractional value
      // rounds like the live recorder's, so 9.6 acts as 10.
      fractional: await pointsFor(
        { cellSizeM: 0.2, minConfidence: 9.6 },
        Array<number>(9).fill(2.0)
      ),
      nineAtTen: await pointsFor(
        { cellSizeM: 0.2, minConfidence: 10 },
        Array<number>(9).fill(2.0)
      ),
      nineAtOne: await pointsFor(
        { cellSizeM: 0.2, minConfidence: 1 },
        Array<number>(9).fill(2.0)
      ),
    };

    expect(results.nineAtTen).not.toBe(results.nineAtOne);
    expect(results.fractional).toBe(results.nineAtTen);
    expect(results.max).not.toBe('');
    expect(results.above).toBe(results.max);
    expect(results.below).toBe(results.min);
    expect(results.maxConfident).toMatch(/^[^#]/m);
    expect(results.overConfident).toBe(results.maxConfident);
  });

  // Why this test matters: the derived sparse/ model must match the live
  // occupancy grid's cellSizeM and carveConfidenceThreshold from the
  // recording's startSession options, not OccupancyGrid's 0.15 m / unguarded
  // defaults.
  it('builds the replay grid with the recorded cellSizeM and carve confidence threshold', async () => {
    createSlamAppStore({ storageBackend: new NullStorageBackend() });
    const session = new MockOPFSDirectoryHandle(
      'recording-2026-01-02_10-00-00utc'
    );
    const actions = (await session.getDirectoryHandle('actions', {
      create: true,
    })) as MockOPFSDirectoryHandle;
    actions.setStoredContent(
      '000001.json',
      JSON.stringify(
        startSession({
          contextTag: 'park',
          sessionName: 'recording-2026-01-02_10-00-00utc',
          startTime: 1000,
          recordingOptions: {
            occupancy: { cellSizeM: 0.2, minConfidence: 2 },
          },
        })
      )
    );
    actions.setStoredContent(
      '000002.json',
      JSON.stringify(setZeroPos({ lat: 50, lon: 8 }))
    );
    actions.setStoredContent(
      '000003.json',
      JSON.stringify(add2dImage(frame({ capturedAt: 1500 })))
    );
    // Three samples at depths 2.0, 2.1, 2.05 m share one 0.2 m cell (count 3),
    // whereas at the 0.15 m default 2.0 and 2.1 land in different cells.
    // A single deeper ray at 4.0 m then decays a guarded cell from 3 to 2
    // (surviving minConfidence=2), while unguarded carving would delete it.
    const depths = [2.0, 2.1, 2.05, 4.0];
    depths.forEach((depthM, i) => {
      actions.setStoredContent(
        `00000${i + 4}.json`,
        JSON.stringify(
          recordDepthSample({
            timestamp: 1500 + i * 100,
            cameraPos: [0, 0, 0],
            cameraRot: [0, 0, 0, 1],
            projectionMatrix: PROJECTION,
            points: [{ screenX: 0.5, screenY: 0.5, depthM }],
          })
        )
      );
    });

    const contributor = createColmapZipContributorFromSessionFolder(session);
    const files = new Map<string, string>();
    await contributor.contribute(async (relativePath, blob) => {
      files.set(`${contributor.subdir}/${relativePath}`, await blob.text());
    });

    const pointLines = files
      .get('sparse/0/points3D.txt')!
      .split('\n')
      .filter((l) => l && !l.startsWith('#'));
    expect(pointLines).toHaveLength(1);
  });

  // Why this test matters: deriving sparse/ is best-effort; if listing
  // actions/ or building the model throws, the contributor must log and emit
  // 0 files instead of rejecting and failing the entire zip completion.
  it('catches errors during sparse/ derivation and contributes 0 files', async () => {
    const brokenActions = {
      entries: () => ({
        [Symbol.asyncIterator]: () => ({
          next: () => Promise.reject(new Error('I/O error listing actions')),
        }),
      }),
    } as unknown as FileSystemDirectoryHandle;
    const session = {
      getDirectoryHandle: vi.fn(() => Promise.resolve(brokenActions)),
    } as unknown as FileSystemDirectoryHandle;

    const contributor = createColmapZipContributorFromSessionFolder(session);
    const files = new Map<string, Blob>();
    const count = await contributor.contribute((path, blob) => {
      files.set(path, blob);
      return Promise.resolve();
    });

    expect(count).toBe(0);
    expect(files.size).toBe(0);
  });
});
