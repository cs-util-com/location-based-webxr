/**
 * How a small figure follows the hand that leads it.
 *
 * Sidecar: `lead-settings.ts.md`.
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

/** The strings reach so many times as far down as the hand is ahead: a phone
 *  held level still sees the figure at their end. */
const STRINGS_PER_AHEAD = 0.5;

/** How far below the hand the figure still stands on the ground, metres. */
export const stringsOf = ({
  isFree,
  aheadM,
}: Pick<PuppetSettings, "isFree" | "aheadM">): number =>
  isFree ? 0 : STRINGS_PER_AHEAD * aheadM;
