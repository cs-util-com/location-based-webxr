# take-maker.ts

## Purpose

One take from the tap that asks for it to its last slice: the microphone, the count, the recording, and every way it can end.

## Public API

- `createTakeMaker(options) -> TakeMaker`
  - `record(headS)` - asks for the microphone, makes the take's files, then counts. Never rejects: `ended(reason)` tells why there is no take.
  - `frame(frame)` - every frame of AR.
  - `cancel()` - ends the count. Does nothing to a take that runs: every touch on the screen ends with a click, which comes here.
  - `press()`, `release()`, `held()` - the thumb that ends a take, 0 to 1.
  - `tap("said" | "again" | "cut" | { backTo })`, `stop()`, `hears()` - only for a take that is acted with the text of the play: what is tapped in the text, the end of the take without a hold, and whether the microphone hears a voice. They do nothing in any other take.
  - `interrupt(reason)`, `arEnded()` - end a take or its count at once.
  - `leftS()`, `ranS()` - the count and the time of the take.
  - `leads()` - whether the figure that is counted down or recorded is led; `led()` - that figure in the last frame, or `null`.
  - `finished()` - resolves when the recorder has given the last slice.
  - Of the options `surfaceY()` is the height of the surface below a small figure that is carried, `null` where none is seen, and `floored(takeId)` hears of a take that stands on the floor for that reason. `ready()`, `runUp(headS, leadS)` and `heardS()` are those of `scene-player.ts`. `goesOnFrom(headS)` gives the take that one from there goes on from and the second of its recording at which it leaves it, and `jointAt(pose, stand, led)` how it is joined to that one: both are in the files of the take from its first second on. `hush()` silences the others, back at the second the take is meant for.
  - `lead`, where given, leads a figure below 1 m (`figure-lead.ts`): begun anew with each count and asked in every frame from there on. A take that begins with an answer is led: it says `isLed` and has the way in its files.
  - `cutOff(reason)` hears why a take or its count ended without the person, and `muted(takeId)` that the microphone gave silence for at least part of a take.
- `LONGEST_TAKE_S` - 180.
- `micWords(error)`, `diskWords(error, otherwise)` - what the person is told.

## Invariants & assumptions

- **A take begins when the count ends**, at the first frame in which the phone knows its place. Where the figure stands is fixed there, not where the person stood as they tapped.
- **A small figure stands on the surface that is seen below it as the count ends.** Its height is stored with the take, so the take is played there also when another surface is seen later. Where none is seen it stands on the stage's floor; the log says which (`surface`).
- **A figure that is led stands where it is in the first frame of its take**: its feet and the ground below them are the stand of the take, and it is joined to the take before from there. Whether a surface was found is what it really stands on.
- **Nothing in the leading can end a take or cost its voice.** All that asks the room runs within one guard. When it throws, or its first frame is no number, that is logged once and the figure is carried from there on.
- A led take is logged as it ends (`take led`): the frames a second, on what the figure stood at the beginning, how old the mesh was at both ends, and how long after the count began a surface was known, and from what.
- **No voice is stored beside the second it was meant for.** The microphone is open and the take's files are on the disk before the count, so nothing slow lies between the count and the recorder. Those who play along start with the count, up to three seconds before the take, and the recorder starts at the first frame in which its second is heard. It counts again, and logs that (`counted again`), when
  - that frame comes more than 0.15 s late: a page that hung;
  - the sound's clock has stood still for 0.5 s, as in a call;
  - the phone does not know its place then: it waits for that, and counts once it is back.
- So a take that is stored for a second begins 0 to 0.15 s after it, and its voice lies up to that much too early beside those it answers. Mostly that is the wait for one frame, 0.03 s on a phone that draws 30 a second.
- Where nobody plays along there is no second to miss: the take waits for the phone's place and begins.
- How far beside its second the recorder really began is still logged (`recorder started`).
- The others are read before the microphone opens, so the count is not followed by a wait for them.
- **Every end asks the recording for its length first** and puts that into the flow, whether by the thumb, the longest time, an interrupt, the end of AR or a microphone that is taken away.
- Whatever ends it, the microphone closes and a take that had begun waits for its decision. A count that is cut off leaves nothing behind.
- A thumb rests 600 ms to end a take, and the take is as long as it was when the thumb came down: the rest of the hold is no part of it. The clock is compared with the movement as both were at that moment, so a slow frame during the hold is no broken clock (tested for a frame that comes 400 to 1200 ms after the thumb). The longest take is compared the same way.
- What answers late, after the end, is called off: a microphone that opens too late is closed, a take that begins too late is deleted.
- A take also ends while AR draws nothing, as time is looked at every 250 ms.
- A microphone that is muted, as by a call, does not end a take. How often it was, and whether it was at the end, is read before it closes and logged (`take mutes`). Only mutes of 300 ms and more count (`mic-recorder.ts.md`). It is known to the page that recorded, not to a later one.
- A microphone that ends when no take and no count runs changes nothing: the next take may be opening its own.

- **With the text of the play** (`session.script`) every frame and every tap goes to `inText`, with the second of the recording. All of it is one recording, the listening and each failed try too: only the text says what is skipped later.
  - A tap first brings the text to its own second, so it counts for the line that is over by then.
  - The take ends by itself after the last line. The longest take ends with the last own line that was done, and `cutOff` says so. Without one it keeps its full length and has no lines, and `cutOff` says that instead.
  - The voice in the line at hand is looked for before the take ends (`voice-meter.ts`), so a line that a call cuts off keeps what was said of it.
  - The loudness is read with every frame, by the timer of 0.25 s and right before a tap or an end is looked at: AR may draw nothing for a while.
  - Without a text none of this runs, and no sound is measured.

## Example

```ts
await maker.record(headS);
zone.onpointerdown = () => maker.press();
```

## Tests

- `theater-director-text.test.ts` - with the text: a line that is said again, the longest take, each way to end.
- `take-maker.property.test.ts` - any frame times, lost places and stalls of the sound: a take begins 0 to 0.15 s after its second, or not at all.
- `take-maker.test.ts` - with a fake phone: a slow disk before the count, a place lost at its end, a count that is called off, the count, where the figure stands, a small one on a bench, on a step below the stage and where nothing is seen, a recorder that waits for the others and by how much it was off, each way to end and the length it gives, answers that come too late, a tap during a take, a frame that comes late, a muted microphone, a full disk, a microphone that is refused; and a led figure: its way, its stand and joint, each count, the log, a lead that fails in the first or a later frame.
