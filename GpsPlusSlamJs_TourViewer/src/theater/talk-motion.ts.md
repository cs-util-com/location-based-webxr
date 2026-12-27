# talk-motion.ts

## Purpose

How a figure with only one picture speaks. It has no mouth that opens, so its head stretches and leans with the loudness of the voice.

## Public API

- `talkAt(loudnessAt, t) -> Talk` - at the second `t` of a take. `loudnessAt` is that of `take-media.ts`, 0 to 1. Never throws.
- `Talk` - `{ stretch, lean, rise }`: how much taller the head is, how far it leans about the neck in radians, and how much taller the whole figure is. `figure-warp.ts` draws it.
- `SILENT` - nothing of it. `LOUDEST` - the most of each.

## Invariants & assumptions

- At full loudness the head is a tenth taller, the figure 1.4 %, and the head leans by 0.05 radians to one side and the other. A tenth is the only stretch that was tried, by eye on a screen, in `public/prototypes/theater-new-play/`; nobody has seen it in a room yet.
- The head goes up at once and down over about a tenth of a second. The loudness changes 25 times a second, and followed alone the head would tremble.
- The lean follows the seconds of the take and not a clock, so a moment that is played again looks the same.
- In a pause of the voice there is nothing of it: how a silent figure moves is what the person acted.

## Example

```ts
const { stretch } = talkAt(media.loudnessAt, 2.5);
```

## Tests

- `talk-motion.test.ts` - its bounds for any loudness, silence, up at once and down slowly, and the same whatever was asked before.
