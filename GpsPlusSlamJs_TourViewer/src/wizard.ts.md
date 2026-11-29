# wizard.ts

## Purpose

The creator's guided setup (guided-setup plan §2.7): the steps as
collapsible sections with one open at a time, advanced by the flow's events
(tour opened → print; code hung → measure; Finish → done), plus the starter
zip download (step 1) and the "open as a visitor" launch link (the tester's
way into the visitor path).

**SIX steps since polish round M2**
(`GpsPlusSlamJs_Docs/docs/2026-10-11-0049-tour-viewer-polish-round-plan.md`):
1 where the tour lives (`host`, the tiles of `host-picker.ts`), 2 the link
(`link`, checked by itself, `link-check.ts`), 3 print, 4 hang, 5 create
(`measure`, "Create the tour" on the page) and 6 done (`done`, the saved
file and the replace steps, opened by the Finish - the owner's B9). The flow
rework (second testing session, F10) had folded the download and the replace
instructions into the AR step; step 6 gives them a page of their own again.

A creator's first step depends on the stored host (`tour-host.ts`): none
chosen opens `host`, a stored choice opens `link`.

## Public API

- `wireWizard({ mode, dom, packStarter, download, setTimeout?, clearTimeout?, stepStore?, arSessionActive? }): Wizard`
  - `Wizard.openStep(step)` opens one step and collapses the others -
    EXCEPT while `arSessionActive()` is true, when it forces `measure` open
    and changes nothing else (see the invariants).
  - `Wizard.presentTour(url, { prefer? })` sets and shows the launch link
    (raw form) and, for a creator, opens a step: the one remembered for
    this tour, else `prefer` (step 4's scan asks for `measure`), else
    the print step. A tour opened while an AR session runs is remembered
    as reached in step 4 even though the page does not change
    (scan-to-open plan §9 #12).
  - `Wizard.presentLocalTour(step)` - a tour opened from a file: no link,
    so the launch link hides, no step is remembered, `hosted()` turns
    false, and (creator only) `step` opens - `measure` for the start
    question's "start on this phone" and a step-5 open, else `print`.
  - `Wizard.presentNoTour()` - the open tour closed: `hosted()` false,
    the launch link hidden.
  - `Wizard.hosted()` - whether the open tour came from a link. The map
    (`setup-stations.ts`) marks printing and hanging done only then, and
    step 6 offers "Make your code now" (`start-question.ts`) when not.
  - `Wizard.onTourChange(listener)` - `listener` runs after every change
    of the open tour (a creator's `presentTour`, `presentLocalTour`,
    `presentNoTour`), so a reader of `hosted()` redraws even when no step
    toggles (a close changes no step).
  - `Wizard.presentLaunchUrl(launchUrl)` re-points the link at the PRINTED
    payload once a code is generated (`launchHrefFromPrintedUrl`: the
    printed URL's query on the viewer's origin), so the tester decodes what
    a scan decodes (M2 review #10).
  - Opening `measure` scrolls `dom.measureSection` into view; a step opened
    by hand (`toggle`) closes the others.
  - `dom` is structural: `steps` (collapsible nodes by name - `measure`
    among them since F4), `hangDone`, `starterButton`, `visitorLink`,
    `measureSection` (the same element as `steps.measure`, reached through
    a second field because scrolling and disclosing are different
    capabilities and each unit test fakes its own).
- `WIZARD_STEPS` (`host`, `link`, `print`, `hang`, `measure`, `done`),
  `type WizardStep`.
- `remapLegacyStep(raw)` - maps the retired `finish` / `replace` step names
  onto `measure`. Applied to the RAW stored string, BEFORE
  `parseWizardStep`, which rejects anything outside `WIZARD_STEPS`: a remap
  on the other side of the parse could never fire, and every creator who
  had reached step 5 would silently restart at step 2.
- `visitorLaunchHref(url, debug?)` → `?qr=<encoded url>`;
  `launchHrefFromPrintedUrl(launchUrl, debug?)` → the printed URL's
  `?qr=…&n=…` query, or null for a URL without `qr`. With `debug` (the
  page's `?debug=1`, `wireWizard`'s `debug` dep) both append `&debug=1`,
  so the visitor opened from the creator page keeps the QR readout (plan
  §67 #2: `presentLaunchUrl` overwrites the link once a code is generated,
  so both producers carry it).
- `STARTER_LABELS` - the starter button's idle/busy/done/cancelled/failed
  labels, and the SHARE route's own four (`idleShare`, `busyShare`,
  `doneShare`, `notShared`). Two sets rather than one, because "downloaded"
  is simply false of a file handed to a share sheet, and `notShared` must
  not say the creator cancelled - the Web Share API reports a cancelled
  sheet and a failed share as the same error (async-UI rule).
- `wizardStepKey(url)`, `parseWizardStep(value)` - the step key and the
  tolerant parser (the last-url key is module-private); `WizardStepStore`
  is the `getItem`/`setItem` slice of `localStorage`;
  `Wizard.rememberedTourUrl()`.

## Invariants & assumptions

- At most one step is open at a time.
- **Step 4 is never collapsed while an AR session is live.** Its content is
  `#ar-root`, the DOM-overlay root, and a collapsed `<details>` renders
  nothing - so a collapse mid-session blanks the overlay on a phone, where
  nothing in CI can see it. `index.html` hides the summary during a session
  (which stops a tap and the keyboard); THIS module stops the rest, because
  `open` is assigned directly from the print panel's `beforeprint`, its
  print button and its `presentTour`, and from the size-error path in
  `creator-setup.ts` - a `Ctrl+P` was enough to reach one of them. Pinned
  as a property: no sequence of `openStep` calls closes it.
- Visitor mode opens nothing here and registers **no toggle listeners**:
  the visitor page opens step 4 itself (`visitor-screen.ts`), and a
  listener would turn that into `openStep("measure")`, whose scroll takes
  the consent copy off the top before the visitor has read it.
  `presentTour` still sets the link.
- The starter button is disabled while packing and handing the file off,
  shows the outcome (downloaded or shared / not saved or not shared when
  nothing left the page / failed), and reverts after 3 s; a re-click cancels a pending revert. Its
  idle label is applied when the wizard is wired, not only by the revert
  timer - renaming the constant alone used to leave the old words on screen
  until after the creator's first click.
- The reached step is remembered per hosted url in the injected `stepStore`
  (`localStorage`; key `tour-viewer.wizard.<url>`) and the last opened url
  under a module-private key; `presentTour` lands on the remembered step (a
  remembered `done`, or a retired `finish` / `replace`, resumes at
  `measure`: the rebuilt zip does not survive a reload), `rememberedTourUrl()` is what `main.ts` prefills the
  link input with (M6). Every store access is guarded: blocked site data or
  a sandboxed context falls back to step 2 (a private window has a working
  session-scoped store). Only a creator writes. The memory is write-only
  and outlives the Storage section's cache on purpose: the cache is bytes,
  the step is where the creator got to; a wrong step is one tap away and
  needs no control.
- `stepStoreOrUndefined(read?)` - the browser's store behind a try/catch:
  `localStorage` is a getter that throws where site data is blocked, and
  `typeof` does not protect against that (M6 review #1).

## Examples

```ts
const stepStore = stepStoreOrUndefined(); // undefined where blocked
const wizard = wireWizard({
  mode,
  dom,
  packStarter: buildStarterZip,
  download: shareOrDownloadZip,
  canShare: canShareZip,
  arSessionActive: () => arSessionLive(arController.getState().status),
  ...(stepStore === undefined ? {} : { stepStore }),
});
if (mode === "creator") linkInput.value ||= wizard.rememberedTourUrl() ?? "";
// One of the `ArchiveOpenCalls` that `wireTourEvents` (`tour-events.ts`) builds:
presentTourForPrint: (url, origin) => {
  print.presentTour(url);
  wizard.presentTour(
    url,
    origin === "measure-step" ? { prefer: "measure" } : {},
  );
},
```

## Tests

`wizard.test.ts` - creator/visitor boot state, the one-open-step property
over random step sequences, the two advances, the starter button's three
outcomes with an injected timer plus both share outcomes, the launch link round trip (property), the
AR-session rule (a property that no `openStep` sequence closes step 4, plus
a session that begins with another step open), the step-4 open preference
and a remembered step still beating it, and the remembered step (M6):
landing on it, a throwing store, the parser (property plus the real
inputs), per-url keying, a stored step 5 or 6 resuming at 4, a visitor
never writing and never registering a toggle listener, and the store probe
surviving a throwing getter. The e2e "the setup remembers the step" covers
the reload with the prefilled link, and "step 4 asks for the tour link"
covers the preference through the composed page.
The "six steps (polish round M2)" block covers the first step by stored host
(`host` without, `link` with) and a remembered
`done` resuming at `measure`; `playwright-tests/setup-flow.spec.js` covers
the first visit end to end.
