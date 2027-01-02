# `visualization/measurement-visualizer.ts`

## Purpose

Draws the measurements into the AR scene: points, lines with their lengths, areas, and the rays of the point being aimed at.

## Public API

- `new MeasurementVisualizer({ parent, isAiming })`:
  - `parent`: its local space is the odometry frame (NUE).
  - `isAiming()`: the crosshair is on the screen, so labels over it fade.
- `show(view)`: makes the scene show exactly this `MeasurementsView`.
- `dispose()`: removes everything.

## What it draws

- White points, orange lines and areas, all with a dark edge for pale walls. A weak point is pale orange, a point that is being measured again is hollow.
- A label on each length with its error ("1.87 m ± 3 cm"), and on an area with the name of its size ("Level 4.00 m²"). Height difference and level distance are on the card only.
- What crosses a move of the tracking is grey with a question mark, and a length there shows no error, because the drift between its ends is not known.
- Everything shows through walls, so a point can be checked from every side.

## Invariants and assumptions

- **Points, labels and lines keep their size on the screen.** An empty mesh that is drawn first gets the camera of each picture, live and in a replay alike, and fits them. In an AR session the renderer counts in device pixels, so line widths are scaled by them; without that they would be about a third as wide on a phone.
- **A new root for each drawing.** The correction of a relocalization moves an object it knows, while the places of the view are already the corrected ones. A root that is placed anew is not moved again.
- A failure while fitting is swallowed: a throw there would keep the whole scene from being drawn.
- Its materials are kept until `dispose()`, so a shot during a recording builds no shader anew.
- Labels are canvas textures and are kept from one drawing to the next as long as their words stay.

## Example

```ts
const visualizer = new MeasurementVisualizer({ parent, isAiming: () => false });
visualizer.show(selectMeasurementsView(store.getState()));
```

## Tests

- `measurement-visualizer.test.ts`: places, words, sizes, what is left behind.
- `label-layout.test.ts`: where labels go.
