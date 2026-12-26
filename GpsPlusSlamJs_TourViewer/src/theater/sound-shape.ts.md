# sound-shape.ts

## Purpose

How loud a take is over its time, as one shape that is drawn in its block of the strip: the person sees who speaks when, and finds a pause at a glance.

## Public API

- `soundShape(loudnessAt, lengthS) -> { path, width }` - the `d` of an SVG path in a box `width` wide and `HIGH` high, to be stretched over the block. `loudnessAt(t)` gives 0 to 1 for each second of the take (`voice-loudness.ts`). Never throws.
- `HIGH`, `MOST_STEPS`.

## Invariants & assumptions

- It stands on the lower edge. A step is as high as the mean loudness in it.
- **A pause is one flat line**, 8 % high so that it is seen: what is so soft that the figure keeps its mouth shut (`HALF_OPEN`) counts as silence. Strip and mouth say the same.
- Steps are 0.1 s, and in a take of more than 24 s longer: there are 240 at most. In a take of three minutes a step is 0.75 s, so a pause of a second is still seen.
- The loudness was measured once, when the recording was read. The shape is worked out once for each length of a take (`timeline-strip.ts` keeps it), and nothing of it in a frame.
- What it costs, three takes of 180 s, in Chromium on a desktop, and with its processor slowed down six times: the three shapes 0.2 and 1.5 ms; the whole strip drawn for the first time with them 1.0 and 8.7 ms; drawn again, after a tap, 0.7 and 7.3 ms. A frame has 16.7 ms.

## Example

```ts
const { path, width } = soundShape(voice.at, take.lengthS);
```

## Tests

- `sound-shape.test.ts` - words, pauses, a cut take, three minutes, a take without a length.
