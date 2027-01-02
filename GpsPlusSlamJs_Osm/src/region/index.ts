/** Where on Earth a place lies: its climate and how its houses are built. */

export type { Share } from "./shares.js";
export type { Climate, ClimatePlace } from "./climate.js";
export {
  CLIMATES,
  climateAt,
  climateSharesAt,
  drynessAt,
  treeLineM,
} from "./climate.js";
export type { BuildingRegion } from "./building-region.js";
export {
  BUILDING_REGIONS,
  buildingRegionAt,
  buildingRegionSharesAt,
} from "./building-region.js";
