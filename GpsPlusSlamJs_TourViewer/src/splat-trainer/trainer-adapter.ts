/**
 * What the splat page asks of the graphics card before a run, and the words
 * and names a run's end is told in: whether the browser gives the page a card
 * and with how much memory, how an error says that memory ran out, and the
 * verdicts.
 *
 * @see trainer-adapter.ts.md
 */

import type { AdapterLimits } from "./training-budget.js";

/** What the probe found. `integrated` trains, but slowly. `limits` are
 *  the adapter's memory limits, when it reports them. `no-webgpu` is a
 *  browser without WebGPU, `no-adapter` one that has it but gives the page
 *  no graphics card; `detail` says why, in a sentence for the visitor. */
export type GpuProbe =
  | { readonly kind: "ready"; readonly limits?: AdapterLimits }
  | { readonly kind: "integrated"; readonly limits?: AdapterLimits }
  | { readonly kind: "no-webgpu" }
  | { readonly kind: "no-adapter"; readonly detail: string };

/** The two versions of a stretch that earlier files tell apart: the first, and
 *  a sharper one trained from the start again with more steps. */
export type VersionName = "first" | "sharper";

/** Which photo positions a splat was trained on. */
export type TrainedPositions = "recorded" | "corrected";

export type Verdict = "good" | "weak" | "poor";

/** How the card, its driver and the browser say that memory ran out:
 *  "out of memory", `GPUOutOfMemoryError`, `VK_ERROR_OUT_OF_DEVICE_MEMORY`,
 *  `E_OUTOFMEMORY`, "Array buffer allocation failed",
 *  "The ImageBitmap could not be allocated". */
const OUT_OF_MEMORY =
  /out[ _-]?of[ _-]?(?:\w+[ _-])?memory|allocation failed|could not be allocated/i;

/** True when `text` says that memory ran out, the card's or the page's. */
export const saysMemoryRanOut = (text: string): boolean =>
  OUT_OF_MEMORY.test(text);

/** What is said of a run that ended because memory ran out, the card's or the
 *  page's: what helps is the same, and a phone shares one memory between them.
 *  No limit a browser reports foretells it. */
export const MEMORY_RAN_OUT =
  "This device ran out of memory. Closing other apps and tabs frees some.";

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
