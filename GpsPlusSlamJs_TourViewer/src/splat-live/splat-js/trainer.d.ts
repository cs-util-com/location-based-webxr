/** What the live page uses of the changed trainer (`trainer.js.md`). */

export interface TrainerOptions {
  readonly gpu: unknown;
  /** The length the falling position step is laid out for. */
  readonly maxIters: number;
  readonly camOpt: false;
  readonly expComp: false;
  readonly maxSplats?: number;
  readonly shDeg: number;
  /** Steps on photos of half the width and height; none when absent. */
  readonly halfUntil?: number;
  /** The most a splat's longest axis may be of its shortest; over 1. */
  readonly blobRatio?: number;
  /** The share of the splats that is moved at most each time; 0.05 when
   *  absent. */
  readonly moveCap?: number;
  readonly stepSizes?: {
    readonly until: number;
    readonly scale: readonly [number, number];
    readonly turn: readonly [number, number];
    readonly opacity: readonly [number, number];
  };
}

/** A camera, OpenCV world to camera, in pixels of the photo as trained. */
export interface TrainerCamera {
  readonly R: readonly number[];
  readonly t: readonly number[];
  readonly f: number;
  readonly fy: number;
  readonly cx: number;
  readonly cy: number;
  readonly imgIdx: number;
}

export interface TrainerPhoto {
  readonly tw: number;
  readonly th: number;
  /** One number a pixel: 0 for "no photo here", else opaque RGBA. */
  readonly packed: Uint32Array;
}

export class GSTrainer {
  static create(opts: TrainerOptions): Promise<GSTrainer>;
  iter: number;
  readonly n: number;
  horizon: number;
  pixelsSeen: number;
  lastRefine: number;
  /** The step from which the running averages count; from 0 when absent. */
  adamT0?: number;
  opts: TrainerOptions;
  entriesCap: number;
  excluded: ReadonlySet<number>;
  readonly dilate: number;
  setup(
    model: {
      data: Float32Array;
      n: number;
      /** As `readGaussians` gives them, of the trainer's own colour degree. */
      sh?: Float32Array | null;
    },
    cameras: readonly TrainerCamera[],
    photos: readonly TrainerPhoto[],
    maxWidth: number,
    maxHeight: number,
    sceneRadius: number,
  ): void;
  stepOnce(): void;
  refine(): Promise<{ readonly moved: number; readonly grown: number }>;
  evalCamPsnr(camera: number): Promise<number>;
  readGaussians(): Promise<{
    data: Float32Array;
    n: number;
    sh: Float32Array | null;
    shK: number;
  }>;
  dispose(): void;
}

export function halved(
  packed: Uint32Array,
  width: number,
  height: number,
): Uint32Array;
