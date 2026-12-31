# creator-measuring.ts

## Purpose

The creator's measuring of the code: the QR pipeline an AR entry starts,
the print-size offer, each detection's sighting, and the automatic
measurement of the code in view (UI round 1, U3) with the one
classification the panel's line and the measurement share. Split out of
`creator-setup.ts` unchanged; its one code in hand is to become the code
book.

## Public API

- `wireCreatorMeasuring({ ctx, arStore, seams, dom, codes, wizard, codeTour, alignmentPicks, draft, sessionLive, alignmentInfo, codeVotes?, placeEarlierObjects, render }): CreatorMeasuring`
  - `codeVotes(options)` (optional): the vote half of the pipeline at a
    code the tour stores - the viewer placement's `storedCodeVotes`;
    absent or null, no code votes and the pipeline is the author's alone.
  - `dom` (`CreatorMeasuringDom`): `sizeInput`, `finishButton` (held off
    while a measurement runs), `sizeOffer`, `sizeOfferText`,
    `sizeOfferUse`, `sizeOfferKeep` (whose clicks this module handles).
  - `seams`: `createQrFrontEnd`, `solveQrPose`, `getIntrinsics`.
  - `codeTour`: scan-to-open's `onDetection`, `relation`.
- `CreatorMeasuring`:
  - `start()` - validate the printed size (revealing step 2 when it is
    unusable) and start the QR pipeline with a fused-pose source for this
    AR entry; false, with the reason in the panel, keeps AR unstarted.
  - `renderSizeOffer()` - the offer, or the confirmation after adopting.
  - `outcome(text)` / `maybeMeasure(canMint, measure)` - the
    classification below, and the measurement it asks for.
  - `inFlight()` - a measurement is running (Finish waits).
  - `endVisit()` - the visit is ending: its tries go, and nothing is
    measured on its own in it any more. Called before the visit's settle.
    `beginVisit()` lifts that: an end that threw leaves the visit's number
    to the next visit. `reset()` - a tour closed: the sizes adopted for its
    codes go.
  - `sizeOf(text)` - the printed size a code is solved at (M4c-3).
  - `canStartOnCodes()` - the tour stores a code that can line a visit up
    by its votes: one with a geo and a stored printed size, hosted or in
    this device's code book, not ignored as moved. `ar-entry.ts` starts a
    creator without location only then.
- The code in hand, the stored codes' sightings and the levels a Finish
  wrote live in `creator-codes.ts` since M4a; this module reads and writes
  them through it.

## Invariants & assumptions

