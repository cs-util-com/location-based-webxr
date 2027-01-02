/**
 * Places of several kinds on the map, the same on every device.
 *
 * Its own entry, `osm-h3/allocate`. Its names are short because they are read
 * next to each other, so the root barrel does not repeat them.
 */

export type {
  Allocation,
  FieldAnswer,
  Placed,
  PromiseAnswer,
  Undecided,
} from "./allocation.js";
export { createAllocation } from "./allocation.js";
export type { Draw } from "./draws.js";
export { rowFor, rowOfText } from "./draws.js";
export type { AllocationGrid, FieldCells, SmallCell } from "./grid.js";
export type { Ground, Outline } from "./ground-shape.js";
export type {
  AllocationRules,
  CheckedKind,
  CheckedRules,
  CheckOptions,
  KindPromise,
  KindRule,
  PairRule,
  RegionSize,
  RuleMistake,
  RulesCheck,
} from "./rules.js";
export { REGION_WIDTH_KM, checkRules } from "./rules.js";
export type { GroundAnswer, GroundFacts, HouseFacts, Spot } from "./spot.js";
export type {
  AllocationSetup,
  FieldSpots,
  SpotsAnswer,
  SpotsOptions,
} from "./wishes.js";
export { findSpots } from "./wishes.js";
