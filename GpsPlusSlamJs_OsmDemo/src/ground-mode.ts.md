# `src/ground-mode.ts`

## Purpose

How the ground is drawn: whether it is, and how it is coloured (plain, slope,
ramp, painted, natural), as one enumerated picker.

## Public API

- `GROUND_MODES` - the six modes in picker order: `cpu`, `cpu-slope`,
  `cpu-ramp`, `cpu-painted`, `cpu-natural`, then `none`. The picker is filled from this, so
  the two cannot drift.
- `GroundMode`, `GroundStrategy` (`"cpu" | "none"`),
  `GroundAppearance` (`"plain" | "slope" | "ramp" | "painted" | "natural"`).
- `DEFAULT_GROUND_MODE` - `"cpu-painted"`.
- `groundModeLabel(mode)` - what the picker shows: "painted ground",
  "natural ground", "plain ground", "height analysis (slope)", "height analysis (ramp)", "no ground".
  The names say which entry is the look and which ones read heights.
- `groundStrategy(mode)` - whether the mode draws the ground.
- `groundAppearance(mode)` - how the mode colours the ground.
- `groundShowsRamp(mode)` - whether the ramp material is used.
- `groundModeNamed(value)` - the mode an untrusted string names, or
  `undefined`. `natural` is short for `cpu-natural`. The four retired `gpu` names give their `cpu` twins.
- `parseGroundMode(value)` - narrows an untrusted string, falling back to the
  default.

## Invariants & assumptions

- **A mode, not a layer.** `ALL_LAYERS` means "things the scene can draw", each
  independently; these are one surface drawn several ways and exclude each
  other. The map's ground areas are content (the `plates` layer) and stay an
  ordinary layer, so they can be seen on the terrain or, with `none`, alone.
- **There is no `none-ramp` entry**, so nothing has to be greyed out.
- **The `cpu` prefix is a name that links and perf logs carry.** The ground
  could once also be displaced in the vertex shader, as four `gpu` modes. A
  link that names one opens the `cpu` mode with the same colouring, which is
  the same picture, without a warning.
- **The default is the painted ground**, which goes with the painted colour
  scheme (`colour-schemes.ts`) and the light that scheme brings
  (`painted-light.ts`). Slope and ramp are analysis modes; the ramp out-saturates the
  affordance grid, which must stay the loudest thing on screen.
- **The painted appearance** is the lit material smooth and matte with the
  framework's ground paint on (see `building-view.ts.md`, "The painted ground
  appearance").
- **The natural appearance** is the same smooth and matte surface drawn as
  meadow, field, wood and rock (`natural-ground-view.ts`), without the paint's
  mottling and in colours of its own. It needs more from the worker
  (`CityDetail.naturalGround`), so a switch to or from it paints the ground
  again; until then it is drawn without rock, gardens and rows.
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
leaving the scene with no ground and no explanation, a retired `gpu` name
losing its colouring, and a mode combining "no ground" with an appearance.
End to end,
`playwright-tests/` asserts that the picture changes on `none`, that the mesh
layers are not cleared with it, and that a link without a `ground` key boots
the painted one.
