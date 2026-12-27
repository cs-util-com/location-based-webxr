/**
 * What the register's codes mean: which points have a physical mark, and the
 * texts about one. The texts are the app's own, so nothing the service sends
 * reaches the screen.
 *
 * Code lists: `AX_Marke` and `AX_Genauigkeitsstufe_Punktort` (GDI-DE
 * Registry).
 *
 * @see survey-point-codes.ts.md
 */

/**
 * `mark`: there is a physical mark. `none`: the register says there is none.
 * `unknown`: it does not say.
 */
export type MarkClass = 'mark' | 'none' | 'unknown';

const NO_MARK_CODE = 9500;

export function classifyMark(code: number | undefined): MarkClass {
  if (code === undefined || code === NO_MARK_CODE) return 'none';
  return code >= 1000 && code < 6000 ? 'mark' : 'unknown';
}

/** The kind of a physical mark, by the hundreds of its code. */
export function markKindText(code: number): string {
  switch (Math.floor(code / 100)) {
    case 11:
      return 'Boundary stone';
    case 12:
      return 'Pipe';
    case 13:
      return 'Bolt or nail';
    default:
      return 'Boundary mark';
  }
}

/** The bound each accuracy class states, a standard deviation. */
const ACCURACY_BOUND: ReadonlyMap<number, string> = new Map([
  [2000, '2 cm'],
  [2050, '2.5 cm'],
  [2100, '3 cm'],
  [2200, '6 cm'],
  [2300, '10 cm'],
  [2400, '20 cm'],
  [3000, '30 cm'],
  [3100, '60 cm'],
  [3200, '1 m'],
  [3300, '5 m'],
]);

/** Null without a class, or with one that states no bound. */
export function accuracyText(code: number | undefined): string | null {
  const bound = code === undefined ? undefined : ACCURACY_BOUND.get(code);
  return bound === undefined ? null : `surveyed to ${bound}`;
}
