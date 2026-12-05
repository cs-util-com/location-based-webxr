# `test-utils/obstacle-index.ts`

## Purpose

Deduplicated traversal over an `ObstacleIndex` for tests that inspect or count
indexed obstacles without repeating the cell-scan loop.

## Public API

- `uniqueObstacles(index: ObstacleIndex) -> Map<Obstacle, Set<string>>`
  - walks `index.cells` and returns each distinct `Obstacle` instance
    (deduplicated by object identity) mapped to the set of H3 cells under which
    it is filed.

## Invariants & assumptions

- One obstacle is filed under every H3 cell its rings cover; deduplicating by
  object identity visits each indexed obstacle once without collapsing distinct
  obstacles that share a feature key.
- Test-only: excluded from the package build (`tsconfig.app.json`).

## Tests

- `test-utils/obstacle-index.test.ts` (same instance across N cells yields one
  entry with N cells; distinct instances sharing a feature key stay separate).
- Used by `nav/obstacles.test.ts` (whole-obstacle comparison under
  `clipWaterTo`, plus feature-membership checks),
  `testdata/sites/site-invented-roof-obstacles.test.ts` (per-feature height
  lookup across all 12 sites), and
  `testdata/sites/site-obstacle-index-cost.test.ts` (distinct obstacle count
  for the cells-to-obstacles ratio).
