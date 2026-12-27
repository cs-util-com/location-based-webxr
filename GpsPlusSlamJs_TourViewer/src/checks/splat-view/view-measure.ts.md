# view-measure.ts

## Purpose

What the splat view's check page measures and says, without the page: its
address, the frames per second, where the camera stands and the text a
person copies on a phone and sends back.

## Public API

- `viewOptions(search) -> { stretches, turn }` - `?stretches=N&turn=1`. A
  count that is no whole number above 0 is `null`: all stretches.
- `frameRate()` - `frame(now)` for each frame drawn (ms, forward only),
  `figures() -> { last, lowest }` and `restart()`. `last` is the frames of
  the last 5 s divided by 5, `lowest` the lowest such figure; both are null
  until 5 s were counted.
- `placeOnLine(line, loaded)` - the line's point whose metre is nearest to
  the middle of the loaded stretches, or null without a line or a stretch.
  Only points inside a loaded stretch count (`stretchAt`), because the middle
  can lie in a gap; when there are none, all do.
- `numbersText(numbers)` - the text, a line per fact. `LineState` says
  whether the file is with a walked line, without one, or has a damaged one. `StretchTimes` holds
  one stretch's times, null for what has not happened.

## Invariants & assumptions

- A freeze counts: the rate is taken over time, not over frames, so 7 s
  without a frame show as 0.2 frames per second at the next one. While it
  lasts no figure changes.
- `lowest` is of 5 s, not of one frame: a single slow frame hardly moves it.
- The text names no file.

## Example

```ts
const rate = frameRate();
renderer.setAnimationLoop((now) => rate.frame(now));
rate.figures(); // { last: 58.4, lowest: 31.2 } after 5 s
```

## Tests

`view-measure.test.ts`.
