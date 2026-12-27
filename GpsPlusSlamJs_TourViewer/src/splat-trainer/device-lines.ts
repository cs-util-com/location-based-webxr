/**
 * What the splat trainer's log says about the device it ran on: browser,
 * window, memory, the graphics card's name and limits, and the battery.
 * Whatever the browser hides is left out or said to be unknown; nothing
 * here throws.
 *
 * @see device-lines.ts.md
 */

import type { PerfDevice } from "gps-plus-slam-app-framework/utils/perf-device";

import type { DeviceFacts } from "../checks/device-facts.js";

/** What the lines read of a WebGPU adapter. */
export interface AdapterFacts {
  readonly info?: {
    readonly vendor?: string;
    readonly architecture?: string;
    readonly device?: string;
    readonly description?: string;
  };
  /** `GPUSupportedLimits`, read by name. */
  readonly limits?: object;
  readonly features?: { has(name: string): boolean };
}

/** The limits a training run can hit, by their WebGPU names. */
const LIMITS = [
  "maxBufferSize",
  "maxStorageBufferBindingSize",
  "maxStorageBuffersPerShaderStage",
  "maxComputeWorkgroupStorageSize",
  "maxComputeInvocationsPerWorkgroup",
] as const;
const FEATURES = ["subgroups", "timestamp-query", "shader-f16"] as const;

/** The browser's version, the device's model and the build of the page. */
export function browserLine(f: DeviceFacts): string {
  return `browser: ${Object.entries(f)
    .map(([k, v]) => `${k} ${v.trim() === "" ? "unknown" : v}`)
    .join("; ")}`;
}

export function windowLine(
  d: Pick<
    PerfDevice,
    "devicePixelRatio" | "screenCss" | "hardwareConcurrency" | "deviceMemoryGb"
  >,
  inner: { readonly width: number; readonly height: number },
): string {
  const size = (s: { width: number; height: number } | null): string =>
    s === null ? "unknown" : `${String(s.width)} x ${String(s.height)}`;
  return `window ${size(inner)}, screen ${size(d.screenCss)}, pixel ratio ${String(d.devicePixelRatio)}, memory ${d.deviceMemoryGb === null ? "unknown" : `${String(d.deviceMemoryGb)} GB`}, cores ${String(d.hardwareConcurrency ?? "unknown")}`;
}

/** The graphics card's names and limits. `renderer` is the name WebGL
 *  gives it, which is often the more exact one. */
export function graphicsLines(
  adapter: AdapterFacts | null,
  renderer: string | null,
): string[] {
  const i = adapter?.info ?? {};
  const names = [i.vendor, i.architecture, i.device, i.description].filter(
    (n): n is string => typeof n === "string" && n !== "",
  );
  const webgpu =
    adapter === null
      ? "no WebGPU adapter"
      : `WebGPU ${names.length === 0 ? "names nothing" : names.join(" ")}`;
  const name = `graphics card: ${webgpu}; WebGL ${renderer ?? "names nothing"}`;
  if (adapter === null) return [name];
  const known = (adapter.limits ?? {}) as Readonly<Record<string, unknown>>;
  const limits = LIMITS.map((k) => {
    const v = known[k];
    return `${k} ${typeof v === "number" ? String(v) : "unknown"}`;
  });
  const has = FEATURES.filter((f) => adapter.features?.has(f) === true);
  return [
    name,
    `graphics card limits: ${limits.join(", ")}; features: ${has.length === 0 ? "none of those asked for" : has.join(", ")}`,
  ];
}

/** The parts of `navigator.getBattery()`'s answer the log reads. */
export interface BatteryFacts {
  /** 0 to 1. */
  readonly level: number;
  readonly charging: boolean;
}

/** "battery 83 %, not charging", or null where the browser does not say. */
export async function batteryText(
  read: (() => Promise<BatteryFacts>) | undefined,
): Promise<string | null> {
  if (read === undefined) return null;
  try {
    const b = await read();
    return Number.isFinite(b.level)
      ? `battery ${String(Math.round(b.level * 100))} %, ${b.charging ? "charging" : "not charging"}`
      : null;
  } catch {
    return null;
  }
}
