/**
 * The recorder's splat mode, `?for=splat` in the page URL: the switch, and
 * the recording options in force while it is on.
 *
 * @see splat-scan-options.ts.md
 */
import type { MandatoryPermission } from 'gps-plus-slam-app-framework/sensors/permission-checker';
import {
  DEFAULT_RECORDING_OPTIONS,
  SPLAT_CAPTURE_IMAGE_PRESET,
  type RecordingOptions,
} from './recording-options';

/** The scenario every scan for a splat is recorded under. */
export const SPLAT_SCAN_SCENARIO = 'Splat scans';

/**
 * What a scan for a splat cannot do without. The location is asked for and
 * recorded when it is there, but a splat is made without it.
 */
export const SPLAT_SCAN_PERMISSIONS: readonly MandatoryPermission[] = [
  'webxr',
  'camera',
  'fileSystem',
];

/** True when the page was opened to scan for a splat. */
export function splatScanFromSearch(search: string): boolean {
  const value = new URLSearchParams(search).get('for');
  return value?.trim().toLowerCase() === 'splat';
}

/**
 * The options of a scan for a splat: the defaults, with the photos the
 * trainer needs, nothing drawn into the room but the mesh as lines, and the
 * trials off. Of the user's `own` options only the crash workaround counts:
 * it is about the phone, not about the recording. Its switch for depth stays
 * on, because there is no splat without depth.
 *
 * Every switch the scan depends on is named, also where it equals today's
 * default, so that a new default of the recorder cannot change a scan.
 */
export function splatScanOptions(own: RecordingOptions): RecordingOptions {
  const options = structuredClone(DEFAULT_RECORDING_OPTIONS);
  Object.assign(options.images, SPLAT_CAPTURE_IMAGE_PRESET, { enabled: true });
  options.images.motionFilter.enabled = true;
  options.images.qualityFilter.enabled = true;
  Object.assign(options.depth, { enabled: true, rgb: true });
  Object.assign(options.occupancy, {
    persistentOcclusion: true,
    liveOcclusion: false,
    occluderMeshMode: 'smooth',
    occluderDebugStyle: 'wireframe',
  } satisfies Partial<RecordingOptions['occupancy']>);
  Object.assign(options.visualization, {
    frameTiles: false,
    occupancyCubes: false,
    gpsAlignmentMarkers: false,
    compassCubes: false,
    statsOverlay: false,
  } satisfies Partial<RecordingOptions['visualization']>);
  options.qr.enabled = false;
  options.revisitCorrection.enabled = false;
  options.arSpaceCorrection.applyEnabled = true;
  options.arCrashIsolation = structuredClone(own.arCrashIsolation);
  options.arCrashIsolation.enableDepthSensingFeature = true;
  return options;
}
