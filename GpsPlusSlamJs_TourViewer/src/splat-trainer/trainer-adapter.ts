/**
 * The seam between the splat trainer page and whatever trains a stretch:
 * the page asks a {@link TrainerAdapter} to probe the graphics card, to
 * train one stretch (reporting progress and preview pictures while it
 * runs, stoppable through an AbortSignal) and to judge the result. The
 * GPU trainer (`gpu-trainer.ts`) implements it and is the page's
 * default; the scripted practice trainer (`fake-trainer.ts`) runs only on
 * request.
 *
 * @see trainer-adapter.ts.md
 */

import type {
  PhotoPosesLens,
  PhotoPosesReport,
} from "gps-plus-slam-app-framework/ar/photo-poses";

import type { SplatInputs } from "./recording-reader.js";
import type { AdapterLimits } from "./training-budget.js";
import type { PlannedWindow } from "./window-plan.js";

/** What the probe found. `integrated` trains, but slowly. `limits` are
 *  the adapter's memory limits, when it reports them. `no-webgpu` is a
 *  browser without WebGPU, `no-adapter` one that has it but gives the page
 *  no graphics card; `detail` says why, in a sentence for the visitor. */
export type GpuProbe =
  | { readonly kind: "ready"; readonly limits?: AdapterLimits }
  | { readonly kind: "integrated"; readonly limits?: AdapterLimits }
  | { readonly kind: "no-webgpu" }
  | { readonly kind: "no-adapter"; readonly detail: string };

/** The two versions of a stretch: the first, which the run makes, and the
 *  sharper one the person may ask for afterwards. */
export type VersionName = "first" | "sharper";

export interface TrainRequest {
  readonly window: PlannedWindow;
  /** 1 for the first try; every further one adds one. */
  readonly attempt: number;
  /** How much more time than a first try this attempt gets (2 = twice). */
  readonly timeScale: number;
  /** The second try of a piece that failed: half the memory for the photos,
   *  half the splats, fewer photos (`sharper-settings.ts`). */
  readonly lessMemory?: true;
  /** Which version of the stretch this run makes. */
  readonly version: VersionName;
  /** How many times the first version's steps this run trains: 1 for the
   *  first version itself. */
  readonly stepGain: number;
  /** How long this run should take by what was measured on this device,
   *  seconds; null or absent when nothing was. */
  readonly expectedS?: number | null;
  readonly inputs: SplatInputs;
  /** The recording file the inputs were read from (its photos). */
  readonly recording: Blob;
}

/**
 * What a training stretch is doing: loading the trainer (the library and
 * the stretch's photos), lining up the photos (correcting where they were
 * taken, in a sharper version that asks for it), preparing the graphics card
 * (photos and seeds uploaded), training, or checking the result (scoring and
 * exporting).
 */
export type TrainStage =
  "loading" | "lining-up" | "preparing" | "training" | "checking";

/** The part of a run's bar that lining up the photos takes, where it is done.
 *  PROVISIONAL: a guess at its part of the time, which differs by device. */
export const LINE_UP_SHARE = 0.2;

export interface TrainProgress {
  readonly stage: TrainStage;
  /** 0 to 1. */
  readonly fraction: number;
  /** Seconds this stretch still needs, or null while not yet measured. */
  readonly secondsLeft: number | null;
  /** Seconds between preview pictures while it trains, or null when
   *  there are none. */
  readonly previewEveryS: number | null;
}

/**
 * Something a training run did, for the run's log. Sent as it happens, so
 * that the log of a tab that dies holds everything up to that moment.
 */
export type RunNote =
  /** The stretch's photos were read from the recording. */
  | { readonly kind: "photos-read"; readonly seconds: number }
  /** The card cannot hold every photo even at its smallest: this many are
   *  taken instead, spread evenly. */
  | {
      readonly kind: "fewer-photos";
      readonly train: number;
      readonly heldOut: number;
    }
  /** The photos were lined up, or not, and the recorded positions stay. */
  | LinedUpNote
  /** The corrected positions of the photos are let go of again, in the
   *  trainer's worker: it trains on the recorded ones from the start. */
  | { readonly kind: "positions-dropped"; readonly reason: string }
  /** The trainer library was loaded. */
  | { readonly kind: "library"; readonly seconds: number }
  /** The starting points were made from depth readings and background. */
  | { readonly kind: "seeds"; readonly seconds: number; readonly count: number }
  /** The graphics card holds the photos, at this size (null: unknown), and
   *  the first splats, this many (null: unknown); training starts. */
  | {
      readonly kind: "prepared";
      readonly seconds: number;
      readonly photo: {
        readonly width: number;
        readonly height: number;
      } | null;
      readonly splats: number | null;
    }
  /** The steps done so far, and once more when the training ended. */
  | StepsNote
  | (Omit<StepsNote, "kind"> & {
      readonly kind: "trained";
      readonly seconds: number;
    })
  /** The first error the graphics card reported to nobody in particular
   *  (out of memory, a refused command). The training goes on. */
  | { readonly kind: "gpu-error"; readonly reason: string }
  /** Why the graphics card was lost, in the library's words. */
  | { readonly kind: "gpu-lost"; readonly reason: string };

