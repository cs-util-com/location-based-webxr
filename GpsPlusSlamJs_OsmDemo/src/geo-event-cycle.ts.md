# `geo-event-cycle.ts`

## Purpose

Owns the demo's geo-event action end to end: capture intent, call the worker,
publish the result to the store, republish the work the search did, and report a
failure without destroying the map.

## Public API

- `createGeoEventCycle(options): (requested?: number) => Promise<void>` — builds
  the action. Position and category come from the store; `requested` is an
  explicitly picked local instant (W6), absent for a plain press. It **never
  rejects**: its caller is a DOM listener, where a rejection would be unhandled.
  - `store`, `actions` — the demo store and its slice actions.
  - `worker` — narrowed to `call("geoEvent", { position, category, now })`, so a
    test can fake it without a `Worker`.
  - `setBusy(boolean)` — the one thing here that is not store state, because "a
    request is in flight" is a property of this cycle rather than of the data.
    `main.ts` wires it to the button's `disabled` **and** its label, since the
    label is derived from `(busy, position, geoEvent)`.
  - `republish()` — publishes a fresh snapshot. Wired to `refresh` from
    `refresh-cycle.ts` (DEC-W1a).
  - `now?` — the clock for a search with no requested time, defaulting to
    `Date.now`.
  - `onStats?(stats)` — what the search cost (W7). A callback rather than store
    state: the counters describe one run of an algorithm, not anything a view
    draws, and the store would make them persistable and devtools-serialised for
    a diagnostic line.

### Error modes

- **The search rejects** → `nonFatalError("geo-event failed: …")`, and the
  previously found event stays published. Deliberately **not** `fetchFailed`,
  which would clear the snapshot and all three selections (DEC-W2a).
- **A map tile did not load** (`missingTile` in the answer) →
  `nonFatalError("geo-event incomplete: …")`. Without a pick the previously found
  event stays and nothing is republished; with one (a neighbour's), it is
  published, and the message comes after the refresh, so that it does not replace the
  toast of the quest. A category that was left meanwhile gets no message.
- **The republish rejects** → `nonFatalError("geo-event republish failed: …")`,
  with the search's own result left standing. Unreachable with the real wiring,
  because `latestOnly` never rejects — which is why it has a test.
- **Nothing was found, with all map loaded** → not an error. The empty event is published like any
  other, which is what takes the previous search's markers down and lets the
  label say "No event nearby · searched 7 tiles".

## Invariants & assumptions

- `position` and `category` are read **once, at dispatch**. The category is what
  the answer is compared against on arrival; the position is not used for the
  label at all any more, because the label re-derives from the current one.
- An answer whose **category no longer matches** the store is dropped without
  publishing. `categoryChanged` has already cleared the field, so publishing
  would silently refill it with the previous category's answer.
- The **position is not** re-checked. A geo-event is a pure function of tile and
  time, so it stays true after the user moves — walking towards it is the point.
- **A requested instant turns the overlap window OFF.** `nextEventTime` shifts
  the instant forward by `overlapMinutes` BEFORE rounding, so the production
  default of five turns a request for 18:00 into the 18:15 slot. Right for "find
  me one now" — do not send me to a spawn about to move — and wrong for an
  explicit pick. A plain press omits the field entirely rather than sending five,
  so the default lives in exactly one place.
- **The cost is reported even for a superseded search**, because the work still
  happened: those chunks were scored and those climbs ran. Omitting them would
  under-report exactly the case where the demo feels slowest.
- **A requested instant turns the overlap window OFF.** `nextEventTime` shifts
  the instant forward by `overlapMinutes` BEFORE rounding, so the production
  default of five turns a request for 18:00 into the 18:15 slot. That is right
  for "find me one now" — do not send me to a spawn about to move — and wrong for
  an explicit pick. A plain press omits the field entirely rather than sending
  five, so the default lives only in `nextEventTime`.
- **The cost is reported even for a superseded search**, because the work still
  happened: those chunks were scored and those climbs ran. Omitting them would
  under-report exactly the case where the demo feels slowest.
- `setBusy(false)` runs in a `finally` around the **search only**, before the
  republish. The label reads "Finding…" while busy, and holding that across the
  ~1.9 s refresh would show it over markers already drawn. The refresh announces
  itself through `fetchStarted` instead. Pinned by an invocation-order assertion.
- Nothing here touches Leaflet or the DOM. `main.ts` subscribes to `geoEvent`
  and draws it; that is the only place the map layer is written.

## Examples

```ts
const findGeoEvent = createGeoEventCycle({
  store,
  actions,
  worker,
  setBusy: paintGeoEventButton,
  republish: () => refresh(),
});
geoEventButton.addEventListener("click", () => void findGeoEvent());
```

## Tests

`geo-event-cycle.test.ts` — cases against a fake worker held open by hand:
the request payload, the publish, both edges of the busy state and its ordering
against the republish, the empty-result publish, the non-blanking failure
channel, a thrown non-`Error`, the dropped stale answer, the republish on
success, its absence after a failure or a drop, the separated republish failure, and a
map tile that did not load: without a quest, with one, and after a change of the
category.

Around it: `event-label.test.ts` covers the derived label (including that it
re-reads as the user walks), `osm-view-slice.test.ts` covers when the store
clears the event, and `map-and-cells.spec.js` covers the button-to-map wiring
and that a category change takes the markers down.

## `onFound`, and where it must sit (2026-08-19)

The options gained **`onFound?(event)`** — called with a quest the search
actually produced. It drives the toast announcement and the map pan.

**It fires AFTER the supersession guard, beside the store dispatch, and that
placement is the contract.** The first version called it the instant the RPC
resolved, twenty lines earlier — so a search abandoned by a category change
still panned the map to the old category's winner and announced it, while the
store correctly refused to publish it. Anything with a user-visible side effect
belongs on the same side of that guard as the dispatch it agrees with.

It is not called when the search fails: the previous quest deliberately stays
published, and announcing it again would report a stale result as new.

**The caller wraps this cycle in `latestOnly`** (`main.ts`), because the
picker is live during a search (DEC-U13) and `worker.call` has no coalescing of
its own — two presses would otherwise produce two RPCs that both dispatch, in
completion order. Any label quoted above as the button's text is stale; see
`event-label.ts.md`.
