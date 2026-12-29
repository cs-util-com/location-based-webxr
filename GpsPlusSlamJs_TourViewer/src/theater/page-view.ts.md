# page-view.ts

## Purpose

What the theater page says and offers in each state of AR: one main thing to do, and beside it only what belongs to the moment. Words and buttons are values here, so each state can be tested without a page. The page before and after AR is `start-view.ts`.

## Public API

- `dockView(state, headS, isPlaying = false) -> { text, isBad, acts }` - the dock in AR.
- `takingView(state, leftS, ranS) -> { count, running, thumb }` - over the picture of the camera while a take is made. With the text of the play only the count is there. The count of a figure that is led says how that is done.
- `textView(state, ranS, hears)` - the page of the script (`script-page.ts`) while a take is counted down or made with it, else `null`.
- `matchOf(state)` - the recording that is laid beside the lines it could be (`script-ready.ts`), while a person looks at it before a take; else `null`.
- `stripModel(state) -> StripModel` - what `timeline-strip.ts` draws.
- `canEditSpeeches(state)` - whether speeches may be moved and cropped now: in the states of `MAY_EDIT`, while nothing is written or deleted, once every take was read, while no takes wait behind the one being asked about, and not beside a waiting take with lines of the text: the others are placed by that one. One that cannot be read (`page.unread`) does not forbid it, or a single broken file would lock the whole play: such a take keeps the second at which it began.
- `tidyOffer(state)` - what tidying up would change now (`pause-tidy.ts`); `null` for nothing, and wherever the open strip does not have the play as it is: while a take waits or is picked, and where speeches may not be changed. It is worked out once for each scene. `tidyingOf(state)` - the same while it is shown.
- `heldBackView(state) -> { text, again } | null` - what is not on the disk, told in AR; `again` is `null` while a take is made.
- `playedTakes(state)` - the takes that are seen and heard: the kept ones without those the waiting take would replace, and the waiting one. The one it goes on from is as short as keeping it would leave it, here and on the strip. Beside a waiting take with lines the others already speak when keeping it would let them. While a take is made: the kept ones of all others.
- `undecided(state)` - how many takes wait for a decision.
- `inWords` - puts words into a list: `a, b and c`.
- Whoever plays is called as `actor-words.ts` says: "the King", but "Ada".
- `VOICELESS` - the words for a take without a sound.
- None throws.

## Invariants & assumptions

- **Nobody meets themselves.** An earlier take of the character that is being recorded does not play along: the figure would stand there twice.
- The words before a take name whom the person has beside them: only takes that play from there on, and none whose files are gone or that has no sound.
- After a take is kept the main button leads to the next character while there is one without a take.
- A take that was deleted or replaced has a way back until the bin is emptied:
  - undo and redo until the page goes; they name whose take they mean, and a change of who plays as the page does on which it was made (`cast-words.ts`), also beside the question who plays first;
  - "Bring back a take" beside the takes, only while something is in the bin that no undo or redo leads to, as after a reload. The take is looked at first and kept like any other; "Bring back an earlier take" leads to the next one.
  - None of them can be used while files are being deleted.
- That a small figure stands on the floor, since no surface was seen below it, is said once.
- While a place for the stage is looked for the words say what is seen at the ring: the scene, or only the ring. "Move the stage" stands beside the takes and beside the question who plays next, but not while a take is picked or a figure is at hand; it has a way back, "Leave it where it was".
- **With the text of the play** the dock says before the take what `script-ready.ts` knows, and "Continue here" is not offered: such a take begins with the first line. A take that waits says how many of the own lines are in it when some are missing.
  - "Match the King's lines" is there only when it can lead to something. Its question has the dock to itself.
- **"Tidy up 3 pauses"** stands beside the takes and beside the question who plays next, only where at least one would change. What it shows has the dock to itself: how many get shorter and by how much, "Keep" and "Leave it as it was". The strip is a `desk` then, no figure can be touched, and the undo of it is "Undo tidying up", since it is about everybody.
- **Where a figure may be touched the words say that it can be moved**: when a take was kept, while the next one waits, with the takes open and with a take picked, as soon as there is a figure.
- What a finger in the room was told (`note`) stands in place of the words of the state until something else happens; an error comes before both.
- There is at most one main button. The takes themselves are never listed as buttons: they are blocks on the strip.
- **A picked take can be gone on from** while the play head is inside it or at its end; that is the main button then. Elsewhere it is shown but cannot be tapped, "Retake" is the main button, and the words say to move the line into the take. The buttons and their labels do not follow the line, only the words do: a button made anew under a finger loses the tap.
  - Before the new take is recorded the words say that the old one stays as it is until the new one is kept. Before Keep they say what goes: the rest of the take before it, an earlier try, later takes.
  - In the count they say that the figure goes on from where it stands, not from where the person is; of a led one that the person should begin there.
- **A take that is shorter than its recording** by more than 0.05 s offers "Bring back the rest" once the recording was read, and says how many other takes that would replace.
- **A kept take can be missing.** After a crash while files were being deleted, or on a full disk, the scene may name a take whose files are gone (`read()` gives `null`). It is marked on the strip, said so when it is picked, offered to be recorded again, and the rest of the scene plays.
- A take without a sound is not offered to be kept, and a dropped one is not offered to be brought back, but as one of several: there asking again leads past it. The same holds for one whose files are gone, once that is known.
- A take that was cut off says why and that it is safe up to there. Any other says that it waits for a decision: it was found later, or taken from the bin and left when AR ended. A reason that did not end it is said alone.
- No take is called safe that has no sound or whose files cannot be read: it says that, and can only be discarded.
- A take during which the microphone was silent, as in a call, says so before it is kept. It can be kept.
- A take of which some of how its figure was led is missing says so in one sentence: while it waits, when it was found, and when it is picked. It can be kept.
- The last 5 s of the longest take are counted down. A phone that finds no place for 2 s after the count is told to move; until then it may be the others that take up to a second to be heard.

- **A figure at hand has the dock to itself**: its words (`pin-view.ts`), "Done", "Voice", undo and redo. "Voice" is the only way to the sheet of the character. While the sheet is open the dock is empty. The strip below it is a `desk` (`timeline-strip.ts`) with only those who have a take, and without pins.
  While the bubble asks something the dock is empty. The strip then marks its pins, which are numbered in the order of the scene.

## Example

```ts
const { text, acts } = dockView(store.getState(), headS);
```

## Tests

- `page-view.test.ts` - words and buttons of each state, missing and silent takes, what fades and who plays while a take is made, the next character, undo and redo, the count, going on from a take and its rest, where it is said that figures can be moved, a figure at hand and its pins, whose sound is known and who is muted, the stage that is looked for or moved, pauses that are tidied, and when speeches may be changed.
