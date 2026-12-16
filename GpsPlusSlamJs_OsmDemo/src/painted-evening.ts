/**
 * How far the sun sinks before the painted light is gone: the range of sun
 * heights over which the painted scheme's bright light hands over to the
 * usual evening light (`painted-light.ts`). Above the range the painted
 * light is drawn whole, below it not at all, linear between.
 *
 * It is a range of its own, not the day look's (9 to 6 degrees,
 * `look-driver.ts`): the painted light is so much brighter than the usual
 * one that over 3 degrees the ground dropped to near black within minutes,
 * and a winter sun that stays low all day never showed it.
 *
 * Pure and free of three.js, so the store's selector runs it in node.
 *
 * @see painted-evening.ts.md
 */

/** Sun heights in degrees: the painted light is whole at `highDeg`, gone at `lowDeg`. */
export interface PaintedEvening {
  readonly highDeg: number;
  readonly lowDeg: number;
}

/** The shipped range. */
export const PAINTED_EVENING: PaintedEvening = Object.freeze({
  highDeg: 12,
  lowDeg: 3,
});

/** Whether both ends are sun heights (-90 to 90) and `highDeg` is the higher. */
export function isPaintedEvening(range: PaintedEvening): boolean {
  return (
    range.highDeg <= 90 && range.lowDeg >= -90 && range.highDeg > range.lowDeg
  );
}

/**
 * The painted light's share, in [0, 1], at a sun height in degrees.
 *
 * @throws RangeError for a height that is not finite.
 */
export function paintedWeightAt(
  elevationDeg: number,
  { highDeg, lowDeg }: PaintedEvening = PAINTED_EVENING,
): number {
  if (!Number.isFinite(elevationDeg)) {
    throw new RangeError(`sun elevation must be finite, got ${elevationDeg}`);
  }
  const share = (elevationDeg - lowDeg) / (highDeg - lowDeg);
  return Math.min(1, Math.max(0, share));
}

/**
 * The range from a link (`?paintevening=high,low`, degrees). Anything that
 * is not two sun heights, the higher first, is ignored with one warning:
 * undefined, and the page keeps {@link PAINTED_EVENING}.
 */
export function parsePaintedEvening(
  value: string | null,
  // eslint-disable-next-line no-console -- the one report of a mistyped link
  warn: (message: string) => void = console.warn,
): PaintedEvening | undefined {
  if (value === null) return undefined;
  const parts = value
    .split(",")
    .map((part) => (part.trim() === "" ? Number.NaN : Number(part)));
  const range = { highDeg: parts[0] ?? NaN, lowDeg: parts[1] ?? NaN };
  if (parts.length !== 2 || !isPaintedEvening(range)) {
    warn(
      `paintevening "${value}" ignored: it needs two sun heights in degrees, the higher first`,
    );
    return undefined;
  }
  return Object.freeze(range);
}