export interface LinedUpNote {
  readonly kind: "lined-up";
  /** Whether the stretch trains on corrected positions. */
  readonly used: boolean;
  /** Why it does not; null when it does. */
  readonly why: string | null;
  readonly seconds: number;
  readonly photos: number;
  /** Photos moved along with their neighbours only, held-out ones included. */
  readonly carried: number;
  /** Held-out photos that left the check for that. */
  readonly heldOutLeft: number;
  /** Null when there was no result to judge. */
  readonly report: PhotoPosesReport | null;
  /** The solved lens; null when the recorded one stays. */
  readonly lens: PhotoPosesLens | null;
}

/** What is told of a stretch of `photos` photos that trains on the recorded
 *  positions after all. */
export const notLinedUp = (
  photos: number,
  why: string,
  report: LinedUpNote["report"] = null,
): { readonly said: Omit<LinedUpNote, "kind" | "seconds"> } => ({
  said: {
    used: false,
    why,
    photos,
    carried: 0,
    heldOutLeft: 0,
    report,
    lens: null,
  },
});

interface StepsNote {
  readonly kind: "steps";
  readonly done: number;
  readonly planned: number;
  readonly splats: number | null;
}

interface TrainEvents {
  onProgress(progress: TrainProgress): void;
  /** A newer look of the stretch, drawn to be shown as it is. */
  onPreview(picture: CanvasImageSource): void;
  /** Something the run did, for its log. */
  onNote?(note: RunNote): void;
}

/**
 * How a training run ended. `failed` is a trainer that threw; `cancelled`
 * is the page's own stop and is never judged.
 */
export type TrainOutcome =
  "finished" | "deadline" | "gpu-lost" | "failed" | "cancelled";

/** The measurements a judge reads; null when the run produced none. */
export interface WindowMetrics {
  /** Positions used for this result, when reported by the trainer. */
  readonly positions?: "recorded" | "corrected";
  /** Sharpness at the training photos, dB. */
  readonly atCameraDb: number;
  /** Sharpness at the photos held out of training, dB, or null. */
  readonly heldOutDb: number | null;
  readonly photosUsed: number;
}

/** Where a run's seconds went. */
export interface TrainTiming {
  /** The training steps alone, for all the steps that were planned: a run
   *  cut off by its time limit is scaled up to them. */
  readonly stepsS: number;
  /** Everything else: loading, preparing, checking. */
  readonly otherS: number;
}

export interface WindowTrainResult {
  readonly outcome: TrainOutcome;
  readonly metrics: WindowMetrics | null;
  /** Wall time the run took, seconds. */
  readonly trainingS: number;
  /** Where the seconds went; absent when it was not measured. */
  readonly timing?: TrainTiming;
  /** The trained splat, or null when there is none (practice, failure). */
  readonly ply: Blob | null;
  /** Why a `failed` run failed, in words; absent otherwise. */
  readonly detail?: string;
  /** False when training again cannot fix what made it fail (a library
   *  that will not download, a photo that will not read, a stretch too
   *  large for the card); absent when it might. */
  readonly retryHelps?: false;
  /** The graphics card, the library or an error said that memory ran
   *  out. Absent when nothing said so, which proves nothing. */
  readonly memoryRanOut?: true;
}

export type Verdict = "good" | "weak" | "poor";

export interface WindowJudgement {
  readonly verdict: Verdict;
  /** Short reasons, shown as tags on the print. Empty for a good one. */
  readonly reasons: readonly string[];
  /** One sentence for the print's caption. */
  readonly say: string;
  /** False when "train again" cannot help, so the page does not offer it. */
  readonly retryHelps?: false;
}

/** How the card, its driver and the browser say that memory ran out:
 *  "out of memory", `GPUOutOfMemoryError`, `VK_ERROR_OUT_OF_DEVICE_MEMORY`,
 *  `E_OUTOFMEMORY`, "Array buffer allocation failed",
 *  "The ImageBitmap could not be allocated". */
const OUT_OF_MEMORY =
  /out[ _-]?of[ _-]?(?:\w+[ _-])?memory|allocation failed|could not be allocated/i;

/** True when `text` says that memory ran out, the card's or the page's. */
export const saysMemoryRanOut = (text: string): boolean =>
  OUT_OF_MEMORY.test(text);

