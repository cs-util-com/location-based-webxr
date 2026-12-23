# `colour-scheme-switch.ts`

## Purpose

The colour-scheme dropdown: fills `#colour-scheme` from the table, shows a
switch in progress, ends it on the echoing mesh, reverts it when its own build
failed, and disables it in AR.

## Public API

`attachColourSchemeSwitch({select, status, initial, choose}) -> ColourSchemeSwitch`

- `show(name)` - the store's choice changed; the select follows.
- `meshDrawn(scheme)` - the whole city, built in `scheme` (absent = AR's) is
  drawn; ends the switch when it is the scheme being applied.
- `failed(failedScheme?)` - the rebuild will not come: the refresh got no data
  or a city build failed. Each call ends a switch in
  progress and enables the select; the choice stays,
  so the next pass builds it. Only when `failedScheme` is the scheme being
  applied (the worker's structured `failedBuild`, via the refresh cycle's
  `onBuildFailed`) does the select and the store go back to what is drawn.
  `main.ts` calls `failed(scheme)` from `onBuildFailed` and `failed()` from
  the store's `onDataFailed`, never for a notice of another flow (the terrain,
  a refused location): the rebuild goes on then, and the switch waits for it.
- `setArActive(active)` - disables the select with `AR_REASON` as its title;
  entering AR drops a pending switch (AR's pass builds its own scheme; the exit
  pass builds the choice).
- `pending()` - the scheme being applied, or `undefined`.

`RangeError` for an `initial` outside the table.

## Invariants & assumptions

- While a switch is pending the select is disabled and `status` reads
  "Applying <label>..."; both clear only on a mesh BUILT in that scheme, never
  on a mesh from a pass that was already in flight (the durable end state).
- An Overpass error, an abort or another scheme's failure leave the choice
  alone; the next pass carries it again.
- A revert dispatches the drawn scheme through `choose`, so the store, the
  link and the select agree with the screen again. The error itself goes
  through the page's toast (the existing error channel).
- A value outside the table (a tampered option) or re-picking the chosen
  scheme dispatches nothing.
- Every scheme is in the open list, the one the page opens in included, so
  the select can always show and offer what is drawn.

## Examples

```ts
const control = attachColourSchemeSwitch({ select, status, initial, choose });
control.meshDrawn(mesh.colourScheme); // once no cell is owed
control.failed(failedBuild.colourScheme); // the build in that scheme failed
control.failed(); // the refresh got no data
```

## Tests

`colour-scheme-switch.test.ts` (jsdom): the options and labels, none of them
hidden, the tampered value, the in-progress state and the echo rule, the revert rule, AR. The three
switch tests need a second scheme and run once the table has one (S5).

## The time-of-day blend

The dropdown offers `LOOK_CHOICES`: the schemes plus "By time of day"
(`timeofday`). The blend is one more choice: in progress until a mesh built as
the blend is drawn, like any scheme.
