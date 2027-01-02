/**
 * The first load's two moments, from the parts of the city as they are
 * drawn: the first part, and the whole city (with a neighbour ring only once
 * the ring has settled).
 *
 * @see city-arrival.ts.md
 */

export interface CityArrival {
  /** The houses of a part were drawn, and its streets are still built. */
  housesDrawn(): void;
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
  const housesDrawn = (): void => {
    if (firstTold) return;
    firstTold = true;
    options.firstPart();
  };
  return {
    housesDrawn,
    partDrawn() {
      if (whole) options.cityDrawn();
      housesDrawn();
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
