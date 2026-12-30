# voice-workshop.ts

## Purpose

The one object a page needs for changed voices: it takes wishes, has a worker make them one by one, and hands them over.

## Public API

- `createVoiceWorkshop(spawn?)`
  - `spawn` - opens a worker; only tests give one.
- `analyse(sound) -> Promise<void>` - finds the pitch ahead of the first change, once for each recording. Rejects as `render` does.
- `render(sound, settings) -> Promise<Float32Array | null>`
  - the changed voice, as long as the recording;
  - `sound.samples` itself when nothing is changed, without a worker;
  - `null` when a newer wish for the same recording replaced this one, or after `dispose()`;
  - rejects when the worker failed twice over it.
- `dispose()` - ends the worker; everyone who waits gets `null`.

`sound` is `{ samples, rate }`, as `decodeChunks` of `mic-recorder.ts` gives it.

## Invariants & assumptions

- **A recording is known by its `samples` array.** Keep that array for as long as the recording is on the page, never write to it, and give it with one rate only. A result cannot reach another recording: a job carries its own copy, and an answer counts only from the living worker and for the job it is doing.
- One job is in the worker at a time. For each recording one wish waits at most: a newer one takes its place, and the work on the older one is stopped. Voices wait in the order they were asked for; one that is changed while it is made goes to the end, so dragging a slider does not hold up the others.
- The same wish asked twice while it waits is one job, and both get the same array: do not write to a result.
- No result is kept: whoever asked holds it (`voice-cast.ts`), and asking again makes it again. Kept is only the pitch of each recording, as long as the recording itself lives. A minute at 48 kHz is 11.5 MB.
- A worker is given up when it reports an error or gives no answer for 30 s, which loads the library, plus 0.2 s for each second of sound; a phone needed 0.011 to 0.013 s. The next one tries the same voice once more, after the others. So a person hears after 108 s at most that a voice of two minutes cannot be made.
- A death counts for the wish that was lost with it, and only while that is still wanted: a newer one is tried twice too.

## Example

```ts
const workshop = createVoiceWorkshop();
void workshop.analyse(sound);
const samples = await workshop.render(sound, withPitch(UNCHANGED, 6));
if (samples !== null) play(samples, sound.rate);
```

- **Errors of the worker** are reported by the page with the worker's stack
  (`reportWorkerErrors`, the framework's `utils/app-monitor.ts.md`).

## Tests

- `voice-workshop.test.ts` - with a fake worker.
- `voice-workshop.property.test.ts` - any order of wishes, answers and deaths.
