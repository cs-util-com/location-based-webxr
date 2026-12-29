# `recording/photo-positions-job.ts`

## Purpose

Calculates the exact photo positions of a finished recording while its summary is on the screen, and adds them to its zip, so that the splat page does not have to calculate them each time the recording is opened.

## Public API

- `startPhotoPositionsJob(request, env) -> PhotoPositionsJob`: starts at once.
  - `request.zip`: the zip as Stop wrote it (`WrittenZip`). The job keeps this file handle, so a new recording cannot change what it writes to.
  - `request.onAdded(file, fileCount)`: the zip has the positions; share this file from now on.
  - `request.release(size)`: the zip is whole, so the browser copy may go. Called at most once; the job waits for it.
  - `request.keepZipOnly(zip)`: keeps what the browser copy lacks of the zip. Asked with `{ inDoubt: true }` at the first doubt about the zip, before anything is compared, and before the write (`add-photo-positions.ts`). With `inDoubt` it leaves a sign in the browser even when it rejects. Called again only when the call before failed.
  - `env`: the pose worker, the free room, the screen that stays on and the warning before leaving (`photo-positions-app.ts`; fakes in tests).
- `PhotoPositionsJob`
  - `skip()`: ends the calculation and writes the finished pieces.
  - `end()`: ends it and writes nothing. For Share, a new recording and a page that goes. A comparison of the zip that still runs stops, and the browser copy stays then. Without effect once the write has begun.
  - `settled`: resolves when the job is over, the release included. Never rejects.

It tells the store how far it is (`state/photo-positions-slice.ts`).

## The way it runs

1. The file must still have the size and time of the write at Stop. The walk is read from it (`walk-pieces.ts`).
2. One piece after the other: its photos are read, one worker calculates, and the worker has ended before the next one starts. A piece without a usable result, or with a photo that cannot be read, costs only itself.
3. Once something about the zip is not as it should be, that is noted in the browser, and then all of it is compared with what Stop wrote, beside the calculation (see below). Its answer is known before the text of the write is built, so that no later error hides it.
4. One write at the end with every finished piece (`add-photo-positions.ts`), since each write makes the browser copy the whole zip. Without a finished piece nothing is written.

## When the browser copy goes

- **After a write:** once the zip was read back whole.
- **Without a write** (ended, nothing usable, refused): when the file still has the size and time of Stop. That is not enough when the zip is in doubt: opening or reading it failed once, an action or a photo of the walk was not as recorded (`onFault` of `walk-pieces.ts`, told while the other actions are still read), or a piece gave nothing (which a damaged photo does too, since no photo's checksum is looked at). A walk without pieces is no doubt when all of it was read well: that is every walk without depth. In doubt all of it is compared with what Stop wrote, before a write too, and one other byte keeps the copy. What a stop did is no doubt.
- **Never** when the file changed, is gone, cannot be read or is not whole after the write, or when `end` stopped the comparison. The summary then says so, Share still has the zip of Stop in memory, and the setup screen offers the recording again.
- **A zip in doubt is remembered from the first doubt on,** before the comparison that may find the damage: what only the zip has is kept beside the browser copy, taken from the zip in memory. It would be lost with the page otherwise, and the next start then asks for the bytes of the zip before it frees the copy, not only for names and sizes. When it cannot be kept, an empty file stays, which refuses the release until the loss is accepted. A comparison that finds nothing wrong lets the release remove all of it. A page that dies before the first doubt leaves no such sign, and names and sizes decide then, as for a recording without this calculation.
- A page that dies leaves it, during the calculation and during the write, and beside it what only the zip had.

## Invariants & assumptions

- **The comparison begins with the first doubt, not at the end.** It reads the whole zip, which can take longer than a new recording waits for the job. Begun early, it is over in most cases when a person goes on; if not, it stops, and the setup screen asks about a recording for which nothing was proven. Reading the list of recordings again later would not help, since a stopped comparison keeps the copy.
- One comparison answers for every doubt of the job, because it reads every byte. The exception is a read that fails after it began: that is news about the file, so another comparison follows, and damage found by an earlier one stands. The size and time are looked at once more before the release.
- `end` and the start of the write cannot cross: the job looks at it and begins the write without waiting in between.
- The end is told to the store before anything else, so that no error leaves a person on a summary they cannot leave.
- Pieces are checked one by one before the write, since the writer refuses a file for one bad piece.
- There is no limit on the total time: the person can skip, and each piece has its own limit.
- **The write has no time limit either.** Cutting it short is the one thing that could harm the zip, and a limit that only let the buttons go would let a new recording begin beside the write. It is safe all the same: a write that hangs holds up the summary and nothing else, closing the page asks first and is then possible, and the browser still has the recording and what only the zip had, which the next start offers to complete.

## Example

```ts
const job = startPhotoPositionsJob(
  { sessionName, zip, dispatch, onAdded, release, keepZipOnly },
  env
);
skipButton.onclick = job.skip;
```

## Tests

- `photo-positions-job.test.ts`, on a walk's zip in a fake file with fake workers: the write and its order, one worker at a time, skip, unusable pieces, each way to release without a write, each way to keep the copy (a zip that no longer opens or did not open once, a damaged photo, a damaged action with and without pieces, an end while the actions after a damaged one are read, a read that fails after a good comparison and a text that cannot be built among them), the doubt noted before the comparison and noted again when that failed, what the storage then holds for the next start when the page dies in a later piece, no comparison for a walk without depth, the comparison beside the calculation, its stop by an end and not by a skip, a piece that cannot be read before one that can, and no end during the write.
- `playwright-tests/photo-positions.spec.js`, in a real browser with a stand-in for the calculation: a whole recording with every old entry compared, a page that dies or is left in the calculation, one that dies in the write, one that dies while the write is put in place (half a zip or an empty file left) and gets the whole recording back as a new file, one that dies right after the write and is settled at the next start by looking at the zip, and a new recording in the middle.
