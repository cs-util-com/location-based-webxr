/**
 * The synthetic sweep of the EXPERIMENTAL burst photo merge. The fast form
 * (always run) checks the verdicts of the findings doc
 * (`GpsPlusSlamJs_AppFramework/docs/2026-12-06-0711-experimental-burst-photo-merge-findings.md`) at a few points;
 * the full form measures every axis around the baseline over three seeds
 * and writes the numbers the findings doc quotes:
 *
 *   SWEEP=1 SWEEP_OUT=<file> pnpm run test:unit src/ar/experimental-burst-photo/burst-sweep.test.ts
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import {
  runBurstExperiment,
  type BurstExperimentConfig,
  type BurstExperimentResult,
} from './burst-synthetic.js';

const BASELINE: BurstExperimentConfig = {
  frames: 8,
  spreadPx: 2,
  blurPx: 1,
  noiseSigma: 3,
  poseErrorPx: 1,
  opticalSigma: 0.5,
  keepFraction: 0.5,
  registration: 'pose-seeded',
  pixfrac: 0.7,
  sharpenAmount: 0,
};

interface Row {
  readonly axis: string;
  readonly value: string;
  readonly first: number;
  readonly single: number;
  readonly merged1x: number;
  readonly bicubic2x: number;
  readonly drizzle2x: number;
  readonly ssimSingle: number;
  readonly ssimMerged1x: number;
  readonly ssimBicubic2x: number;
  readonly ssimDrizzle2x: number;
  readonly registrationErrorPx: number;
  readonly cornerErrorPx: number;
  readonly kept: number;
  readonly mergeMs: number;
}

function averaged(
  axis: string,
  value: string,
  config: BurstExperimentConfig,
  seeds: readonly number[]
): Row {
  const runs: BurstExperimentResult[] = seeds.map((seed) =>
    runBurstExperiment({ ...BASELINE, ...config, seed })
  );
  const mean = (f: (r: BurstExperimentResult) => number) =>
    runs.reduce((s, r) => s + f(r), 0) / runs.length;
  return {
    axis,
    value,
    first: mean((r) => r.first.psnr),
    single: mean((r) => r.single.psnr),
    merged1x: mean((r) => r.merged1x.psnr),
    bicubic2x: mean((r) => r.bicubic2x.psnr),
    drizzle2x: mean((r) => r.drizzle2x.psnr),
    ssimSingle: mean((r) => r.single.ssim),
    ssimMerged1x: mean((r) => r.merged1x.ssim),
    ssimBicubic2x: mean((r) => r.bicubic2x.ssim),
    ssimDrizzle2x: mean((r) => r.drizzle2x.ssim),
    registrationErrorPx: mean((r) => r.registrationErrorPx),
    cornerErrorPx: mean((r) => r.cornerErrorPx),
    kept: mean((r) => r.kept),
    mergeMs: mean((r) => r.mergeMs1x + r.mergeMs2x),
  };
}

describe('the burst sweep verdicts (fast form)', () => {
  // Why this test matters: the headline of the findings doc. At the
  // baseline the merge at 1x must beat the sharpest single frame on PSNR
  // and SSIM; if a change to the pipeline loses that, the doc is wrong.
  it('beats the sharpest single frame at the baseline', () => {
    const row = averaged('baseline', '', {}, [1]);
    expect(row.merged1x - row.single).toBeGreaterThan(1.5);
    expect(row.ssimMerged1x).toBeGreaterThan(row.ssimSingle);
  });

  // Why this test matters: the first reversal the doc names. Without noise
  // there is nothing to average away, and the resampling of the merge
  // costs more than it gains.
  it('loses to the single frame when there is no noise', () => {
    const row = averaged('noiseSigma', '0', { noiseSigma: 0 }, [1]);
    expect(row.merged1x).toBeLessThan(row.single);
  });

  // Why this test matters: the second reversal. The pose alone places
  // frames to a fraction of a pixel only if it is that good; at half a
  // pixel of error the merge is worse than one frame, so the image stage
  // is required.
  it('needs the image stage: the pose alone at half a pixel of error loses', () => {
    const row = averaged(
      'pose-only',
      '0.5',
      { registration: 'pose-only', poseErrorPx: 0.5 },
      [1]
    );
    expect(row.merged1x).toBeLessThan(row.single - 3);
  });

  // Why this test matters: the verdict that decides the pose-seeded merge
  // at real crop sizes. The seed's roll is never refined, and the loss
  // follows the corner error (roll times corner radius), whatever the
  // frame size. 8 mrad at 128 px gives 0.72 px RMS at the corners
  // nominally (0.89 px measured at seed 1, the error 4 mrad gives at
  // 256 px), and must turn the 1x merge into a loss (measured: 2.5 dB
  // below the single frame); if it does not, the doc's reversal is wrong. The precondition on the corner error guards
  // against a change in the random stream that re-rolls the draw.
  it('loses to the single frame when seed roll error moves the corners', () => {
    const row = averaged(
      'seedRollErrorRad (128 px)',
      '0.008',
      { width: 128, height: 128, seedRollErrorRad: 0.008 },
      [1]
    );
    expect(row.cornerErrorPx).toBeGreaterThan(0.6);
    expect(row.merged1x).toBeLessThan(row.single);
  });

  // Why this test matters: the super-resolution verdict depends on the
  // burst size. Sixteen frames must beat the bicubic upscale of the best
  // frame at 2x; four kept frames must not (holes and uneven cover).
  it('gains detail at 2x with 16 frames but not with 4 kept', () => {
    const many = averaged('frames', '16', { frames: 16 }, [1]);
    expect(many.drizzle2x).toBeGreaterThan(many.bicubic2x);
    expect(many.ssimDrizzle2x).toBeGreaterThan(many.ssimBicubic2x);
    const few = averaged('frames', '8', {}, [1]);
    expect(few.drizzle2x).toBeLessThan(few.bicubic2x);
  });
});

const SWEEP = process.env['SWEEP'] === '1';

/** Seed roll error sigmas (rad) swept at each frame size. */
const ROLL_ERRORS = [0, 0.00025, 0.0005, 0.001, 0.002];

