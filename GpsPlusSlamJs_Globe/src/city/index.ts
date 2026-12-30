/**
 * The drawn city that every app shares, free of the globe's own code (its
 * imagery, sky and flight), so that a page can load it at once.
 */
export {
  OpenWaterView,
  WATER_NEAR,
  type CityWater,
  type PlacedWater,
} from "./open-water-view.js";
export {
  cityWaterQuality,
  createReliefWater,
  createReliefWaterCut,
  type CityWaterLayer,
} from "./relief-water.js";
