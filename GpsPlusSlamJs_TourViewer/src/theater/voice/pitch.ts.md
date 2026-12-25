# pitch.ts

## Purpose

Finds, once for each recording, how high its voice is and where each period of it lies. The resonances (`stretch.ts`) need the first, the roughness (`finish.ts`) the second.

## Public API

- `findPitch(x, rate) -> { hz, stretches }` - `hz` is the median, 0 where nobody speaks. `stretches` has one list of marks for each voiced stretch, in samples.
- `trackPitch(x, rate)` - the pitch every 5 ms (`f0[i]` at sample `i * hop`; 0: no voice).

Neither throws. `x` must hold finite samples (`calmed` in `render-voice.ts` sees to that).

## Invariants & assumptions

- Voices from 50 to 650 Hz. One voice at a time: of two people talking at once the louder one is followed.
- The sound is compared with itself one period later. Of the periods found every 5 ms the cheapest way through is taken, so that a single wrong octave does not get in.
- Marks lie one period apart, within 2 % inside a vowel. Where it fades in and out a mark is looked for within a quarter of a period, and steps up to 15 % off were seen there.

## Example

```ts
const { hz, stretches } = findPitch(calmed(samples, 48000), 48000);
```

## Tests

- `pitch.test.ts` - on made speech of 90 to 250 Hz, with noise, at three sampling rates.
