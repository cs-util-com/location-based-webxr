# qr-viewer-mode.ts

## Purpose

Viewer mode's view-model (QR-pose plan M4): the tracking-controller
configuration that relocalizes a visitor against a tour's printed codes,
carrying the two review-ordered guardrails and the deferred negative cache.

## Public API

- The measured vote geometry (authoring plan 2026-09-28-0953, M0b/M0c/M2a;
  results):
  `VIEWER_VOTE_BASELINE_M = 30` (ring radius in the code's plane),
  `VIEWER_VOTE_COUNT = 16` (votes per lock and per keep-alive fix at full
  strength; owner decision D13 on M2a's count lever: 8 left the code
  0.31-0.58 m off after 8+ minutes of GPS before the scan, 16 met the rule
  on every measured arm up to a 15-minute walk), `VIEWER_SYNTHETIC_ACCURACY_M = 5`
  (barely matters: the core weighs `1/max(acc, 1 m)^0.1`), and
  `MAX_VOTED_LOCKS_PER_CODE = 10` (review #6 budget). The ring used to be
  capped at 2 m (delta #6: "a wide ring amplifies the saved code's heading
  error"); M0b measured that it does not, and that the 2 m ring left the
  heading 6-31° off after a scan. `VIEWER_KEEP_ALIVE_HOLD_MS = 120000` and
  `VIEWER_KEEP_ALIVE_FADE_MS = 120000` (the owner's "about two minutes, then
  fade", M0c). Each constant's doc comment names what would reverse it.
- `createViewerKeepAlive()` - the code keep-alive (`qr-vote-keep-alive.ts`)
  with these constants.
- `CodeVoteDeps` / `CodeVoteOptions` - the vote half of
  `ViewerPipelineDeps` (dispatch, zero check, stable-pose gate,
  keep-alive, budget, ignored-code memory and hooks, level and lock
  callbacks, plus `noteDetection`) and what a pipeline decides for it
  (`resolvePose`: the stable pose a frame votes from, null for none;
  `live`: the pipeline is still the session's). The viewer placement
  builds one for the visitor's pipeline and one for a creator's at a
  stored code (`storedCodeVotes`), so both vote through this config.
- `buildViewerControllerConfig(deps: ViewerPipelineDeps)` — `onLocked(level,
hasVoted)` is forwarded from every controller lock (no detected-text
  guard, M5 review #4), with whether the locked code has cast votes in
  this AR entry (the scan gate passes only then; authoring plan
  2026-09-28-0953 §2.2 B3); the framework reports the lock AFTER the
  frame's votes, so `onVotedLock` may precede it. Deps: the QR
  device trio (`frontEnd`, `solvePose`, `getIntrinsics` - no pose reader since
  QR perf plan 2026-09-23 M4; each frame carries its capture pose) plus `getLevels` (live, from the open tour),
  `dispatchVotes` (one voted lock's whole ring at once - the viewer stores
  it as ONE `recordGpsEventBatch`, one solve per lock, D18 / M2e),
  `canAcceptVotes` (the
  budget must NOT be charged while the store drops votes - until the
  session zero exists: the first device fix, or since QR-first M1 the
  code's own geo once its pose is stable, so a stable code's lock is not
  dropped for want of a fix), `resolveStablePose` (the same convergence gate minting
  uses - the fused pose since plan §60; the controller skips unconverged
  votes with the budget untouched, and the config stops asking once the
  code's vote budget is spent - ~10 ms per lock saved, §61 #6),
  `recordDetection`, `onError`, and the optional `onStatus` /
  `onUnknownCode` / `onUnusableLevel` (a level with geo but no printed
  size) / `onVotedLock` UI hooks, and the optional `keepAlive`: each lock
  that dispatched votes - from the FIRST, not only once the budget is
  spent (M2b review #7) - hands it the stable pose the controller resolved
  for that frame (with the level's geo and size); after the budget the
  config no longer resolves a pose, so this is the only place it can be
  kept. Every other lock of a code is a re-scan (`relock`, which restarts
  the hold only from a fresh pose). A detection of a SPENT code that the
  keep-alive does not hold from a fresh pose (`holdsFreshPose` false: the
  pose outlived the hold window, another code took over, or the keep-alive
  was stopped at a frame change) re-arms that code's budget
  (`QrVoteBudget.forget`) before the frame's stable-pose check, so the
  re-scan's own frame votes from the code's current pose (M2b review #1).
  Without a keep-alive a spent code stays spent. The optional `voteBudget`
  is the budget when the app resets it itself (the viewer, per tour: M2b
  review #6); absent, the config owns one. The optional `now` is the
  controller's detection clock (`Date.now` when absent), which the
  keep-alive's hold runs on. `onLocked` is present when the app listens or
  a keep-alive is given.
- `viewerStatusLine({...}): string` — the visitor-facing line, pure;
  carries the last lock's reprojection error (px) as the placement-quality
  number M5's probe reads. Its optional `fusedHint` (from
  `qr-debug-readout.ts`'s `visitorFusedHint`, plan §66) is shown before the
  first vote instead of "Scanning for the printed code…"; an unknown or
  unusable code still wins, and the vote states replace it. Its optional
  `hold` (the keep-alive's phase) decides the spent-budget line: "the code
  holds the placement for N s more", "the code's hold is fading; GPS takes
  over gradually", or "the code's hold has ended - GPS places the tour now";
  with `deviceFixes: 0` (no device fix stored, QR-first M1 review #4)
  "Relocalized - the code places the tour (no GPS fix yet)." instead - the
  keep-alive's phase runs on the clock alone, so without a fix the
  countdown means nothing and no GPS takes over; with fewer device fixes
  than one lock's ring (`VIEWER_VOTE_COUNT`, PR #620 review) the fading
  and ended lines become "Relocalized - the code places the tour (too few
  GPS fixes yet for GPS to take over)." - that ring alone outnumbers the
  GPS in the solve - while the countdown stays (true at any count). The
  16 is a floor where the hand-over claim is surely false, not a measured
  hand-over point (M0c's hand-overs rest on pre-scan walks of 49 s and
  more); a measurement with a short GPS history could raise it;
  without a phase for the locked code it only says the batches were cast.
  It used to say "placement holds" unconditionally while the votes faded
  out of the solve (authoring plan §2.2 B1).

## A code the moved-code check ignores (D20, M5c)

- `ViewerPipelineDeps.isIgnored(text)` is read FIRST on every lock (§7j
  #16): an ignored code's `resolveStablePose` returns null without asking
  the fused pose (about 10 ms a lock on the phone), `dispatchVotes` drops
  anything, (the config's `dispatchVotes` returns `false` on every refusal, ignored code,
  closed store, spent budget or no detection yet, and `true` after a cast, so
  the controller releases the deferred anchors only on a cast), a spent budget is not re-armed, and its lock goes to
  `onIgnoredLock(text, level)` instead of `onLocked` - so no keep-alive
  restart and no gate pass "via code".
- `onVotedPose({ text, qrPoseWorld, level }, atMs)` - every voted lock's
  stable pose, the one its votes (and the keep-alive) were built from: what
  the moved-code check pins the code on.
- `onLevelResolved(text, level, levelId)` now carries the level id (null
  when the text could not be hashed): the veto memory is keyed by it.
- `IGNORED_CODE_LINE` and `viewerStatusLine({ ..., ignoredCode })`: "This
  code seems to have been moved, so its position is not used. Showing the
  tour by GPS." replaces every lock and hold line (no "Relocalized", no
  "Scan the code again", which the veto would ignore). Its first sentence
  is `MOVED_CODE_SENTENCE`, which the creator's panel shows too
  (`creator-setup.ts`), followed there by "Placing goes by GPS.".
- `CONTENT_NOT_DRAWN`: what a visitor (the walk's toast, `ar-entry.ts`) and a
  creator (their line, `creator-setup.ts`) are told when a frame could not be
  drawn.

## Invariants & assumptions

- **The vote budget is per code and hard** (review #6): the controller
  dispatches a fresh vote set on EVERY locked frame, so an unbounded
  visitor standing at the poster injects thousands of near-identical
  synthetic points and pins the alignment centroid. Budget keying relies
  on the controller's documented ordering contract — `onDetection` fires
  synchronously before the same frame's vote dispatch.
- **The negative cache is a resolved geo-less placeholder** (delta #8): a
  rejecting `fetchLevel` would flap the controller error↔scanning at the
  detection cadence; the placeholder is cached per decoded text by the
  controller and simply never solves or votes. `onUnknownCode` tells the
  visitor in plain words.
- A code's identity is `qrCodeId(decoded text)` — the hash of the exact
  printed string. There is no page-level fallback and no visible code
  number: distinct texts are distinct codes by construction, which is also
  why the vote budget can key by text
  ; votes only flow once the session has a zero
  reference (the store drops `recordGpsEvent` while `gpsData` is null —
  matching production, where the GPS watch starts with AR) — and the
  budget is NOT charged while they would be dropped.
- **The controller's per-text level cache outlives level changes** — the
  app calls `qrController.reset()` whenever `loadQrLevels` installs or the
  tour closes, or a late-arriving tour could never relocalize (and a
  closed one would keep voting).

## Examples

```ts
const controller = createQrTrackingController(
  buildViewerControllerConfig({
    ...deviceQuartet,
    getLevels: () => currentLevels,
    dispatchVotes: (ps) =>
      store.dispatch(recordGpsEventBatch({ events: [...ps] })),
    ...uiHooks,
  }),
);
```

## Tests

`qr-viewer-mode.test.ts` — the measured-geometry pin (30 m, 16 votes), the
`hasVoted` lock adapter, the keep-alive hand-over (a voted lock keeps its
pose past the budget, armed from the first voted lock, a lock without votes
keeps nothing, a re-scan inside the hold window restarts the hold without
votes, one 20 minutes later votes afresh from the current pose, a spent
code re-arms after a stop and after another code took over, and stays
spent without a keep-alive), the hold and fade pins, the hold lines, level resolution by
detected code, the placeholder + `onUnknownCode`, the per-code budget
(stops exactly at the cap, other codes unaffected, detections keep
recording) and the status-line table. The composed
loop (real vote builder → real store, budget spend, marker, the tour's photos) is
proven by `playwright-tests/ar-mode.spec.js`'s viewer specs.