/** The judgement of a run that came to nothing because memory ran out, the
 *  card's or the page's: what helps is the same, and a phone shares one
 *  memory between them. No limit a browser reports foretells it. */
export const MEMORY_RAN_OUT: WindowJudgement = Object.freeze({
  verdict: "poor",
  reasons: ["memory ran out"],
  say: "This device ran out of memory. Closing other apps and tabs frees some.",
});

/**
 * The judgement of a run that failed: poor, saying why when the run said
 * so, and passing on that a second try cannot help.
 */
export function failedJudgement(
  result: Pick<WindowTrainResult, "detail" | "retryHelps" | "memoryRanOut">,
): WindowJudgement {
  if (result.memoryRanOut === true) return MEMORY_RAN_OUT;
  const detail = result.detail?.trim() ?? "";
  return {
    verdict: "poor",
    reasons: ["the trainer stopped"],
    say:
      detail === ""
        ? "Training stopped with an error."
        : `Training stopped: ${detail}`,
    ...(result.retryHelps === false ? { retryHelps: false as const } : {}),
  };
}

export interface TrainerAdapter {
  /** `practice` is the scripted stand-in; the page says so visibly.
   *  `gpu` trains for real (`gpu-trainer.ts`). */
  readonly kind: "practice" | "gpu";
  probe(): Promise<GpuProbe>;
  /** Resolves with outcome `cancelled` (never rejects) when aborted. */
  trainWindow(
    request: TrainRequest,
    events: TrainEvents,
    signal: AbortSignal,
  ): Promise<WindowTrainResult>;
  judge(request: TrainRequest, result: WindowTrainResult): WindowJudgement;
}

/** The parts of `navigator.gpu` and its adapter the probe reads. */
export interface GpuLike {
  requestAdapter(options?: {
    powerPreference?: "high-performance" | "low-power";
  }): Promise<GpuAdapterLike | null>;
}

export interface GpuAdapterLike {
  readonly isFallbackAdapter?: boolean;
  readonly limits?: Partial<AdapterLimits>;
  readonly info?: {
    readonly vendor?: string;
    readonly architecture?: string;
    readonly description?: string;
    readonly isFallbackAdapter?: boolean;
  };
}

const BUILT_IN = /\b(integrated|uhd|iris)\b/i;
/** Intel's graphics-card families (Arc: Xe-HPG, Xe2-HPG); every other
 *  Intel architecture is built into the processor. */
const INTEL_CARD = /\bxe\d*-hpg\b/i;

/**
 * Asks the browser for its fastest graphics adapter. No WebGPU, a refused
 * request, no adapter or a software fallback adapter all mean the page
 * cannot train; an Intel adapter that is not one of Intel's graphics
 * cards, or one that describes itself as built-in graphics, trains slowly
 * (`adapter.info` may say too little to be sure, so the page words this
 * as likely, not certain). Passes on the adapter's memory limits when
 * both are positive numbers. Never throws.
 */
export async function probeWebGpu(
  gpu: GpuLike | undefined | null,
): Promise<GpuProbe> {
  if (
    gpu === undefined ||
    gpu === null ||
    typeof gpu.requestAdapter !== "function"
  ) {
    return { kind: "no-webgpu" };
  }
  let adapter: GpuAdapterLike | null;
  try {
    adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
  } catch {
    return {
      kind: "no-adapter",
      detail: "The browser refused to give it one.",
    };
  }
  if (adapter === null || typeof adapter !== "object") {
    return { kind: "no-adapter", detail: "The browser offers none." };
  }
  if (
    adapter.isFallbackAdapter === true ||
    adapter.info?.isFallbackAdapter === true
  ) {
    return {
      kind: "no-adapter",
      detail:
        "The browser offers only one computed in software, which is far too slow for this.",
    };
  }
  const info = adapter.info ?? {};
  const vendor = String(info.vendor ?? "").toLowerCase();
  const text = `${info.architecture ?? ""} ${info.description ?? ""}`;
  const intelBuiltIn =
    vendor === "intel" && !INTEL_CARD.test(String(info.architecture ?? ""));
  const kind =
    intelBuiltIn || BUILT_IN.test(text) ? "integrated" : ("ready" as const);
  const limits = limitsOf(adapter);
  return limits === null ? { kind } : { kind, limits };
}

/** The adapter's two memory limits, or null unless both are positive. */
function limitsOf(adapter: GpuAdapterLike): AdapterLimits | null {
  const l = adapter.limits;
  const binding = Number(l?.maxStorageBufferBindingSize);
  const buffer = Number(l?.maxBufferSize);
  return [binding, buffer].every((v) => Number.isFinite(v) && v > 0)
    ? { maxStorageBufferBindingSize: binding, maxBufferSize: buffer }
    : null;
}
