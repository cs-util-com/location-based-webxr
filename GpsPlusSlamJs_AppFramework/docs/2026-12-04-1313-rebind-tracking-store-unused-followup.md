# rebindTrackingStore has no caller - followup

Status: open. Filed 2026-12-04.

The RecorderApp now records every session on one store and resets it with
`resetSlamAppState()`. It no longer calls `rebindTrackingStore`, and no other
app in this repo does.

- `ar/webxr-session.ts` still exports `rebindTrackingStore(store)`, with its
  sidecar section and a README entry.
- Suggested fix: in a release that may drop an export, remove
  `rebindTrackingStore`, its tests and its sidecar section, and leave the
  README pointing at `keepOnReset` and `resetSlamAppState()` for apps that
  record several sessions.
