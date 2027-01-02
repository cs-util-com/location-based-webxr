# light-dialog.ts

## Purpose

OsmDemo's light dialog: tunes the lighting live, reads the lit-surface
brightness and the heat-grid margin, and copies the result to paste back. A
DOM panel whose dependencies are passed in, so it is tested in jsdom without
WebGL.

## Public API

- `createLightDialog(deps): LightDialog`. It builds the panel hidden inside
  `deps.parent`.
  - `deps.opener?`: the button that opens it. It gets `aria-controls` and
    `aria-expanded`, and focus back on close.
  - `deps.initial`: the starting `LightSettings` (from the URL).
  - `deps.stated?`: the fields the URL stated (`parseLightLink`), kept on a
    scheme switch even where a value equals the scheme's default.
    This lasts one session: the URL writer states only fields that differ
    from the scheme's defaults, so after a reload a stated default is no
    longer in the link.
  - `deps.defaults?`: what Reset returns to, the colour scheme's light
    (`lightDefaultsFor`); the shipped look when left out.
  - `deps.drawn?(settings)`: what the view draws for the held settings
    (`SunFollow.viewLight` in `main.ts`). Never called while the dialog is
    created, so the page may create what it needs later. The held settings
    when left out.
  - `deps.onChange(settings)`: called on every slider `input`, on Reset and
    on `setDefaults`, except the haze visibility and the two sky balance
    sliders, which are applied on `change` (release).
    `main.ts` applies the settings to the view and writes the URL.
  - `deps.measure(withMargin)`: a `LightReadout` for the view as it stands:
    `litLuma`, `margin | null` (only measured when `withMargin`) and `view`
    (the ground mode's label). It may throw, for example while the heat
    grid is still building.
  - `deps.copyText(settings)` and `deps.writeClipboard(text)`: the Copy
    button. `deps.showError(message)` is the page's error channel for a
    failed copy.
  - `deps.nextFrame?`: runs a callback once the in-progress state has
    painted. The default waits for an animation frame and then a task,
    because an animation-frame callback runs before that frame's paint.
  - `deps.ambientOcclusion?`: `{ initial, onChange(on) }`. When given, the
    panel shows an "Ambient occlusion" checkbox (`#light-ao`) between the
    sliders and the readout. A change calls `onChange` at once (the page
    redraws one frame) and re-reads the brightness while open. It is not a
    light setting: `onChange(settings)`, Copy, Reset and the light link never
    carry it; the page keeps it in the store, and `?ao=off` seeds it.
  - `deps.noonLook?`: `{ initial, onChange(on) }`, the "Calm midday light"
    checkbox (`#light-noon`) after the AO's, with the same rules; `?noon=bright`
    seeds it.
  - `deps.buildingShadows?`: `{ initial, available, onChange(on) }`, the
    "Building shadows" checkbox (`#light-shadows`) after the AO's, with its
    note (`#light-shadows-note`). Switching recompiles every lit program,
    so it follows the async-UI rule: the change disables the box and says
    "Compiling shaders…" FIRST, then (after `nextFrame`, so that state has
    painted) calls `onChange(on)`, which resolves once the view drew with
    the new programs or rejects when they did not link. On success the box
    shows the new state; on a failure it shows the old one again and the
    reason goes to `showError` ("Could not switch the building shadows:
    ..."). Either way the box is enabled again, the note hidden and the
    brightness re-read while open. `available` false (the device's tier is
    off): the box is disabled and unchecked whatever `initial` says, and
    the note reads "Not available on this device". Not a light setting either: Copy, Reset and the link never
    carry it.
- `LightDialog`:
  - `open`, `toggle()` and `close()`. Opening shows the light drawn
    on every slider and readout (a release-applied thumb left uncommitted
    by a close mid-drag does not survive it), refreshes the brightness and
    focuses the first slider.
  - `refresh()`: re-reads the brightness when open. The page calls it on
    every sun move.
  - `showDrawn()`: repaints the sliders, readouts and notes with the light
    drawn now. Closed it does nothing, as opening repaints them all. The
    sun follower calls it in every step.
  - `settings` (the held ones), `defaults` and `dispose()`.
  - `touched`: the fields the viewer set (a copy), forgotten on Reset. The
    time-of-day blend keeps these in every look (`look-light.ts`).
  - `setDefaults(next)`: moves onto a new scheme's defaults
    (`rebaseLightSettings`: an untouched value follows, a set one stays),
    shows and applies the result through `onChange`. The page calls it on a
    colour scheme switch. The dialog remembers which fields the viewer set
    (the link's `stated` fields, those the initial settings state against
    the defaults, and every slider moved since), and passes them as
    `touched`, so a value that
    happens to equal one scheme's default still stays on the way back;
    Reset forgets them.
- `HEAT_GRID_MARGIN_BOUND = 5`: the bound that the check compares
  against.

## Invariants & assumptions

- **The element ids are the contract with the page and the e2e:**
  - `#light-dialog`;
  - `#light-<field>`, one range input per `LightSettings` field, with its
    range from `LIGHT_SETTING_RANGES` (the haze sliders come last:
    `#light-hazeVisibilityKm`, `#light-hazeStartRatio`, then the veil's
    `#light-hazeVeilLightness`, 0 = the sky's colour,
    `#light-hazeVeilTint` (b\*), `#light-hazeVeilTintA` (a\*) and
    `#light-hazeVeilRiseDeg`);
  - `#light-veil-note`, after the a\* slider: hidden unless the veil's
    lightness is held for its colour (`veilOf` gives a lightness other than
    the slider's), then naming the L\* shown and why (above the colour's
    run: the tone curve's knee or the screen's colours; below it: the
    screen's colours; inside it but off the 0.1 grid, which only a
    hand-written link states: the nearest lightness shown exactly). The slider keeps the asked value,
    so the URL still states it; the view never draws a colour other than
    the one named;
  - `#light-sky-note`, after the sky balance's b\* slider: hidden unless
    the cast leaves the screen's colours and a channel of its gain is
    clipped to 0 (the sliders' cool corner, where the red goes), then
    saying the sky is shown less cool than named; for the same reason as
    the veil's note;
  - `#light-ao`, the ambient occlusion checkbox (only when offered);
  - `#light-shadows` and `#light-shadows-note`, the building shadows
    checkbox and its note (only when offered);
  - `#light-readout`;
  - `#light-back`, `#light-check`, `#light-copy`, `#light-reset` and
    `#light-close`.
- **Held and shown settings are two things.** Held: the scheme's light plus
  what the viewer set; `onChange`, the link and Reset work on these. Shown:
  for a field nobody set, what the view draws (`deps.drawn`), rounded to two
  decimals; for a set one, the value as set. At a low sun the painted
  scheme's evening is drawn, and a slider showing the held day value would
  jump the picture at its first touch. Moving a slider sets that field only:
  the shown values of the others are never held.
  - One jump is left: the veil's strength has no slider. While the painted
    veil fades out, its lightness slider shows the full veil's value, and
    touching it draws the veil at full strength, as set.
- **A thumb being dragged is the hand's.** `showDrawn()` leaves the slider a
  pointer holds down, and one whose position is not the one last painted, so
  a running clock cannot pull it back before the release commits it. The
  position alone would miss a thumb dragged out and back. The end of the
  press repaints a slider that was left where it was. A touch that became a
  scroll (`pointercancel`) ends with its `touchend` or `touchcancel`: the
  page's scroll guard writes the old value back at that moment, after which
  the repaint keeps thumb and number together.
- **The gain ramp always rises.** A start dragged past the end moves the
  end, and the other way round, so the view never receives a ramp that
  `surfaceGainAt` refuses.
- **The haze visibility and both sky balance sliders are applied on
  `change` (release), not on `input`.** A new visibility rebuilds the sky's
  tables, which a drag applied on every step did at every whole km. A new
  sky balance re-bakes the environment synchronously (six cube-face renders
  and a PMREM pass; the rig's sky is not built with a staged rebuild), and
  `input` can fire several times a frame while dragging. Their `<output>`
  still follows the thumb on `input`. Every other value is cheap (uniforms,
  a fog distance) and stays live.
- **The brightness is read on `change` (release), not on `input`,** and
  without the margin's second render. Each reading is a full-frame readback.
- **The async-action rule from the root CLAUDE.md:**
  - The check shows "Measuring…" with the button disabled, measures after a
    paint, then shows the result, or "Could not measure: …" when the
    measurement throws. The button always comes back.
  - Copy shows "Copying…" and then "Copied" or "Copy failed". A failure
    also goes to `showError`. The write runs inside a promise chain, so a
    clipboard that throws before returning a promise (insecure origin) is a
    failure too, and the button is re-enabled either way.
  - A settings change after "Copied" sets the label back to "Copy": the
    claim was about the settings copied.
- **The margin applies to this view only.** The text names the ground
  mode. It is not the e2e sweep, which covers every sun point.
  It measures the view as drawn, forests included, so at a mapped
  wood it can read "below the bound": wooded scenes relax the heat-ramp
  loudness rule, and the e2e sweep in `scene-3d.spec.js` runs with the forests off (`?forests=off`) for that
  reason. The bound itself is unchanged.
- **Escape closes it from anywhere while it is open.** The listener is on
  the document and only while open, and it calls `preventDefault`: the dialog
  opens over the settings drawer, whose own Escape listener (`hud-panels.ts`,
  on `window`, so later) leaves a handled key alone. One Escape closes one
  layer. Focus returns to the opener only when it was inside the panel.
- **The back arrow** (`#light-back`, "Back to settings") closes it like Close
  does: it opens from the drawer's sun section, in the drawer's slot, so going
  back is the expected way out.
- **What the dialog does not do:**
  - On the fallback sky there is no scene environment, so "Sky light on
    buildings" has no effect there (`applyBuildingSkyLight` keeps three's
    own path).
  - On a phone it takes the drawer's slot over the map sheet. Tuning is
    meant for desktop.
- **Nothing under the panel shows through it.** It lies over the settings
  drawer, and the `plate` class alone is mostly transparent, so `index.html`
  puts the drawer's opaque base (`--hud-base`) under it, and under the other
  overlays that can lie over a panel (the details, the key list, the event
  picker, the AR offer). An overlay added later that can do so joins that rule
  and the `OVERLAYS` list in `playwright-tests/hud-layout.spec.js`.
- **A check box row holds its box and its label on one line**, by CSS alone:
  the rows share the class `light-row` with the sliders, whose label stands
  above the slider.

## Example

```ts
const dialog = createLightDialog({
  parent: el("scene"),
  opener: el("light-open"),
  initial: link.settings, // const link = parseLightLink(location.search)
  stated: link.stated,
  onChange: (s) => view.setLightSettings(s),
  measure: (withMargin) => ({
    ...view.measureLight({ withMargin }),
    view: "height analysis (slope)", // groundModeLabel of the store's mode
  }),
  copyText: (s) => describeLightCopy(s, drawnLight(s)),
  writeClipboard: (t) => navigator.clipboard.writeText(t),
  showError: (m) => toast.show(m),
});
dialog.toggle();
```

## Tests

- `light-dialog.test.ts` (jsdom) covers:
  - opening with the brightness; Escape from inside and from anywhere,
    marked handled; the back arrow closing it with focus back on the opener;
    focus in on open and back to the opener; `aria-expanded`;
  - a slider reaching `onChange` and showing its value;
  - the ramp kept rising in both directions;
  - the haze visibility and both sky balance sliders applied on release
    with their readouts live, the other values live on the drag;
  - the veil's sliders (L\*, b\*, a\*), off by default and applied live;
  - the held-veil note: shown with the held L\* above the knee and below
    the gamut, hidden once the colour can be shown as asked and on Reset;
    an off-grid link lightness named as drawn at its nearest tenth;
  - the clipped sky balance note: shown in the cool corner, hidden inside
    the screen's colours and on Reset;
  - opening on the committed settings after a thumb was left uncommitted;
  - with a view that draws another light: the drawn values shown and
    followed, only the moved field held, a set value shown as set until
    Reset, a dragged thumb left alone, a pressed one too until the press ends,
    the sun followed again after a scroll over a slider (with the real guard),
    no call during the creation, no repaint while closed;
  - the brightness alone on release, the margin only on the check;
  - `refresh()` while open and while closed;
  - Reset, to the shipped look and to a scheme's own defaults, and
    `setDefaults` carrying a set value onto the new scheme;
  - the check's in-progress state, its result on both sides of the bound,
    the ground mode, no grid, and a measurement that throws;
  - the default `nextFrame` measuring only after the frame's task;
  - Copy on success, on a rejected write and on a write that throws at
    once, with the reason sent to `showError`, and a stale "Copied" dropped;
  - the ambient occlusion checkbox: its initial state, the change reaching
    `onChange` at once with a brightness re-read, Reset leaving it alone, and
    no checkbox when the page offers none;
  - the building shadows checkbox: the in-progress state painted before
    `onChange` runs and held until it settles, the new state on success,
    the old state and the reason on a failure, the disabled state with its
    note where the device has no tier, and no checkbox when not offered.
- `playwright-tests/scene-3d.spec.js`, "the light dialog", covers:
  - the button, the `l` key and Escape;
  - each lever brightening June noon, the URL surviving a reload, and the
    view booting in the tuned look (the same brightness within 2);
  - the readouts' parity with the sweep's independent inline measures on the
    same view. Measured 2026-09-24: lit 65.0 vs 65.0 and 64.9 vs 64.9, margin
    5.31 vs 5.31 and 5.49 vs 5.49 (two runs), before the invented woods.
  - **the expected margin at that view, invented woods on:** the parity step runs at
    the boot state (June noon, ambient occlusion off, the fixture's mapped
    wood and the tint on), where the margin read 1.99 in every run on
    2026-11-15, below the bound by design (see "The margin applies to this
    view only" above). The test asserts it stays above 1, about half the
    measured value: a collapse of the heat grid's contrast (for example to
    0.2) fails, while ordinary look changes leave room. The dialog's verdict
    word is not asserted there; the unit tests hold it on both sides of the
    bound.
- `playwright-tests/hud-layout.spec.js`, on a phone upright, a phone on its
  side and a desktop: the open dialog covers no floating control, it and the
  other overlays have an opaque background colour, and each check box is on
  its label's line.
