# `visualization/survey-point-visualizer.ts`

## Purpose

Draws official boundary points into the AR scene: a magenta cone standing on its tip at each point, and one label above the nearest.

## Public API

- `new SurveyPointVisualizer(scene)`: the scene is handed in; the symbols go into it, not into `arWorldGroup`, because they are placed by GPS.
- `sync({ points, zero, groundY, camera })`: makes the scene show exactly these points, their tips at the height `groundY`. `camera` is the camera's place in the scene (x north, z east).
- `clear()`: removes the symbols and the label, and frees the label's texture.
- `surveyPointLabel(point) -> string`: for example "Boundary stone, surveyed to 3 cm", or the kind alone without a known accuracy class.

## Invariants and assumptions

- **It keeps only its meshes and the label.** Which points, from where and at what height is decided by [`wire-survey-point-display.ts`](../survey-points/wire-survey-point-display.ts.md).
- **The label** stands above the nearest symbol within 20 m of the camera, seen from above. One label is no list; 200 could not be read.
- **Nothing the service sent is written:** the text comes from the app's own tables (`survey-point-codes.ts`).
- **Color:** the other markers near the ground are red, green, yellow, cyan or blue. The sun marker is magenta too, but it hangs in the sky and needs `?debug=1`.
- The cones share one geometry and one material (`sync-gps-anchored-meshes.ts`).
- The label's size is a single value, not yet tried outdoors.

## Example

```ts
const visualizer = new SurveyPointVisualizer(scene);
visualizer.sync({ points, zero, groundY: 98.5, camera: { x: 0, z: 0 } });
visualizer.clear();
```

## Tests

- `survey-point-visualizer.test.ts`: the symbols' place and color, the label's choice, range and text, and the clean-up.
