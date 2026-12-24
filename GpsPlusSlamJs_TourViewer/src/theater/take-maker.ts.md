# take-maker.ts

## Purpose

One take from the tap that asks for it to its last slice: the microphone, the count, the recording, and every way it can end.

## Public API

- `createTakeMaker(options) -> TakeMaker`
  - `record(headS)` - asks for the microphone, then counts. Never rejects: `ended(reason)` tells why there is no take.
  - `frame(frame)` - every frame of AR.
  - `cancel()` - during the count.
  - `press()`, `release()`, `held()` - the thumb that ends a take, 0 to 1.
  - `interrupt(reason)`, `arEnded()` - end a take or its count at once.
  - `leftS()`, `ranS()` - the count and the time of the take.
  - `finished()` - resolves when the recorder has given the last slice.
- `LONGEST_TAKE_S` - 180.
- `micWords(error)`, `diskWords(error, otherwise)` - what the person is told.

## Invariants & assumptions

- **A take begins when the count ends**, at the first frame in which the phone knows its place. Where the figure stands is fixed there, not where the person stood as they tapped.
- **Every end asks the recording for its length first** and puts that into the flow, whether by the thumb, the longest time, an interrupt, the end of AR or a microphone that is taken away.
- Whatever ends it, the microphone closes and a take that had begun waits for its decision. A count that is cut off leaves nothing behind.
- A thumb rests 600 ms to end a take, and the take is as long as it was when the thumb came down: the rest of the hold is no part of it. The tests hold for this one length.
- What answers late, after the end, is called off: a microphone that opens too late is closed, a take that begins too late is deleted.
- A take also ends while AR draws nothing, as time is looked at every 250 ms.
- A microphone that is muted, as by a call, does not end a take.

## Example

```ts
await maker.record(headS);
zone.onpointerdown = () => maker.press();
```

## Tests

- `take-maker.test.ts` - with a fake phone: the count, where the figure stands, each way to end and the length it gives, answers that come too late, a full disk, a microphone that is refused.