describe.skipIf(!SWEEP)('the full burst sweep (SWEEP=1)', () => {
  it('measures every axis around the baseline', () => {
    const seeds = [1, 2, 3];
    const axes: ReadonlyArray<
      readonly [string, ReadonlyArray<readonly [string, BurstExperimentConfig]>]
    > = [
      ['baseline', [['', {}]]],
      ['frames', [2, 4, 8, 16].map((v) => [String(v), { frames: v }] as const)],
      [
        'spreadPx',
        [0, 0.5, 2, 8].map((v) => [String(v), { spreadPx: v }] as const),
      ],
      ['blurPx', [0, 1, 2, 4].map((v) => [String(v), { blurPx: v }] as const)],
      [
        'noiseSigma',
        [0, 1, 1.5, 2, 5, 10].map(
          (v) => [String(v), { noiseSigma: v }] as const
        ),
      ],
      [
        'poseErrorPx (pose-seeded)',
        [0, 0.5, 2, 8].map((v) => [String(v), { poseErrorPx: v }] as const),
      ],
      [
        'poseErrorPx (pose-only)',
        [0, 0.1, 0.25, 0.5, 2].map(
          (v) =>
            [String(v), { poseErrorPx: v, registration: 'pose-only' }] as const
        ),
      ],
      ['registration', [['image-only', { registration: 'image-only' }]]],
      // The roll reversal at 512 px against the noise it trades with.
      ...[2, 5].map(
        (sigma) =>
          [
            `seedRollErrorRad (512 px, noise sigma ${sigma})`,
            [0, 0.001, 0.002].map(
              (v) =>
                [
                  String(v),
                  {
                    width: 512,
                    height: 512,
                    noiseSigma: sigma,
                    seedRollErrorRad: v,
                  },
                ] as const
            ),
          ] as const
      ),
      // Frame size times seed roll error: roll is never refined and moves
      // a pixel in proportion to its radius.
      ...[96, 256, 512].map(
        (size) =>
          [
            `seedRollErrorRad (${size} px)`,
            ROLL_ERRORS.map(
              (v) =>
                [
                  String(v),
                  { width: size, height: size, seedRollErrorRad: v },
                ] as const
            ),
          ] as const
      ),
      [
        'opticalSigma',
        [0, 0.25, 0.5, 0.8].map(
          (v) => [String(v), { opticalSigma: v }] as const
        ),
      ],
      [
        'keepFraction',
        [0.25, 0.5, 1].map((v) => [String(v), { keepFraction: v }] as const),
      ],
      [
        'pixfrac',
        [0.4, 0.7, 1].map((v) => [String(v), { pixfrac: v }] as const),
      ],
      [
        'sharpenAmount',
        [0.5, 1].map((v) => [String(v), { sharpenAmount: v }] as const),
      ],
    ];
    const rows: Row[] = [];
    for (const [axis, values] of axes) {
      for (const [value, config] of values)
        rows.push(averaged(axis, value, config, seeds));
    }
    writeFileSync(
      process.env['SWEEP_OUT'] ?? 'burst-sweep.json',
      JSON.stringify(rows, null, 1)
    );
    expect(rows.length).toBeGreaterThan(30);
  }, 3_600_000);
});
