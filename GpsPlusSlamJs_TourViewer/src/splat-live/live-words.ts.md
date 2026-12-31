# live-words.ts

## Purpose

What the live page says, from its state alone.

## Public API

- `wordsOf(state) -> { head, line }` - the card over the picture. What a scan of this phone adds:
  `scan-words.ts`.
- `startWords(state) -> { head, body }` - the start page's words: the two steps, that this phone
  can scan but not make the splat, or where a scan is possible.
- `earlierLine(state)` - the start page's line about a splat of an earlier visit; "" for none.
- `readingLine(state)` - the start page's line while a file is opened and the recording is read.
- `wordsOfSaved(viewerState) -> { head, line } | null` - the card over a saved splat: which parts
  of it are not in the picture and why, or that it is seen from outside; null where all is there.

## Invariants & assumptions

- Pure. While it works by itself the card says that the page must stay open.
- That no copy is kept is said while it trains, in the card that fades.
- A walk through the finished pieces that could not be shown is told of before anything else,
  with the word that the splat is fine.
- A file that was chosen beside a run that came back and cannot be opened is told of first.
- Where the chosen file could not be written the card says so, and that a download was started instead.
- Wherever another recording would replace an unsaved splat, the words say so.
- An early stop is told with its reason, and that a reload goes on once the disk has
  confirmed a splat of this run; "can still be saved" only where that is true.
- What became of an export, then of a save, comes before everything else once the run is
  over. After an export alone the card says what Save is still for.
- Of several pieces the card says which one is made ("Splat 2 of 4"), that the picture went on
  to it, and which are left out, so far and in the end.
- Where only the first of several is made, that is said while the photos are prepared, as
  training starts, at the end, and after a save or an export.
- A time that rests on a guess is called one.
- While a splat is made sharper the card says that the first one stays. With two splats it says
  which one is in the picture, saved or exported. Where the longer run did not score better it says so,
  and that the first one is shown for that reason. A longer run without a result gets no such word.
- After one of two splats was saved the card says that the other one is still here and not saved,
  also after a reload. Of a longer run that can go on it says which of the two are saved already.
- Of a splat of the two that is in no file and could not be stored either the card says so, and that it must be
  saved before the page is closed; never that it is "still here".
- Where the first splat is neither stored nor saved the card says that it can be made sharper once it is
  saved. Not of a run that came back, whose photos can go with that save.
- A sharper splat that could not be read gets one sentence: that it is still here, and what would take its place.
- Either of the two that could not be shown gets one: that the picture stays as it was, or that it can be saved all
  the same while the other one is shown.
- A longer run that failed is told in one sentence without its reason, which is in the log; of a run that came
  back also that another recording takes its place. Where the picture is lost with both splats there, the card says
  that both can still be saved, and which one Save keeps.
- "As sharp as it gets" is said only of a sharper splat whose longer plan came to its own end; not where
  it is only not offered (the photos are gone, AR is measured), nor where it did not score better.
- At the end of a walk of several pieces one sentence says that only a single splat can be made sharper so far.

## Tests

`live-words.test.ts`, `sharper-states.test.ts`; the export's words in `live-page.test.ts`.
