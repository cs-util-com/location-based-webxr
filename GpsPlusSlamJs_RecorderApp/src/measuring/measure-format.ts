/**
 * Lengths, errors and areas as text, the same on the marks, the cards and in
 * the summary.
 *
 * @see measure-format.ts.md
 */
import { formatDistance } from 'gps-plus-slam-app-framework/utils/format-distance';

/** "3.42 m", from 10 m on "12.3 m": more digits would promise too much. */
export const formatLength = (metres: number): string =>
  formatDistance(metres, {
    metreDecimals: metres < 9.995 ? 2 : 1,
    kilometreAboveM: null,
  });

export const formatArea = (m2: number): string => `${m2.toFixed(2)} m²`;

/** "about ± 4 cm", rounded up so that it never promises too much. */
export const aboutError = (metres: number): string =>
  metres < 1
    ? `about ± ${Math.ceil(metres * 100 - 1e-6)} cm`
    : 'more than 1 m off';

export const capital = (text: string): string =>
  text.charAt(0).toUpperCase() + text.slice(1);
