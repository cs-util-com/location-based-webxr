# gps-plus-slam minimal example

The smallest end-to-end consumer of
[`gps-plus-slam-app-framework`](../GpsPlusSlamJs_AppFramework/): a small Vite
app that boots `createSlamAppStore()`, then enters a **GPS + AR hit-test**
session. It is meant as a "hello world" in which the AR wiring is obvious; for
the next step up, a readable app with persistence, see
[`GpsPlusSlamJs_AnchorStarter`](../GpsPlusSlamJs_AnchorStarter/), and for the
full product the [recorder app](../GpsPlusSlamJs_RecorderApp/).

> **Live:** <https://gps.csutil.com/minimal/>

## Run it

```bash
# from the public repo root
pnpm install
pnpm --filter gps-plus-slam-minimal-example dev
```

Then open the printed URL **on an AR-capable device** (e.g. an Android phone
with WebXR / immersive-ar). On unsupported devices the button stays disabled
with an explanatory label.

## What you'll see (the contrast demo)

An "Enable GPS AR" button starts an immersive-ar session, and a reticle tracks
real-world surfaces under the screen centre. Once the first GPS fix has
arrived, **tap** to place two markers near the real-world spot you tapped:

- an **orange cube** parented to the GPS-aligned `scene` root with **no drift
  compensation**, the _intentional floater_. As SLAM tracking and GPS disagree
  over time, it visibly slides further away from where you placed it.
- a **green sphere** anchored with `createGpsAnchor` under `arWorldGroup`,
  placed exactly on the tapped point. It holds the tapped pose while it samples
  GPS (default bootstrap), then makes a single lazy correction to the GPS median
  **while out of view** (`snap-when-offscreen`: out of view where it is and where
  it would land), so it stays put from the user's point of view. It also
  corrects at once after a tracking frame switch and at a code lock. Later
  corrections move the whole AR view together, in one frame, rather than one
  object teleporting under the user's gaze.

The cube spawns a short fixed distance to the side, because a coincident pair
looks like a single object. A red line connects the two, so the pair and the
drift between them stay recognizable with several pairs on screen.

Taps before the first GPS fix are ignored with a brief "waiting for GPS…" hint.

## The two framework deltas (what a porting developer must not get wrong)

The example is a structural port of the stock three.js `webxr_ar_hittest`
example (button, AR session, reticle, tap-to-place). Adapting it to the
GPS-aligned framework forces two changes, and they are the whole lesson of this
example:

1. **App-rendered button.** Unlike three.js' `ARButton` (which injects its own
   DOM), the framework exposes the permission / enter-AR _sequence_ as a
   headless controller (`createEnableGpsArController`). The app renders and
   styles its **own** `<button>` over the controller's observable state.
2. **Parenting.** Placed AR content (here, the reticle and the green sphere) is
   added under `getArWorldGroup()` (AR-local space), **not** the GPS-aligned
   scene root (`getScene()`). This is the single most important line to get
   right.

## Layout

- [index.html](index.html): bare entry with the AR container (`#ar-root`), and
  in it the status panel and the "Enable GPS AR" button.
- [src/monitor-start.ts](src/monitor-start.ts): error reports of our own site;
  a copy sends nothing and can leave it out ([how](src/monitor-start.ts.md)).
- [src/main.ts](src/main.ts): WebXR glue, i.e. button wiring over the controller
  and the tap decision (verified manually on-device).
- Reticle: the framework owns both halves, the view-model
  (`visualization/hit-test-reticle.ts`) and the per-frame driver loop
  (`startHitTestReticle` from `gps-plus-slam-app-framework/ar`, which also
  reports taps via its `onSelect` callback).
- Unit-tested modules, each with a `*.test.ts` and a `*.ts.md` beside it:
  - [src/placement.ts](src/placement.ts): the tap-to-place view-model (the GPS
    gate and the deliberate scene-root floater).
  - [src/co-spawn.ts](src/co-spawn.ts): the geometry of the contrast pair, under
    their two different parents.
  - [src/connector-line.ts](src/connector-line.ts): the red line between them.
  - [src/status.ts](src/status.ts): pure formatter for the status text.
  - [src/status-panel.ts](src/status-panel.ts): writes the status and flashes
    the hints.
- [src/boot.test.ts](src/boot.test.ts): headless smoke test that the framework
  imports resolve and `createSlamAppStore({ NullStorageBackend })` boots
  (keeps CI AR-hardware-free).

The package declares only `gps-plus-slam-app-framework: workspace:*` as a
sibling dependency, so it also proves that a clean, anonymous `pnpm install` at
the repo root resolves the framework.