- **Mint:** reads the STABLE pose from the `qrDetected` slice, the
  alignment TARGET matrix and the zero; the level's identity is the async
  `qrCodeId` of the exact printed text, guarded by `ctx.mintGeneration` so
  a stale hash cannot install an older level. Until it lands the finish
  button stays off.
  - **The level carries the printed text** (`qr.printed`, follow-up F2,
    `level-printed.ts`): the identity is a hash of it, so a re-print reads
    the spelling and number from the level instead of guessing.
  - **A stored pose stays the reference** (D10b, M2c review #5): the level
    in hand before the tap is captured, and once the id lands
    `measurementRole` (`visit-settle.ts`) decides - with the stored
    candidate when nothing of this code is in hand (`storedCandidate`): the
    book's saved text for a code this page measured or kept (M4 milestone
    review #1), else the hosted zip's `qr/<id>.json` read through
    `hostedLevelJson` (`session.loadEntryText`, under the text cap, K0
    milestone review R10; ignored if another tour was opened meanwhile). A kept
    reference stays `mintedLevel` (so Finish writes the hosted file back
    byte for byte), the measurement becomes this visit's sighting, the
    line says "Code seen - its saved position stays, and this visit is
    lined up with it", and `setupHint` says "Saved position kept" rather
    than "replaces". `tourAuthoring/codeMeasured` logs which happened
    (`kept`). A failed identity hash measures nothing and says so; the
    level in hand is left as it was (it is never touched while the identity
    is derived, U3). A hosted
    level whose file cannot be read, or carries no geo, is not a
    reference: the measurement is, as before.
- **Automatic measuring** (UI round 1, U3; plan review #1; U3 milestone
  review #6, #7): there is no "Save the measured position" button. Each
  render classifies the code in view (`codeOutcome`), and the same answer
  feeds the line (`authorStatusLine`'s `ready`) and the measurement
  (`maybeMeasure`), so the line never claims a measurement that does not
  happen. Only a code detected within the last second (`FRESH_DETECTION_MS`)
  is measured: the render that opens the mint gate can come mid-walk, from
  a GPS fix, with the code long out of view, and the last stable pose then
  would be a code event at the wrong moment (the votes test "takes no
  automatic measurement while the code is out of view"). The next detection
  measures it. Nor is a code measured while its visit ends: the session
  still counts as live then, and each change of the teardown renders. While the
  error of a failed Finish holds the line, a live visit goes on measuring.
  What becomes of the code in view:
  - the code in hand, or one measured earlier in this visit (M4c-2):
    `measured`;
  - a measurement in flight, or a code still being read: `measuring`;
  - with a code in hand, another STORED code (or one not identified
    yet): `seen` - a sighting for the visit log; taking it in hand would
    change what this visit's objects are corrected through;
  - a new code is measured even past an unsaved code in hand (M4c-2):
    since M4c-1 a Finish writes every code of the book (the U3 milestone
    review's "Finish first" state is gone);
  - with no tour open: `seen` - the measuring policy
    (`autoMeasureAllowed`, the owner's extended D5) measures every code
    seen while a tour is open: another tour's, an unknown link, a QR naming
    no tour ("another anchor");
  - otherwise it is measured, once per visit and code (`autoMeasured`,
    cleared at the visit's end and when a measured print size is
    adopted), never during a Finish (`finishRunning`, `finish-status.ts`).

  A measurement that lost the gate is tried again; one the mint or the
  identity refused is not, and its reason becomes the panel's note (the
  only note a measurement writes - it clears none, and no failed
  Finish's line). It keeps the level in hand while its identity is
  derived (an emptied hand refused every placement in that window) and
  holds Finish off while it runs (`inFlight`). The once-per-visit rule
  replaces the tap's "measure again": the settle refines a code measured
  here through its own pick (D33), not through later sightings.

- **A printed size per code (M4c-3).** Each code is solved at the size
  adopted for it from the print-size offer, else the size its level
  stores (`physicalSizeM`: the book's saved level first - a code this page
  measured or restored keeps the size it was measured at when the field
  later changes, M4 milestone review #3 - then the hosted one), else the
  size field's. The controller asks
  `sizeFor(text)` when it fetches the code's level - before it solves the
  code - and the fused source, the mint, the measurement, the print-size
  check, the debug view and the placement record read the same size
  (`sizeOf(text)`, which resolves by the same rule when the controller
  has not fetched the code yet - the settle's re-mint asks it, M4
  milestone review #2). Adopting an offer sets ITS code's size and, as before,
  the field (the size new codes are solved at); a code the tour stores at
  its own size keeps that, and only the offered code's measurement is
  dropped - another code in hand stays. Its sightings of this visit no
  longer count for the code (`codes.forgetSightings`,
  `alignmentPicks.forgetCode`): they were solved at the old size (M5a
  milestone review #1). The alignment picks keep them, marked, for the
  visit's objects: a pin moved through the code before the adoption still
  settles through it (the 2026-10-08 field test, F2; owner decision D-F2).
  `reset()` forgets the adopted sizes when the tour closes.
- **Several codes in a visit (M4c-2)**: each measurement keeps its own
  pick (`noteMeasurement(atMs, levelId)`), and a stable sighting of a code
  NOT in hand - one measured in this visit, or a stored one - is noted to
  the picks as that code's event (`alignmentPicks.noteSighting`), never as
  the code in hand's sighting. The settle then ties each note to the
  nearest event of any code.
- **Each detection** records the event, feeds scan-to-open and the
  print-size check, evaluates the fused pose (after EVERY detection: the
  motion detector counts detections) and notes a stable sighting: the code
  in hand's (or any code's, with none measured) becomes the visit's
  sighting and re-places the earlier visits' objects; any code with a
  stored pose is also kept for the visit log. A text's level id is derived
  once (`qrCodeId`, async); without Web Crypto there is no sighting.
- **The creator pipeline's fused evaluations are counted** per code into
  `ctx.fusedTallies` for the `?debug=1` readout (plan §66), from the
  source's `onEvaluated`.

- **The print-size check** (QR size consensus plan S3a, `print-size-check.ts`):
  every detection feeds it (through the `estimateQrPrintSize` seam, so the
  e2e can show an offer); its offer renders in its own element, first in the panel,
  (`dom.sizeOffer`, with "Use" / "Keep"), because `status` is rewritten on
  every dispatch. **Adopting** writes the measured size into the size field,
  invalidates a position saved this session (`mintGeneration` bump,
  the code in hand emptied, draft meta re-written), ends the QR pipeline, clears the
  code's detections (`clearQrMarker` - solved at the old size) and starts the
  author pipeline again at the new size; a note says so until the code is
  stable again. While the check has no answer, the ready line asks for a
  sideways step (the mint is not held).

- **A stored code votes in a visit without GPS** (a creator indoors): the
  pipeline is the viewer's controller config (`buildViewerControllerConfig`)
  over the vote half `codeVotes` returns - the same stable-pose gate, vote
  budget, zero check, sixteen-vote ring, entry sink (soft trim) and
  moved-code veto the visitor votes through; there is no second voting path.
  Its `fetchLevel` answers a code the tour stores (`codes.references()`,
  hosted and draft) with the stored geo and the STORED printed size, which
  the stored pose was measured at, and every other code with the author's
  geo-less level, which never votes. No voting level (the code is then the
  author's level, at the size it is solved at) for: a code measured in this
  visit (its pose came from this visit's alignment, so its votes would only
  repeat it); a code whose print size was adopted (it is solved at that size
  from then on, in every visit); and every code once the visit is decided
  not to vote. A visit not decided yet gets the voting level, and the
  decision gates its votes frame by frame.
  - **Which visits vote** (`visitVotes`): decided once per AR visit, at the
    first frame of a stored code that can decide it. A codes-only start (the
    location refused, `ctx.codesOnly`) votes at once. Any other visit
    first waits for a device fix for `SCAN_GATE_ESCAPE_MS` (10 s, the
    visitor's GPS escape wait, reused) from the visit's start
    (`beginVisit`, through `seams.schedule`): an outdoor creator often
    points at the code within seconds of entering AR, and a visit lined up
    by the code can never improve its stored position. A device fix before
    the decision makes it a GPS visit (placing by GPS exactly as before); a
    wait that runs out without one makes the code line the visit up.
  - **What the creator sees during the wait:** nothing votes, so the
    placement stays closed and the readout is the plain GPS wait ("Pose
    stable - waiting for GPS alignment (0 of 3 fixes). Walk a few metres
    with GPS reception."); after the wait the code's votes land on its next
    stable frames and the line says the code places the visit.
  - **Not measured:** how long an outdoor phone takes to its first fix
    after entering AR. 10 s is the existing escape wait, not a fitted
    value; a phone slower than that, pointed at the code at once, is lined
    up by the code.
  - An adopted print size restarts the controller within the visit and
    keeps the decision and the entry's vote pieces (only the controller is
    disposed).
  - Measuring is separate and unchanged: it follows the readout's
    `canMint`, which needs three DEVICE fixes, so a vote-only visit mints
    nothing.

## Tests

Composed, through `wireCreatorSetup`: `fused-pose-wiring.test.ts` (the
pipeline, the fused pose, the measurement and its identity, Finish held
while one runs, a new print size), `authoring-settle.test.ts` (automatic
measuring, none while the visit ends, the classification, the sightings) and `creator-setup.test.ts`
(the size offer), `creator-code-votes.test.ts` (a stored code's votes:
which visits vote, a draft-only code, the placement gate, the quality
counts, the vote-only and mixed settles, the wait for a first fix with
fix arrival swept at 1, 3 and 9 s, a GPS visit's adopted size, the
creator's line when a stored code is ignored as moved). The sampled mutants of the regions "measuring", "size
offer" and "sightings" (`scripts/fixtures/creator-setup.mutants.json`) are
killed or judged equivalent.
