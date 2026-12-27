# puppet-path.ts

## Purpose

Keeps the way of the figure of the last 10 seconds, to show it again.

## Public API

- `createPathKeeper(keptS?) -> { add(timeS, state), path(), clear() }`. `path()` is `null` before there are two moments.
- `PuppetPath` - `lastsS`, `at(second)` (between the frames as well; the ends beyond them).

## Invariants & assumptions

- A pause of more than 0.25 s is left out.
- A path is not changed by what is added later. It lives in memory only.

## Tests

`puppet-path.test.ts`.
