# theater-log.ts

## Purpose

The log of a recording session, to be handed over when something went wrong. It must be safe to send: nothing in it is a voice, a place or a movement.

## Public API

- `createTheaterLog(startedAt, clockMs) -> TheaterLog`
  - `add(kind, fields)` - never throws. Every field of the kind has to be named, `null` where it is not known.
  - `count()` - how many entries were added so far.
  - `continueFrom(file | null, since?)` - the log is that of another scene from here on. Puts the pages of the scene's earlier log before this one; a file that cannot be read has none. Of the entries of the scene before it only those stay that were added after the first `since` of them (none unless given), and what is said of the phone: `page`, `storage`, `scene deleted`. The first scene of a page takes over everything.
  - `text()` - the file.
- `errorFields(where, thrown)` - the fields of an `error` entry for anything that was thrown.
- `trackFacts(track)` - how long a track is, its frame times and how often the phone was lost.

## Invariants & assumptions

- The list `ENTRIES` in the code names every kind and every field. What it does not name is not written, also when a caller gets it past the types or when it comes from an earlier file. A value of the wrong type becomes `null`.
- What it covers: permissions, AR's start and end, steps of the flow, what the microphone grants, start and stop of each take with both clocks, how far beside the others its recorder began, how often its count began anew, whether a surface was seen below a small figure, how often its microphone was muted, the drift between them, frame times and tracking losses, takes that were found, a scene that was taken over from its file of before or is of a newer page, what a page of before put into the bin of that file since, values of a scene file that were left out, how many were deleted for good, changes to pins in the words the person was told, how a character was made to sound and to move, and which voice could not be made, writes that failed, and errors.
- `room touch` is one touch in the picture of the room:
  - `is` - tap, press (a slow tap on somebody), drag, two fingers, or rest: a finger that did nothing, or that the browser took away.
  - `met` - the nearest figure it could mean, `null` for nobody; `others` - how many more stand there.
  - `part` - the control it came down on.
  - `refused` - why it was not taken: the state of the flow, `too soon` after another question, `sheet`, or `nobody at hand`. `null` when it was.
- `room gesture` is one that ended: whose figure, what changed (`move`, `turn`, `size`, `lift`), and whether a pin came of it. Neither holds a place or a distance.
- `clockDriftS` is how much longer the sound's clock took than the page's. `driftS` of `voice decoded` compares the decoded sound with the track.
- `offsetS` of `recorder started` is the scene's second that is heard as the recorder starts, less the one the take is stored with; `null` when nobody plays along. Above 0 the recorder came late: the voice in the file lies that much too early. `counted again` is a count that missed its moment, by `offsetS` (`null` while no sound ran); `isLost` says that the phone did not know its place then. `outputLatencyS` is what the browser says then of its loudspeaker's delay.
- Texts are cut at 300 characters, a stack at 4000, a list at 20.
- The newest 2000 entries of a page are kept, `dropped` counts the others, and ten pages in all.
- Error messages come from the browser and from this code. No caller may put what a person said or where they are into one.

### File format

- `{ version: 1, pages: [{ startedAt, dropped, entries: [{ at, kind, ...fields }] }] }`; `at` in seconds since the page began.

## Example

```ts
const log = createTheaterLog(new Date(), () => performance.now());
log.add("permission", { name: "microphone", answer: "granted" });
log.add("error", errorFields("decode", e));
```

## Tests

- `theater-log.test.ts` - what goes along to another scene, the fields of each kind, written down a second time; values of the wrong type, limits, pages before this one, what is said of a track.
- `scene-export.test.ts` - a voice that can be found by its text is not in the log.
