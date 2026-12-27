/**
 * What the address of `theater-puppet.html` sets, so that two settings can be
 * compared on a phone.
 *
 * Sidecar: `puppet-settings.ts.md`.
 */

export interface PuppetSettings {
  /** How far in front of the phone the hand is that leads the figure, metres. */
  readonly aheadM: number;
  /** From so far below the surface on the figure ducks, metres. */
  readonly duckM: number;
  /** So far below the surface it is ducked fully, metres. */
  readonly fullM: number;
  /** A hand that goes up this fast out of a duck lets it jump, metres a
   *  second. */
  readonly jumpMps: number;
  /** How softly it follows: the time after which 63 % of a step are made,
   *  seconds. */
  readonly softS: number;
  /** It hangs right at the hand, instead of standing on the ground below as
   *  long as its strings reach there. */
  readonly isFree: boolean;
}

export const DEFAULT_SETTINGS: PuppetSettings = {
  ...{ aheadM: 0.6, duckM: 0.05, fullM: 0.15 },
  ...{ jumpMps: 1, softS: 0.06, isFree: false },
};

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

/** The strings reach so many times as far down as the hand is ahead: a phone
 *  held level still sees the figure at their end. */
const STRINGS_PER_AHEAD = 0.5;

/** How far below the hand the figure still stands on the ground, metres. */
export const stringsOf = ({
  isFree,
  aheadM,
}: Pick<PuppetSettings, "isFree" | "aheadM">): number =>
  isFree ? 0 : STRINGS_PER_AHEAD * aheadM;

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
