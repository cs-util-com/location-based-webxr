/**
 * The first load's two moments, from the parts of the city as they are
 * drawn: the first part, and the whole city (with a neighbour ring only once
 * the ring has settled).
 *
 * @see city-arrival.ts.md
 */

export interface CityArrival {
  /** A part of the city was drawn. */
  partDrawn(): void;
  /** Every cell of the ring is drawn or failed; true the first time only. */
  ringSettled(): boolean;
}

export function createCityArrival(options: {
  /** The city is whole only once its neighbour ring has settled. */
  readonly waitsForRing: boolean;
  /** Told once, at the first drawn part. */
  readonly firstPart: () => void;
  /** Told whenever the city is drawn whole. */
  readonly cityDrawn: () => void;
}): CityArrival {
  let whole = !options.waitsForRing;
  let firstTold = false;
  let settled = false;
  return {
    partDrawn() {
      if (whole) options.cityDrawn();
      if (firstTold) return;
      firstTold = true;
      options.firstPart();
    },
    ringSettled() {
      if (settled) return false;
      settled = true;
      whole = true;
      options.cityDrawn();
      return true;
    },
  };
}
