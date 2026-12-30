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
- An exported file has the recording's name (`splatFileName`), with `.zip` behind it where it
  holds a file for each splat. It is the file whose size was shown. How much is joined to one
  (`JOIN_MOST`): `live-files.ts.md`.
- The run is kept in the browser's private storage (`run-keeper.ts`); it goes once a save
  of all of it is done, not after "Save now" in the pause or an export, nor when the chosen file could not be written.
- The screen is kept on by `screen-on.ts`.
- Corrected photo positions come from the recording, from the browser's database
  `splat-photo-positions` or from the calculation, whose code is fetched only then.
  With `positions=recorded` none of the three is asked.
- A phone draws at most 1.25 pixels per CSS pixel: the trainer needs the card too. A saved
  splat has it to itself and gets the viewer page's 1.5.
- What a chosen or dropped file opens: `live-opening.ts`. `stretches=N` works as on the viewer page.

Only `?beside=ar` loads the session adapter. Its support probe runs before file selection and "Start AR" requests AR directly on a tap.

## Tests

Browser run.
