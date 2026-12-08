# QR placement re-solve per call - followup

Status: open. Filed 2026-12-08.

`createIncrementalQrPlacement` (`src/ar/qr/qr-derived-pose.ts`) returns its
memoised placement only while the newest observation has been folded. An
observation whose as-of depth never resolves (a depth sample without a usable
`projectionMatrix`) does not advance the fold cursor. If that observation is
the newest and the marker already has a size, every later call folds nothing
and solves the newest observation again, a PnP solve per store notification
that gives the same placement each time.

The RecorderApp's QR debug controller no longer redraws such an equal
placement (it compares what it draws by value), so the visible effect is
gone; the solve itself still runs.

What closes it: the deriver caches the solve on the newest timestamp and the
current size estimate rather than on the fold cursor, with a test where the
newest observation's depth never resolves and the solver is called once.
