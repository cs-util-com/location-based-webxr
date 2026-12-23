# Manual QR size is promised but not implemented - followup

Status: done (the first option below: the message now says that the demo
cannot measure the code). Filed 2026-12-09. Still open: the message never shows
on a real phone, see [the follow-up](2026-12-23-1025-missing-depth-notice-followup.md).

The demo sizes the QR code only from the depth map. Without depth sensing
`demo-controller.ts` never gets a size (`estimate.estimateM` stays null), so
it returns no pose and nothing is placed. There is no input or prompt for a
size anywhere in the app.

One text still promises a manual size:

- `src/capability.ts`, `capabilityMessage`: the message shown when depth
  sensing is unavailable ends "enter the QR size manually."

Suggested fix, one of:

- Say what happens: depth sensing is required, and without it the demo
  cannot place the overlay. Change the capability message and its test.
- Or build the manual path: a size field shown when depth sensing is off,
  feeding the same pose code as the measured size.
