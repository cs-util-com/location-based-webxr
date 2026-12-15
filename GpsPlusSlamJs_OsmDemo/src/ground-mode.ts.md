# `src/ground-mode.ts`

## Purpose

How the ground is drawn: which path displaces it (CPU, GPU, or no ground) and
how it is coloured (plain, slope, ramp, painted), as one enumerated picker.

## Public API

- `GROUND_MODES` - the nine modes in picker order: `cpu`, `cpu-slope`,
  `cpu-ramp`, `cpu-painted`, the same four for `gpu`, then `none`. The picker
  is filled from this, so the two cannot drift.
- `GroundMode`, `GroundStrategy` (`"cpu" | "gpu" | "none"`),
  `GroundAppearance` (`"plain" | "slope" | "ramp" | "painted"`).
- `DEFAULT_GROUND_MODE` - `"cpu-painted"`.
- `groundModeLabel(mode)` - what the picker shows: "painted ground", "plain
  ground", "height analysis (slope)", "height analysis (ramp)", the GPU
  variants with "GPU" in front, "no ground". The names say which entry is the
  look and which ones read heights.
- `groundStrategy(mode)` - which displacement path the mode drives.
- `groundAppearance(mode)` - how the mode colours the ground.
- `groundShowsRamp(mode)` - whether the ramp material is used.
- `groundIsOrderable(strategy)` - whether a click on the ground yields a
  destination worth trusting. **Only `cpu`.** The raycaster reads the position
  buffer and only the CPU path writes displacement into it, so under `gpu` a
  ray meets a flat plane while the user looks at a shader-displaced one. The
  destination is taken as `x`/`z`, so the error is horizontal (roughly
  `relief / tan(elevation)` on an oblique click). `none` is refused because
  there is nothing on screen to click.
- `parseGroundMode(value)` - narrows an untrusted string, falling back to the
  default.

## Invariants & assumptions

- **A mode, not a layer.** `ALL_LAYERS` means "things the scene can draw", each
  independently; these are one surface drawn several ways and exclude each
  other. The map's ground areas are content (the `plates` layer) and stay an
  ordinary layer, so they can be seen on the terrain or, with `none`, alone.
- **The two axes stay independent**, so the list holds every pair. Choosing an
  appearance never chooses a strategy silently, and there is no `none-ramp`
  entry, so nothing has to be greyed out.
- **The default is the painted ground**, which goes with the painted colour
  scheme (`colour-schemes.ts`) and the light that scheme brings
  (`painted-light.ts`). It is on the CPU path because only that ground can be
  clicked. Slope and ramp are analysis modes; the ramp out-saturates the
  affordance grid, which must stay the loudest thing on screen.
- **The painted appearance** is the lit material smooth and matte with the
  framework's ground paint on (see `building-view.ts.md`, "The painted ground
  appearance").
- **Every mode is in the open list**, so the picker can always show and offer
  what is drawn.
- **`parseGroundMode` falls back rather than throwing.** The store holds the
  mode as a plain `string` (the framework may not name a demo type) and a link
  can name it, so the input is untrusted.
- **The default must be applied explicitly at boot.** A store subscription
  fires on change only, and the default is not `GROUND_MODES[0]`, so `main.ts`
  calls `applyGroundMode` once at startup.

## Examples

```ts
for (const mode of GROUND_MODES) picker.append(optionFor(mode));

const ground = parseGroundMode(store.getState().osmView.groundMode);
buildingView.setGroundDisplacement(groundStrategy(ground));
buildingView.setGroundAppearance(groundAppearance(ground));
```

## Tests

`ground-mode.test.ts` covers the ways this fails silently: an unknown value
leaving the scene with no ground and no explanation, a retired value still
falling back, both strategies keeping every appearance, and no mode combining
"no ground" with an appearance. End to end, `playwright-tests/` asserts that
the picture changes on `none`, that the mesh layers are not cleared with it,
that the picker offers exactly the nine entries, and that a link without a
`ground` key boots the painted one.
