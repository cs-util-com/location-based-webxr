# Follow-up: the notice about missing depth never shows on a real phone

- **What the page promises:** on a phone without depth sensing the start screen says that the
  demo cannot measure a code (`capabilityMessage` in `src/capability.ts`; the README says so too).
- **What happens:** the production `checkSupport` in `src/seams.ts` sets `depthSensing` to the same
  value as `webxr`, because support is only certain once depth samples arrive. So
  `capabilityMessage` never sees "WebXR, but no depth" outside a test, and on such a phone the demo
  scans without an overlay and without a reason.
- **What a fix needs to decide:** where the reason is shown. The start screen is gone by the time
  the absence of depth is known, so the HUD is the likely place, for example when no depth sample
  has arrived a few seconds after the session started. The waiting time needs a check on a phone.
- **Test for the fix:** the browser test's fake seams with a depth context that stays `null`; the
  page must show the reason and no overlay.
