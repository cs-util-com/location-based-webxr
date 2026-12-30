# live-making.ts

## Purpose

The part of the live page that makes a splat: its settings, the trainer's worker, the photos'
positions, the stored run and the files it hands over.

## Public API

- `startMaking(deps) -> { run, repaint(), home(), save(), exportFiles(), exportAs(kind) }`. It
  looks for a run of an earlier visit at once. `save` and the two exports are those of
  `live-page.ts`: false when the person closed the browser's dialog, a rejection when it did not
  work. `save` is `save-run.ts`.

## Invariants & assumptions

- **Only `live-main.ts` imports it, and only with `import()`.** A static import from anything the
  start page loads would bring the trainer back into it.
- With the switch `early` the graphics programs are built as soon as this is loaded, unless a run
  came back.
- The settings are those for this device (`../splat-trainer/trainer-choice.ts`), but for the number
  of steps (`run-plan.ts`).
- An exported file has the recording's name (`splatFileName`), with `.zip` behind it where it
  holds a file for each splat. It is the file whose size was shown. How much is joined to one
  (`JOIN_MOST`): `live-files.ts.md`.
- The run is kept in the browser's private storage (`run-keeper.ts`); it goes once a save
  of all of it is done, not after "Save now" in the pause or an export, nor when the chosen file could not be written.
  `scanDone(id)` hears of such a save first when the run is one of a scan of this phone and the
  file has a splat of each piece of the walk.
- Corrected photo positions come from the recording, from the browser's database
  `splat-photo-positions` or from the calculation, whose code is fetched only then.
  With `positions=recorded` none of the three is asked.
- A phone draws at most 1.25 pixels per CSS pixel: the trainer needs the card too.

## Example

`const { run } = startMaking(deps);`

- **Errors of the worker** are reported by the page with the worker's stack
  (`reportWorkerErrors`, the framework's `utils/app-monitor.ts.md`).

## Tests

`playwright-tests/splat-live-return.spec.js`, and that the start does not load it:
`playwright-tests/splat-open-saved.spec.js`.
