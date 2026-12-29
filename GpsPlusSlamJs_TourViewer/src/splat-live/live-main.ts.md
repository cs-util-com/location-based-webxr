# live-main.ts

## Purpose

The page's entry: address, device, store, worker, picture, log, and the screen kept
on while it works.

## Public API

None.

## Invariants & assumptions

- The store holds the page's state and the viewer's (for its hands).
- The settings are the trainer page's first version for this device, but for the number
  of steps (`run-plan.ts`).
- An exported file has the recording's name (`splatFileName`). It is the file whose size
  was shown.
- The run is kept in the browser's private storage (`run-keeper.ts`); it goes once a save
  is done, not after an export.
- The screen is kept on until the run is over, paused or not: a dark phone may drop the
  page, and with it the run.
- Corrected photo positions come from the recording, from the browser's database
  `splat-photo-positions` or from the calculation, whose code is fetched only then.
  With `positions=recorded` none of the three is asked.
- A phone draws at most 1.25 pixels per CSS pixel: the trainer needs the card too.

Only `?beside=ar` loads the session adapter. Its support probe runs before file selection and "Start AR" requests AR directly on a tap.

## Tests

Browser run.
