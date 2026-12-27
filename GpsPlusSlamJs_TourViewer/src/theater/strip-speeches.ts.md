# strip-speeches.ts

## Purpose

What lies over the lanes of the open strip: speeches with their sound, grips and handles, the gap that is changed, the time marks, and the number of a pull. It draws what it is given and decides nothing.

## Public API

- `createSpeechLayer(camera, loudnessOf, nudge) -> SpeechLayer`
  - `ruler`, `spans`, `badge` - elements for the host to put above the lanes, over all of them and over the time marks.
  - `build(lanes, play)` - makes the speeches of `play` in the `run` of each lane. `isBuiltOf(play)` - whether it has the same ones.
  - `place(play, marks)` - puts all of it where it belongs in the view of `camera`.
  - `nudge(speech, byS)` - a key was pressed on a speech: arrows for 0.1 s, page keys for 1 s.
- `drawing(path, width)` - the outline of `sound-shape.ts` as a picture.
- None throws.

## Invariants & assumptions

- **The sound of a speech is worked out once**, for all of it that was found. A crop only covers a part of it, so it is uncovered under the finger.
- What was cropped is pale, and seen as long as the speech has its handles, not only while they are pulled: so one sees that there is something to take back.
- Sliding the lanes places no speech anew: only the `run` of each lane moves, which the host does.
- The gap is marked over all lanes from voice to voice, with red stripes where two talk at once. A crop has no gap of its own.
- The number of a pull never leaves the lanes.

## Example

```ts
layer.build(lanes, editor.play());
layer.place(editor.play(), {
  picked: null,
  held: null,
  spot: null,
  words: null,
});
```

## Tests

- `timeline-strip.test.ts` - speeches in their places, what moves along, the number and the stripes, a crop, and a key.
