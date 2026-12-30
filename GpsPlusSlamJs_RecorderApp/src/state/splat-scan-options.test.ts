/**
 * Why these tests matter: a scan for a splat must give the same recording on
 * every phone, whatever its user has set in the normal recorder, and must
 * leave those settings alone. A group that kept a user's value would make
 * splats fail in a way nobody can see from the outside.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_RECORDING_OPTIONS } from './recording-options';
import { splatScanFromSearch, splatScanOptions } from './splat-scan-options';

describe('splatScanFromSearch', () => {
  // Why: the mode is a link's, so its spelling is the whole contract.
  it.each(['?for=splat', '?for=SPLAT', '?for=%20splat', '?debug=1&for=splat'])(
    'is on for %s',
    (search) => {
      expect(splatScanFromSearch(search)).toBe(true);
    }
  );

  // Why: any other value must give the normal recorder, not half a mode.
  it.each([
    '',
    '?for',
    '?for=',
    '?for=1',
    '?for=mesh',
    '?splat=1',
    '?For=splat',
  ])('is off for "%s"', (search) => {
    expect(splatScanFromSearch(search)).toBe(false);
  });
});

describe('splatScanOptions', () => {
  /** A user who changed every group. */
  const own = () => {
    const o = structuredClone(DEFAULT_RECORDING_OPTIONS);
    o.depth = { enabled: false, intervalMs: 3000, gridSize: 8, rgb: false };
    o.images.enabled = false;
    o.images.intervalMs = 9000;
    o.images.motionFilter.enabled = false;
    o.images.qualityFilter.enabled = false;
    o.occupancy.cellSizeM = 0.05;
    o.occupancy.persistentOcclusion = false;
    o.frameTileDisplay.maxTiles = 7;
    o.visualization.statsOverlay = true;
    o.qr.enabled = true;
    o.compassDebug.experiment = true;
    o.arSpaceCorrection.applyEnabled = false;
    o.revisitCorrection.enabled = true;
    o.arCrashIsolation.applyChromiumProjectionLayerWorkaround =
      !o.arCrashIsolation.applyChromiumProjectionLayerWorkaround;
    return o;
  };

  // Why: named one by one, so a changed default of the normal recorder that
  // would change the scan is seen here.
  it('sets every group, whatever the user has set', () => {
    const mine = own();
    const o = splatScanOptions(mine);
    expect(o.images).toMatchObject({
      enabled: true,
      intervalMs: 250,
      resolutionDivisor: 3,
      quality: 0.7,
      motionFilter: DEFAULT_RECORDING_OPTIONS.images.motionFilter,
      qualityFilter: DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
    });
    expect(o.images.motionFilter.enabled).toBe(true);
    expect(o.images.qualityFilter.enabled).toBe(true);
    expect(o.depth).toEqual({
      enabled: true,
      intervalMs: 200,
      gridSize: 24,
      rgb: true,
    });
    expect(o.occupancy).toMatchObject({
      cellSizeM: 0.16,
      minConfidence: 2,
      occluderRadiusM: 25,
      persistentOcclusion: true,
      liveOcclusion: false,
      occluderMeshMode: 'smooth',
      occluderDebugStyle: 'wireframe',
    });
    expect(o.visualization).toMatchObject({
      frameTiles: false,
      occupancyCubes: false,
      gpsAlignmentMarkers: false,
      compassCubes: false,
      statsOverlay: false,
    });
    expect(o.qr.enabled).toBe(false);
    expect(o.revisitCorrection.enabled).toBe(false);
    expect(o.arSpaceCorrection.applyEnabled).toBe(true);
    expect(o.compassDebug).toEqual(DEFAULT_RECORDING_OPTIONS.compassDebug);
    expect(o.frameTileDisplay).toEqual(
      DEFAULT_RECORDING_OPTIONS.frameTileDisplay
    );
    expect(Object.keys(o).sort()).toEqual(
      Object.keys(DEFAULT_RECORDING_OPTIONS).sort()
    );
  });

  // Why: this one group is about the phone, not the recording. Without it a
  // phone that crashes on AR start would crash in this mode only.
  it("takes over the user's crash workaround", () => {
    const mine = own();
    expect(splatScanOptions(mine).arCrashIsolation).toEqual(
      mine.arCrashIsolation
    );
    // Switched off once for a trial, every scan would end without depth.
    mine.arCrashIsolation.enableDepthSensingFeature = false;
    expect(
      splatScanOptions(mine).arCrashIsolation.enableDepthSensingFeature
    ).toBe(true);
  });

  // Why: both objects are shared; a write into either would leak the mode
  // into the normal recorder.
  it('shares no object with the defaults or with the user options', () => {
    const mine = own();
    const before = structuredClone(mine);
    const defaults = structuredClone(DEFAULT_RECORDING_OPTIONS);
    const o = splatScanOptions(mine);
    o.images.motionFilter.enabled = false;
    o.visualization.frameTiles = true;
    o.arCrashIsolation.applyChromiumProjectionLayerWorkaround =
      !o.arCrashIsolation.applyChromiumProjectionLayerWorkaround;
    expect(mine).toEqual(before);
    expect(DEFAULT_RECORDING_OPTIONS).toEqual(defaults);
  });
});
