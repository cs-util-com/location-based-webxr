# `src/sun-follow.ts`

## Purpose

The page's sun follower: the one place the 3D view follows the store's sun
(`selectSun`) and look weights (`selectLookWeights`), and the one holder of the
sun drivers' timers (`sun-driver.ts`). It replaced closures in `main.ts`, so
its rules run in the unit suite against the real store.

## Public API

- `createSunFollow(deps): SunFollow`, with `deps`:
  - `store` (the demo store), `view` (`SunFollowView`, the `BuildingView`
    members it drives: `drawsBlend`, `drawnScheme`, `setLookWeights`, `expectScheme`,
    `followMeshScheme`, `setSunAndLight`, `atNextFrame`);
  - `dialog()` (the light dialog, read late because it is created after the
    follower: `settings`, `defaults`, `touched`, `refresh`, `showDrawn`);
  - `sunAngles(instantMs, place)`, `showSun()` (paints the sun controls);
  - optional `showLight()`: called in every step once the view has the new
    light, so the page repaints what it reads back from the view (the
    draw-distance readout's haze start);
  - optional `drivers.clock` / `drivers.timelapse(seconds)` and `now()`, the
    test seams (the real drivers and `Date.now` by default).
- `SunFollow`:
  - `viewLight(settings)`: the light for the dialog's settings. A fixed
    build takes them as they are (`rigLightOf`); the blend mixes each look's
    light, the fields the viewer set kept (`lookLightSettings`,
    `blendLookLight`), by the store's look weights. A city under a map look
    (`mapLookOf`: `painted`, `oldtown`, `warmworld`) takes `paintedLight` with that look, by
    the store's `selectPaintedWeight`.
  - `step()`: THE SUN STEP now: one `view.setSunAndLight`, `showLight()`,
    the dialog's `showDrawn()`, `showSun()`, and the dialog's `refresh()`
    unless the timelapse plays.
  - `followMeshScheme(scheme)`: a full mesh arrived; the view follows its
    scheme with the store's weights, and when that turns the drawn city into
    the blend or back, or changes whose light the view takes (below), one
    step re-lights it.
  - `moveSun(instantMs)`: a hand on the time controls. Stops the driver,
    drops a pending sampled step, then dispatches `sunMoved`.
  - `placeMoved(place)`: a re-anchor. Keeps the driver. Under the real clock
    the sun goes straight to `clockInstant(now(), place)`; otherwise the
    sun's local time is kept (`relocate`).
  - `start(choice)`: tells the view the chosen scheme and weights
    (`expectScheme`), so the ground opens in the coming city's colour; stops any driver, records the kind in the store
    (`sunDriverChanged`) and starts it with the store's dispatch and state.
    Under a map look it steps once first: the boot set the dialog's
    light, the day's, and an evening link would glare until its city came.
  - `dispose()`: unsubscribes and stops.
- `SUN_STEP_TIMELAPSE_MS` (250): the timelapse's step interval.

## Invariants & assumptions

- **Which driver runs is store state** (`selectSunDriver`, `osm-store.ts`);
  the driver's stop function, the throttle and the queued frame task are
  resources and stay in the closure. Every stop puts `"none"` back.
- **A map look's light goes by the city on screen.** It is far from every
  other scheme's, so where `painted`, `oldtown` or `warmworld` is chosen or drawn, the light is the
  drawn scheme's (`view.drawnScheme`, the view's own record, so there is no
  second copy to drift): a switch to or from them changes the light when the new
  city arrives, not before, and an AR session, which always draws the `today`
  build, gets that scheme's light. Before the first city the chosen scheme
  counts. Between two other schemes the light follows the choice at once.
- **The city still to come is announced** at the start and at every change of
  the choice or the weights; the view ignores it once a city is drawn.
- **One store subscription**: new weights go to the view only while it draws
  the blend (`view.drawsBlend`, which is `CityLook.lookWeights !== undefined`,
  so it cannot drift from what is drawn); a new sun steps at once, or, while
  the timelapse plays, at most every 250 ms and once after the last move
  (the trailing throttle), queued with `view.atNextFrame` so the step's sky
  readback runs at the start of a frame rather than from a bare timer.
- **A hand wins over a driver, a re-anchor does not.** Without the drop in
  `moveSun`, a sampled step queued before the hand would run after it and
  repaint with the driver's last light.
- **No dialog readback while the timelapse plays**: `refresh()` is a GPU
  readback while the dialog is open, paid per step for a readout nobody reads
  while the sun runs. `showDrawn()` is a few DOM writes and runs at every
  step.

## Examples

```ts
const sunFollow = createSunFollow({
  store,
  view: buildingView,
  dialog: () => lightDialog,
  sunAngles: sunAnglesAt,
  showSun: () => showSunControl(),
});
sunFollow.start(sunDriver); // from the link: none, clock or timelapse
slider.oninput = () => sunFollow.moveSun(instantFromSlider());
```

## Tests

`sun-follow.test.ts` (fake view, dialog and drivers, the real store, fake
timers): the coming city announced at the start and at each change; the light for a fixed build and for the blend; a step at once with
the readout when no driver runs; the new light announced after every step,
to the page and to the dialog, once the view has it; the timelapse's sampled step queued into the
next frame, without the readout; the weights reaching the view only for the
blend; one step when the drawn city turns into the blend or back, or turns painted
or back; the old town drawn in its own look; the painted light by its own weight and by a pinned one, the drawn scheme's light
while another city is drawn, and the one step at a painted start; a hand that
stops the driver and drops its pending step; a re-anchor that keeps the
driver and the sun's phase, and under the clock goes to the clock's instant
there; no driver for none, and dispose stopping a running one. A hand
mutation pass killed: no stop in `moveSun`, `viewLight` ignoring
`drawsBlend`, the inverted timelapse check, an unconditional
`setLookWeights`, no dropped pending step.
