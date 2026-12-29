/**
 * What the address of `theater-puppet.html` sets, so that two settings can be
 * compared on a phone.
 *
 * Sidecar: `puppet-settings.ts.md`.
 */

import {
  DEFAULT_SETTINGS,
  type PuppetSettings,
} from "../../theater/lead-settings";

/** What the control on the page offers; the address takes the same. */
export const AHEAD = { least: 0.3, most: 1.5, step: 0.05 } as const;

export interface PuppetAddress {
  readonly settings: PuppetSettings;
  /** The made room, without AR. */
  readonly isDesk: boolean;
  /** What the page did not take, as written there. */
  readonly ignored: readonly string[];
}

export function settingsIn(search: string): PuppetAddress {
  const query = new URLSearchParams(search);
  const ignored: string[] = [];
  const number = (
    key: string,
    fallback: number,
    least: number,
    most: number,
  ): number => {
    const text = query.get(key);
    if (text === null) return fallback;
    // `Number("")` is 0.
    const value = text.trim() === "" ? NaN : Number(text);
    if (value >= least && value <= most) return value;
    ignored.push(`${key}=${text}`);
    return fallback;
  };
  const choice = (key: string, on: string, off: string): boolean => {
    const text = query.get(key);
    if (text !== null && text !== on && text !== off) {
      ignored.push(`${key}=${text}`);
    }
    return text === on;
  };
  const d = DEFAULT_SETTINGS;
  let duckM = number("duck", d.duckM, 0.01, 0.3);
  let fullM = number("full", d.fullM, 0.02, 0.6);
  if (fullM <= duckM) {
    // One without the other: no telling which of the two was meant.
    for (const key of ["duck", "full"]) {
      const text = query.get(key);
      if (text !== null) ignored.push(`${key}=${text}`);
    }
    ({ duckM, fullM } = d);
  }
  return {
    settings: {
      ...{ duckM, fullM },
      aheadM: number("ahead", d.aheadM, AHEAD.least, AHEAD.most),
      jumpMps: number("jump", d.jumpMps, 0.2, 5),
      softS: number("soft", d.softS, 0, 0.5),
      isFree: choice("free", "1", "0"),
    },
    isDesk: choice("view", "desk", "ar"),
    ignored: [...new Set(ignored)],
  };
}

/** The values in one line, as the address writes them. */
export const settingsLine = (s: PuppetSettings): string =>
  [
    `ahead=${s.aheadM}`,
    `duck=${s.duckM}`,
    `full=${s.fullM}`,
    `jump=${s.jumpMps}`,
    `soft=${s.softS}`,
    `free=${s.isFree ? 1 : 0}`,
  ].join(" ");
