/**
 * Navigation module — the state model an agent moves through.
 */

export type { Column, StepLimits } from "./column.js";
export {
  columnsAdjacent,
  columnsClimbable,
  neighbourSpacingM,
  MAX_GROUND_GRADIENT,
  STEP_THRESHOLD_M,
} from "./column.js";

export type { StateSpace, SearchOptions, CheapestOptions } from "./search.js";
export {
  findStatePath,
  findCheapestPath,
  reachableStates,
  DEFAULT_MAX_EXPANSIONS,
} from "./search.js";

export type { ColumnSpaceOptions } from "./column-space.js";
export { columnSpace, columnKey } from "./column-space.js";

export type { Obstacle, ObstacleIndex } from "./obstacles.js";
export {
  buildObstacleIndex,
  crossesObstacle,
  insideObstacle,
  obstacleLevelsAt,
} from "./obstacles.js";

export type { PathOptions } from "./path.js";
export { findPath, reachableFrom } from "./path.js";
