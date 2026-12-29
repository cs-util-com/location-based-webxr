# spz.worker.ts

## Purpose

The module worker round `src/splat-view/spz-file.ts`. Gets a PLY's `ArrayBuffer`, answers
once with an `SpzAnswer`: `{ spz }` or `{ error }`.

## Public API

- `SpzAnswer` (type). It never throws to the page.

## Invariants & assumptions

- **A worker, because the page's policy would not let the library run:** it builds
  functions from text (`new Function`), which `script-src` refuses without
  `'unsafe-eval'`. A worker from an address of its own has the policy of its own
  response, which on this site is none. Checked on the built page in Chromium: refused in
  the page, runs in the worker. A site that began to send a policy header with its
  scripts would change that; saves would then hold the PLY.
- It also keeps the page alive meanwhile: 87,000 splats took 1.5 s on a computer.

## Tests

None of its own; the work is tested in `spz-file.property.test.ts`, the start in
`spz-spawn.test.ts`.
