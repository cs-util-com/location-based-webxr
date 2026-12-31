/**
 * What the settings amount to, in one short line each: under every group of
 * the settings page, and under the settings row of the start screen.
 *
 * @see settings-summaries.ts.md
 */
import type { RecordingOptions } from '../state/recording-options';

/** An interval as people say it: "250 ms", "1 s", "1.25 s". */
export function intervalText(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${Number((ms / 1000).toFixed(2))} s`;
}

function sizeText(divisor: number): string {
  if (divisor <= 1) return 'full size';
  return divisor === 2 ? 'half size' : `1/${divisor} size`;
}

const SHOWN = [
  'frameTiles',
  'occupancyCubes',
  'gpsAlignmentMarkers',
  'compassCubes',
  'headingUpMap',
  'statsOverlay',
] as const;

export type SettingsGroupKey =
  | 'photos'
  | 'depth'
  | 'grid'
  | 'qr'
  | 'shown'
  | 'compass'
  | 'relocalization'
  | 'trouble'
  | 'data';

function compassText(debug: RecordingOptions['compassDebug']): string {
  if (debug.experiment) return 'experiment on';
  const stages = [
    ...(debug.coldStartOverride ? ['start'] : []),
    ...(debug.rotationPrior ? ['steady'] : []),
  ];
  if (stages.length === 0) return 'off';
  return stages.length === 2
    ? 'at the start and after it'
    : `${stages[0]} only`;
}

export const GROUP_SUMMARIES: Readonly<
  Record<SettingsGroupKey, (options: RecordingOptions) => string>
> = {
  photos: ({ images }) =>
    images.enabled
      ? `one every ${intervalText(images.intervalMs)}, ${sizeText(images.resolutionDivisor)}`
      : 'off',
  depth: ({ depth }) =>
    depth.enabled
      ? `every ${intervalText(depth.intervalMs)}, ${depth.gridSize} x ${depth.gridSize} points`
      : 'off',
  grid: ({ occupancy }) => `${Math.round(occupancy.cellSizeM * 100)} cm voxels`,
  qr: ({ qr }) => (qr.enabled ? `every ${intervalText(qr.intervalMs)}` : 'off'),
  shown: ({ visualization }) =>
    `${SHOWN.filter((key) => visualization[key]).length} of ${SHOWN.length} on`,
  compass: ({ compassDebug }) => compassText(compassDebug),
  relocalization: ({ arSpaceCorrection, revisitCorrection }) =>
    revisitCorrection.enabled
      ? 'corrects drift on revisits'
      : arSpaceCorrection.applyEnabled
        ? 'corrects AR content'
        : 'off',
  trouble: ({ arCrashIsolation }) =>
    Object.values(arCrashIsolation).every((on) => on)
      ? 'only for a crash at the start of AR'
      : 'changed, for a crash at the start of AR',
  data: () => 'cache, error reports, version',
};

/** The settings row of the start screen: what a recording will hold. */
export function photosSummary(options: RecordingOptions): string {
  const photos = options.images.enabled
    ? `a photo every ${intervalText(options.images.intervalMs)}, ${sizeText(options.images.resolutionDivisor)}`
    : 'photos off';
  return `${photos}, depth ${options.depth.enabled ? 'on' : 'off'}`;
}
