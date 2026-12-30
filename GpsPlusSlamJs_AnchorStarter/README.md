# GPS-Plus-SLAM: Persistent Anchor Starter

The smallest readable app that shows what
[`gps-plus-slam-app-framework`](../GpsPlusSlamJs_AppFramework/README.md) is
for: a **GPS-anchored object that is visibly stable and persists across a page
reload**. The anchor lives in the page URL (`?show=`), so the link is also
shareable.

> **Live:** <https://gps.csutil.com/starter/> (the "Demo" on the landing page).

It is the middle rung of the example ladder:

- **trivial:** [`GpsPlusSlamJs_MinimalExample`](../GpsPlusSlamJs_MinimalExample/README.md)
  is tap-to-place in one GPS + AR session, with no persistence and no
  onboarding.
- **starter (this app):** one persistent GPS anchor with onboarding coaching.
- **full:** [`GpsPlusSlamJs_RecorderApp`](../GpsPlusSlamJs_RecorderApp/README.md)
  is the complete product (routing, scenarios, ref-points, replay, recording).

## What the user does

1. Go outside with an AR-capable phone. The app coaches you to **move around**
   until alignment is good enough (a "N% ready" meter).
2. Point the phone at the ground until a reticle ring appears on the surface
   (the "AR cursor"), then tap **Place** to drop the marker there, not at your
   own feet. Its coordinates are encoded into the `?show=` query param and the
   address bar updates in place.
3. **Reload the page** _or_ **share the link** with another person or a second
   device. Move around again to re-localise; the saved marker reappears at
   about the same place.

**How close it lands:** as close as GPS allows. The link keeps the position
measured when the marker was placed, error included, and every later visit adds
its own error, so two people can see the marker metres apart. A clear view of
the sky and walking until the meter says "Ready", before placing and before
looking, make the difference smaller.

## Run it

```bash
cd GpsPlusSlamJs_AnchorStarter
pnpm install
pnpm dev          # Vite dev server on http://localhost:5181
```

Open the URL outdoors on an **AR-capable phone** (e.g. Chrome on Android with
ARCore). On a device without WebXR or GPS the app shows a clear "open on an AR
phone outdoors" message instead of crashing; there is no simulation fallback.

## How it is structured

The app separates **framework wiring (don't touch)** from **your content
(replace)**.

- **Your content here:** [`marker.ts`](src/marker.ts.md) is the **single**
  place to edit. Swap `createAnchorMarker()` for your own `THREE.Object3D`
  and the persistence and anchoring keep working unchanged.
- **Pure, unit-tested logic** (copyable building blocks):
  - [`setup-state-machine.ts`](src/setup-state-machine.ts.md) is the
    pedagogical core: an explicit FSM for the sequential setup
    (cache-miss: place and save; cache-hit: relocalise and show).
  - [`url-anchor-state.ts`](src/url-anchor-state.ts.md) is the `?show=` codec
    and the single source of truth for the placed anchor. It encodes a minimal
    `{ a: [ { lat, lon, alt, n?, ui?, s?, r? } ] }` envelope, ready for several
    anchors, where each anchor carries an optional visualization style (`ui`),
    scale (`s`) and north-relative rotation (`r`). Decoding validates and
    clamps; a bad, empty or out-of-range param means "no anchor" and never
    throws. The codec is inline in this app rather than a framework helper, so
    you can copy it.
  - [`guidance-view.ts`](src/guidance-view.ts.md) and
    [`placement-view.ts`](src/placement-view.ts.md) are view-models that map
    the framework metric and the FSM to render-ready strings (the async-UX
    contract, in-progress then final, is tested here). The metric is the
    framework's `computeOnboardingGuidance`, so wording and thresholds stay
    consistent with the recorder HUD.
  - [`placement-decision.ts`](src/placement-decision.ts.md) is the gate for the
    Place press. The button is never disabled; the guidance meter and the
    banner only nudge the user to wait for good tracking. A press places
    the anchor when a reticle surface AND a GPS alignment are present, else it
    returns an actionable hint, like the MinimalExample's tap gate.
- **Error reports:** [`monitor-start.ts`](src/monitor-start.ts.md) reports errors from
  our own site only; a copy sends nothing and can leave it out.
- **Glue:** [`main.ts`](src/main.ts.md) composes these with `initAR`,
  `createGpsPositionHandler`, `createGpsAnchor`, the GPS and orientation
  watches, and two shared framework modules:
  - the hit-test reticle driver
    ([`ar/hit-test-reticle-driver`](../GpsPlusSlamJs_AppFramework/src/ar/hit-test-reticle-driver.ts.md)),
    which places under the AR cursor as in the MinimalExample;
  - the capability decision and its message
    ([`ar/capability-checker`](../GpsPlusSlamJs_AppFramework/src/ar/capability-checker.ts.md)),
    for which `main.ts` supplies the app-specific `contextLabel`.

## Test

```bash
pnpm test           # full gate: static checks + unit tests + Playwright e2e
pnpm run test:core  # static checks + unit tests only (no browser)
pnpm run test:e2e   # Playwright e2e suite only
```

`test:e2e` rebuilds the consumed framework `dist/` first, so Vite never serves
a stale bundle. The suite boots the app in headless Chromium, which has no
WebXR: a smoke test covers the start screen, the hidden guidance and placement
panels and the capability message, and the full flow (place, reload, restore,
copy the link) runs over a DEV-only test seam that is stripped from production.
See [`playwright-tests/README.md`](playwright-tests/README.md).
