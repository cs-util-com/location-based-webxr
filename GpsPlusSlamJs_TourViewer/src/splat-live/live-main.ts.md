# live-main.ts

## Purpose

The page's entry: address, device, store, picture, log, and the screen kept
on while it works.

## Public API

None.

## Invariants & assumptions

- The store holds the page's state, the viewer's (for its hands) and that of a scan of this phone.
- **A scan of this phone** (`live-scan.ts`) is looked for at the start, for `?scan={id}` and
  without it, and again when somebody comes back to the page: from another tab, or with "back" from
  the recorder. So is a stored run while the start page is there.
- **What makes splats is fetched late** (`live-making.ts`): once a recording is chosen, or at the
  start where `stored-run.ts` finds a run of an earlier visit. Neither the start page nor a saved
  splat loads any of it. Where it cannot be fetched the page says so, and the next recording
  tries again.
- Whether the device can scan is asked once (`sensors/webxr-support-probe`, without a prompt; no
  answer within 3 s counts as no).
- Until it is known whether a run is stored, no file can be chosen.
- A saved splat is drawn with more pixels than a run, 1.5 per CSS pixel on a phone: it has
  the card to itself.
- The screen is kept on by `screen-on.ts`.
- What a chosen or dropped file opens: `live-opening.ts`. `stretches=N`: `../splat-viewer/viewer-options.ts`.

Only `?beside=ar` loads the session adapter. Its support probe runs before file selection and "Start AR" requests AR directly on a tap.

- **Error reports:** `./monitor-start` is the first import, so that an error in
  any later module is reported (`monitor-start.ts.md`).

## Tests

the recorder's `playwright-tests/splat-scan-path.spec.js` and the other `splat-` specs.
