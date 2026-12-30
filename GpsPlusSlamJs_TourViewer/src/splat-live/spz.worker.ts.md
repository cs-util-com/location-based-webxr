# spz.worker.ts

## Purpose

The module worker round `src/splat-view/spz-file.ts` and `joined-splat.ts`. Gets a PLY's
`ArrayBuffer` and makes an SPZ of it, or gets `{ parts, line }` and makes one PLY of the pieces,
turned for editors (`src/splat-view/editor-frame.ts`). Answers once: `{ file }` or `{ error }`.

## Public API

- `SplatAsk`, `SplatAnswer` (types). It never throws to the page.

## Invariants & assumptions

- **A worker, because the page's policy would not let the library run:** it builds
  functions from text (`new Function`), which `script-src` refuses without
  `'unsafe-eval'`. A worker from an address of its own has the policy of its own
  response, which on this site is none. Checked on the built page in Chromium: refused in
  the page, runs in the worker. A site that began to send a policy header with its
  scripts would change that; saves would then hold the PLY.
- It also keeps the page alive meanwhile: 87,000 splats took 1.5 s on a computer.

- **Errors:** what nobody caught here goes to the page with its stack
  (`forwardWorkerErrors`, the framework's `utils/worker-errors.ts.md`).

## Tests

None of its own; the work is tested in `spz-file.property.test.ts` and
`joined-splat.test.ts`, the start in
`spz-spawn.test.ts`.
