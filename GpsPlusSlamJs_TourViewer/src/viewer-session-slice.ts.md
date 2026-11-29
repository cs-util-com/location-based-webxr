# viewer-session-slice.ts

## Purpose

The open tour's status in the page's store (`viewerSession`): whether an
open is running, whether a tour is open, whether its `tour.json` was read,
and what the creator's panel calls it. It replaces the session object's
`tourManifestStatus` and `tourLabel` fields and the open path's private
in-flight flag. Registered by `createTourViewerStore`, so the phone pages
and the desktop editor's store both have it; only the phone's open path
(`archive-open.ts`) writes it.

## Public API

- `viewerSessionReducer`, `viewerSessionActions`:
  - `opening()` - an open started (after the leave question, before any
    await).
  - `opened({ label })` - the running open holds its session: the tour is
    open, its manifest pending. Ignored unless an open is running.
  - `failed()` - the running open failed.
  - `settled()` / `broken()` - the open tour's `tour.json` read (or is
    absent) / did not read. Ignored unless a tour is open with its
    manifest pending.
  - `tourClosed()` - no tour open; an open still running keeps running.
    With no tour open it returns the state unchanged (every open closes
    the tour before it, most often none).
- `type ViewerSessionState` - `{ opening, status: "none" | "open",
manifest: ManifestStatus, label }`; `type ManifestStatus` -
  `"pending" | "settled" | "broken"`.
- Selectors over the page's state:
  - `selectManifestStatus` - the finish, the placement, the readout, the
    AR entry, the visitor's stations and the content placement wait on it;
  - `selectTourLabel` - the creator's readout ("Tour: ...");
  - `selectIsOpening` - an open in flight, which step 4's scan-to-open
    reads (a scan never starts a second open);
  - `selectTourOpenOrOpening` - the start question's `tourOpen` (the
    starter is not saved over a tour being opened);
  - `selectSettledTourOpen` - a tour open with its manifest read: the
    visitor's "not finished yet" contact line (`main.ts`).

## Invariants and defensive measures

- `opening` is its own field, not a status value: an open closes the tour
  before it while it runs, and that close must not end the open.
- A manifest answer reaches only an open tour still waiting for it; a
  second answer, or one with no tour open, changes nothing.
- A close always leaves the empty state (status none, manifest settled,
  label null) whatever came before, except `opening`.
- A stale open is guarded by the open path, not here: a superseded open
  dispatches nothing (`tour-events.wiring.test.ts`).
- Never saved and not recorded: no `viewerSession/*` action is among the
  page's persisted prefixes.

## Examples

```ts
store.dispatch(viewerSessionActions.opening());
store.dispatch(viewerSessionActions.opened({ label: "tour.zip" }));
store.dispatch(viewerSessionActions.settled());
selectManifestStatus(store.getState()); // "settled"
```

## Tests

- `viewer-session-slice.test.ts` - each action's rule, the selectors; a
  close of no tour keeping the state object.
- `viewer-session-slice.property.test.ts` - over any sequence of the six
  actions: `settled` and `broken` change the state only while open and
  pending; a close gives the empty state except `opening`; `opening`
  holds exactly between an `opening` and the next `opened` or `failed`;
  a label is held only while a tour is open.
- `tour-events.wiring.test.ts` - the open path's dispatches in order
  among the views' calls, and a closed tour's late manifest settling
  nothing for the next tour; `test-support/open-tour.ts` (`tourManifestIs`)
  is how other tests put a tour into a status.
