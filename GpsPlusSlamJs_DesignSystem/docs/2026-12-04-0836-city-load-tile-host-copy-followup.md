# The city-load script's copy of the tile host

- What is copied: `measure-city-load.mjs` sorts a page's requests by host and
  keeps its own `TILE_HOST`, a hand copy of the host of the Osm library's
  `OSM_TILES_BASE_URL` (`GpsPlusSlamJs_Osm/src/source/osm-tiles-routes.ts`).
- What holds it today: `tests/repo-config/osm-tiles-host-copy.test.js` at the
  root compares the two spellings, since no package gate sees both files.
- Why it is a copy: this package does not depend on the Osm package, and the
  library's constant lives in TypeScript whose imports name `.js` files, so a
  plain Node script cannot import the source.

## Two ways to remove the copy (neither built)

- Import the Osm package's built module by path:
  - `import { OSM_TILES_BASE_URL } from "../GpsPlusSlamJs_Osm/dist/source/osm-tiles-routes.js"`,
    and take the host with `new URL(...).hostname`.
  - Cost: the script reads another package's build output, which is
    gitignored. The script's usage already asks for OsmDemo's dist deps to be
    built, and OsmDemo depends on the Osm package, so a normal run has the
    file; a fresh clone without a build fails at the import with a clear
    error, and a build older than the source names the old host until the
    next build (`pnpm --filter osm-h3 build`, about 2 s).
  - The package graph still shows no edge, so the gates do not learn that a
    change to the Osm routes can break this script. The script is an eyeball
    tool, not a gate, so that only matters on the run after a host move, and
    the repo-config test could then go.
- Add the dependency:
  - `"osm-h3": "workspace:*"` in this package's `devDependencies`, and
    `import { OSM_TILES_BASE_URL } from "osm-h3/source/osm-tiles-routes"`;
    the package's `exports` map that name to the same built file.
  - Cost: the same build-output need as above, plus a lockfile change, and
    the dependency edge makes this package a dependent of the Osm package.
    The local gate takes its dependents from the import graph
    (`scripts/test-changed/impact-graph.mjs`, over the dependency fields
    that `scripts/test-changed/workspace-tree.mjs` reads), so only an Osm
    change that reaches `osm-tiles-routes`, or touches a file that runs the
    Osm package's whole suite (a manifest, tsconfig or config; the list is
    `FULL_SUITE_RULES` in `impact-graph.mjs`), would run this package's gate, as a dependent, so without its browser stages
    (only a served-by edge selects its browser suite): its static checks and
    unit tests, a small cost paid on those Osm commits for a script no gate
    runs.
    On CI nothing changes: the CI selector already counts the Osm package as
    served by this one.

## Suggested choice

- The path import: it adds no gate stage to any Osm commit and no lockfile
  change, and the build it needs is one the script already asks for. The
  repo-config test then goes in the same change.
