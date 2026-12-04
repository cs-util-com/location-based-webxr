/**
 * Test helpers for inspecting an `ObstacleIndex`.
 *
 * @see obstacle-index.ts.md
 */

import type { Obstacle, ObstacleIndex } from "../nav/obstacles.js";

/**
 * Every distinct obstacle in `index`, deduplicated by object identity, mapped
 * to the H3 cells under which it is indexed.
 *
 * One obstacle is filed under every cell its rings cover, so scanning
 * `index.cells` visits the same instance once per covered cell. Deduplicating
 * by identity visits each indexed obstacle once without collapsing distinct
 * obstacles that happen to share a feature key.
 */
export function uniqueObstacles(
  index: ObstacleIndex,
): Map<Obstacle, Set<string>> {
  const byObstacle = new Map<Obstacle, Set<string>>();
  for (const cell of index.cells) {
    for (const obstacle of index.obstaclesIn(cell)) {
      let cells = byObstacle.get(obstacle);
      if (cells === undefined) {
        cells = new Set<string>();
        byObstacle.set(obstacle, cells);
      }
      cells.add(cell);
    }
  }
  return byObstacle;
}
