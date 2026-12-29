# take-files.ts

## Purpose

The files of one take: how they are written while it is recorded, and how they are read back after whatever ended it.

## Public API

- `TakeStart` - what has to be known to place a take: its actor, its second in the scene, the take it was made again for, `continuesId`, `leftAtS` and `joint` when it goes on from another take (`theater-document.ts`), `stand` (where the figure stands), the kind of sound, both clocks, and what the browser says about its latencies.
- `Clocks` - `{ voiceS, poseMs }`, the clock of the sound and the page's, read at one moment; `null` where not known.
- `StoredTake` - a take as it can be played: `{ start, isWhole, recordedS, voiceChunks, poseChunks, voice, track, led?, ledChunks? }`. `recordedS` is how long the recording is; in `take.json` it is called `lengthS`, as it always was. How long the take is in the scene is not in these files.
- `readTake(read) -> Promise<StoredTake | null>` - `null`: nothing says whose take it is. Rejects when a file is there but the disk does not give it.
- `createTakeWriter(write, start, stored?) -> TakeWriter` - `stored` is a take that was cut off: only its end is written.
  - `restart({ stand, clocks, joint?, isLed? })` - the start as it really was, once the take begins. Written over the first one, before every later slice.
  - `add(voice, track, led?)` - a slice of the recorder and the track so far, with the way of a figure that is led. Never throws.
  - `end(recordedS, track, led?)` - the recording is over.
  - `flush()` - resolves when all there is so far is written. Rejects with the first failure, and when the writer was stopped before all was written; the next call goes on from there.
  - `held(name)`, `unwritten()` - what is still in memory.
  - `lacksOnlyWay` - all is written but files of the way of a led figure.
  - `stop()` - writes nothing until `goOn()`; resolves when a write that runs has ended.
- `cutFiles(files, recordedS) -> Promise<files>` - the files of a take of whose recording only the first `recordedS` seconds are in the scene, to be handed over.
- `START_FILE` - without it a folder is no take.
- `END_FILE` - without it a take was cut off.
- `isTakeFile(name)`, `isVoiceFile(name)`, `isPoseFile(name)`, `isMovementFile(name)` (of the phone or of a led figure) - whether a file of this name is one of those below.

- `readMovement(read) -> Promise<{ start, track, recordedS, led? } | null>` - the same take without its voice: of that only is looked whether there is any. `null` where `readTake` gives nothing that can be played.

## Invariants & assumptions

### Files

- `take-start.json`, then for each slice `pose-<n>.f32` and `voice-<n>.<webm|mp4|ogg|bin>`, then `take.json` with the length and the number of both. All in one folder, both JSON files with `version: 1`.
- They are written one after the other in this order. So whatever is there at any moment is a whole beginning of the take, and `take.json` says that all of it is there.
- The movement of a slice is written before its voice: a slice of voice that is there has its movement.
- Of the voice only the slices together are a file that can be played, and only from the first one on. A slice after a hole is of no use, so a take ends at the first slice that is missing or empty. The files behind it stay on the disk.
- An empty slice from the recorder gets no file; its movement goes with the next one.
- A slice that comes after the end is taken too, and `take.json` is written again.

### The way of a figure that was led

- A take whose start says `isLed` has `led-<n>.f32` (`led-track.ts`) beside its poses, written behind the voice of the same slice. `take.json` counts them as `ledChunks`. In any other take there is neither, and its files are to the last byte what they were before.
- **No voice waits for it.** A file of it that the disk refuses is passed over: movement, voice and end are written all the same. It is tried again behind all others, also behind a slice that comes meanwhile, and only when that fails too `flush` rejects. One that cannot be encoded goes with the next slice.
- A slice without a new frame of it gets no file, so its numbers can fall behind those of the poses. An empty file is what a failed write left, and the way ends there.
- **Of a way with holes the longest good beginning is used**, and `led.isShort` says so: fewer files than `take.json` counts, or a way that ends more than 0.25 s before the movement of what is heard. That neither makes a take less than whole nor changes its length or its voice, also when the disk does not give the file just now.
- After a crash the last slice of voice may be there without its way: up to a second at the end, and `led.isShort` says so.

### Reading

- `stand` is what the take is played from. The rule that found it (`figure-place.ts`) can change without moving an old take.
- A take without an end is as long as the movement written with its last slice of voice; without movement, as its slices were asked to be. It is at least `SHORTEST_TAKE_S` long.
- A start that lacks its actor, moment, place or kind of sound is none. Clocks, latencies, `sliceS` and `againId` may be missing.
- `isWhole` is `false` too when `take.json` promises more than is there.

- What ties a take to the one it goes on from may be missing or broken too: then it is an ordinary take.

### A take that is cut

- `cutFiles` leaves out each slice of voice that begins behind the cut, `n * sliceS >= recordedS`, and writes a `take.json` that fits. A recorder gives a slice when it is at least as long as asked, so none that is needed begins earlier than that. The slice in which the cut lies stays whole: up to one second behind it can be heard in the file.
- The movement stays: the figure goes over into the next take with it.
- A take whose start cannot be read is handed over as it is: nobody knows how long its slices are.

### Memory

- Everything stays in memory until `take.json` is written: a take on a full disk can still be played, written later or handed over. Three minutes are a few megabytes.

## Example

```ts
const writer = createTakeWriter(write, start);
await writer.flush(); // the start is there: the recorder may start
recorder.ondataavailable = ({ data }) => {
  writer.add(data, track.from(startedMs));
  void writer.flush().catch(showNothing); // the write itself has told it
};
```

## Tests

- `take-files.test.ts` - starts that are none, lengths, ends that promise too much, a disk that fails, names of the sound files, the files of a take that is cut, and as a property: any files missing, empty or torn, what is left is all up to the first hole, found in a few looks however many files there are.
- `scene-store.property.test.ts` - the same through a whole page that ends at any write.
- `take-files.led.test.ts` - the way of a led figure: the order of the files, any other take byte for byte, holes and spoilt files, a disk that refuses or does not give one, one that cannot be encoded.
