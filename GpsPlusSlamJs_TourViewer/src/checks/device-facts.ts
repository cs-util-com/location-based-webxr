/**
 * The phone and the browser a check ran on, for its results file.
 *
 * Sidecar: `device-facts.ts.md`.
 */

import { getBuildInfo } from "gps-plus-slam-app-framework/utils/build-info";

export type DeviceFacts = Readonly<Record<string, string>>;

interface BrandedNavigator {
  readonly userAgentData?: {
    getHighEntropyValues(hints: string[]): Promise<{
      model?: string;
      platform?: string;
      platformVersion?: string;
      fullVersionList?: { brand: string; version: string }[];
    }>;
  };
}

export async function deviceFacts(): Promise<DeviceFacts> {
  const { commitHash, buildTime } = getBuildInfo();
  const facts = {
    userAgent: navigator.userAgent,
    commit: commitHash ?? "unknown",
    built: buildTime ?? "unknown",
  };
  const known = await (navigator as BrandedNavigator).userAgentData
    ?.getHighEntropyValues(["model", "platformVersion", "fullVersionList"])
    // The browser may refuse; the numbers count without the model too.
    .catch(() => undefined);
  if (known === undefined) return facts;
  return {
    ...facts,
    model: known.model ?? "unknown",
    system: `${known.platform ?? "unknown"} ${known.platformVersion ?? ""}`,
    browser: (known.fullVersionList ?? [])
      .map((b) => `${b.brand} ${b.version}`)
      .join(", "),
  };
}
