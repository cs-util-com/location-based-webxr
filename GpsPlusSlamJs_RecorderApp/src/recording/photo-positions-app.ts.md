# `recording/photo-positions-app.ts`

## Purpose

Binds the exact photo positions to this page: the switch in the address, the pose worker, the storage estimate, the screen that stays on and the warning before leaving.

## Public API

- `photoPositionsStarter(search)`: what starts the calculation after a recording (`startPhotoPositionsJob` with this page's means), when the address says exactly `positions=exact`; else `undefined`. The splat page uses the same key.
- `endPositionsWithPage(page, end)`: calls `end` on `pagehide`, unless the browser keeps the page to come back to.

## Invariants & assumptions

- **Off without the key.** Then no worker is loaded and the browser copy of a recording goes as soon as its zip is written. The time, the heat and the write have not been measured on a phone. Nothing is stored, so the link decides per visit.
- The worker starts from its own address, not from a `blob:`: that would take the page's policy along, and WebAssembly may be switched off in it.
- The cap on the pixels is a phone's (`HANDHELD_PIXELS`), since only phones record.
- Where the browser offers no wake lock, the screen may go dark; the calculation then runs slower or stops, and the zip is as it was.

## Example

```ts
const startPhotoPositions = photoPositionsStarter(window.location.search);
```

- **Errors of the worker** are reported by the page with the worker's stack
  (`reportWorkerErrors`, the framework's `utils/app-monitor.ts.md`).

## Tests

`photo-positions-app.test.ts`: every other address gives none, the worker's address, and the end with the page: the job ends and writes nothing.
