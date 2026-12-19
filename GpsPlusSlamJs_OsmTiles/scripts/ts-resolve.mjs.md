# `ts-resolve.mjs`

## Purpose

Lets Node run this package's TypeScript directly. Node strips the types
itself; what it lacks is the Worker bundler's rule that `./tile-cell` means
`./tile-cell.ts`. With this hook the scripts share the Worker's sources
instead of a compiled copy.

## Public API

None: loaded with `node --import ./scripts/ts-resolve.mjs <script.ts>` (the
`region:*` scripts in `package.json`).

## Invariants & assumptions

- Only relative imports without an extension, from a `.ts` file, get `.ts`.
- Node 24.2 or later (`registerHooks`, type stripping, `import.meta.main`).
- The `osm-h3` package must be built (`pnpm run build:osm`).

## Tests

None of its own: every `region:*` script fails at its first import without
it.
