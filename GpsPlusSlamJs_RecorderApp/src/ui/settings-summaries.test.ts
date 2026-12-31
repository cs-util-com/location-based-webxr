import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECORDING_OPTIONS,
  type RecordingOptions,
} from '../state/recording-options';
import { GROUP_SUMMARIES, photosSummary } from './settings-summaries';

const base = DEFAULT_RECORDING_OPTIONS;
const withImages = (images: Partial<RecordingOptions['images']>) => ({
  ...base,
  images: { ...base.images, enabled: true, ...images },
});

describe('settings summaries', () => {
  // Why this test matters: the settings row is the only place that says what a
  // recording will hold without opening the settings.
  it.each([
    [{ intervalMs: 250, resolutionDivisor: 2 }, 'every 250 ms, half size'],
    [{ intervalMs: 1000, resolutionDivisor: 1 }, 'every 1 s, full size'],
    [{ intervalMs: 1250, resolutionDivisor: 4 }, 'every 1.25 s, 1/4 size'],
  ])('says photos %o as "%s"', (images, words) => {
    const options = withImages(images);
    expect(photosSummary(options)).toBe(`a photo ${words}, depth on`);
    expect(GROUP_SUMMARIES.photos(options)).toBe(`one ${words}`);
  });

  it('says that photos and depth are off', () => {
    const off = {
      ...base,
      images: { ...base.images, enabled: false },
      depth: { ...base.depth, enabled: false },
    };
    expect(photosSummary(off)).toBe('photos off, depth off');
    expect(GROUP_SUMMARIES.photos(off)).toBe('off');
    expect(GROUP_SUMMARIES.depth(off)).toBe('off');
  });

  // Why this test matters: a closed group shows its line alone, so a changed
  // switch inside must change the line, or it is found by opening every group.
  it('follows the switches of each group', () => {
    const { visualization } = base;
    const before = GROUP_SUMMARIES.shown(base);
    const flipped = {
      ...base,
      visualization: {
        ...visualization,
        compassCubes: !visualization.compassCubes,
      },
    };
    expect(GROUP_SUMMARIES.shown(flipped)).not.toBe(before);

    const compass = (debug: Partial<RecordingOptions['compassDebug']>) =>
      GROUP_SUMMARIES.compass({
        ...base,
        compassDebug: {
          ...base.compassDebug,
          coldStartOverride: false,
          rotationPrior: false,
          experiment: false,
          ...debug,
        },
      });
    expect(compass({})).toBe('off');
    expect(compass({ coldStartOverride: true })).toBe('start only');
    expect(compass({ rotationPrior: true })).toBe('steady only');
    expect(compass({ coldStartOverride: true, rotationPrior: true })).toBe(
      'at the start and after it'
    );
    expect(compass({ experiment: true })).toBe('experiment on');

    const crash = (on: boolean) =>
      GROUP_SUMMARIES.trouble({
        ...base,
        arCrashIsolation: Object.fromEntries(
          Object.keys(base.arCrashIsolation).map((key) => [key, on])
        ) as unknown as RecordingOptions['arCrashIsolation'],
      });
    expect(crash(true)).not.toBe(crash(false));
  });
});
