# Manual QR size is promised but not implemented - followup

Status: open. Filed 2026-12-09.

The demo sizes the QR code only from the depth map. Without depth sensing
`demo-controller.ts` never gets a size (`estimate.estimateM` stays null), so
it returns no pose and nothing is placed. There is no input or prompt for a
size anywhere in the app.

Two texts still promise a manual size:

- `README.md`: "Depth sensing is required for the auto-size path; without it
  the app degrades to a manual size."
- `src/capability.ts`, `capabilityMessage`: the message shown when depth
  sensing is unavailable ends "enter the QR size manually."

Suggested fix, one of:

- Say what happens: depth sensing is required, and without it the demo
  cannot place the overlay. Change the README line and the capability
  message, and its test.
- Or build the manual path: a size field shown when depth sensing is off,
  feeding the same pose code as the measured size.
