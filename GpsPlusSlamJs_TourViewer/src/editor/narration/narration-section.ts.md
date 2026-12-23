# narration-section.ts

## Purpose

The long text's Narration section in the writer, as the "in the inspector" prototype draws it (`public/prototypes/longtext-editor-1-in-the-inspector/`): the voice, the timing import, the status line on the section's head, the stale explanation with "Line the voice up again", the card saying what an import or a lining up did, and who speaks the voice: a "Synthetic voice" switch and an optional "Spoken by" field under the voice's row, the two things the visitor reads after the speaker's name (the narration box's disclosure, the reading sheet's credit line).

## Public API

- `createNarrationSection(deps): NarrationSection`
  - `deps.read(blockId)` gives the text's `NarrationFacts` (`EditorSession.narration`), or a refusal drawn as a note.
  - `deps.edit(blockId, change)` writes one `NarrationChange` (`EditorSession.editNarration`) and answers a `TypedEditOutcome`; the page says a refusal. A change that waits for the draft question (`"waits"`) is shown like a written one, since `deps.read` gives the text with it, but not said as made ("added", "Ctrl+Z brings it back"): the answer may still drop it.
  - `deps.say(text)` is the page's toast; `deps.onSummary(summary, tone)` puts the status on the head; `deps.onShow(from, to, plain)` shows a stretch of the PLAIN text (`plainTextOf`), whose offsets a timing counts in.
  - `deps.durationOf(file)` reads a voice's length (default: an `<audio>` element's metadata, 5 s at most, unknown on failure); an unknown length is told in the "added" line (the tour then shows none for the voice; `narration-section.test.ts`, seen red).
- `section.update({ blockId, body, key } | null)` follows the selected text. A new `key` (the inspector's `narrationKey`: the narration record plus a stamp of the tour's timings) or a new body re-reads; another block also forgets the last result and the import error.
- `section.takeFiles(files)` takes chosen or dropped files: a sound file is the voice, a `.vtt` / `.json` / `.txt` file a timing. While another action runs, files are not taken: the creator is told what is still running and to drop them again once it is done.
- While there is a voice, the "Synthetic voice" checkbox (`data-ln="synthetic"`) writes `{ kind: "synthetic" }` on its change, and the "Spoken by" text field (`data-ln="credit"`, `maxlength` 400: twice the format's cap of 200 letters, since `maxlength` counts UTF-16 units and every space while the cap counts code points after whitespace is collapsed, so any credit the format holds can be typed and `normalVoiceCredit` makes the cut) writes `{ kind: "voiceCredit", text }` on its change (leaving the field, or Enter), never per key, so one undo takes back one credit. A credit whose stored form (`normalVoiceCredit`) is the one held is no edit; when that is because letters were typed past a credit already at the cap, the toast says the cap ("A credit keeps at most 200 letters: it stays as it was."). Without a voice neither is in the section. A voice that replaces one with a credit or the synthetic mark clears both (the session does, `editor-session.ts.md`), and its "added" toast ends with `voiceReplacedClears(credit, synthetic)`, which names only what was set ("Spoken by", "Synthetic voice" or both cleared for the new voice, Undo brings it or them back), judged on the section's facts as they stood when the file was taken.
- `section.settled()` settles once the reads asked for so far are drawn (for tests).
- A timing file over 20 MB (`TIMING_FILE_MAX_BYTES`, module-private) is refused before it is read.
- A voice file above the autosave cap (`voiceMaxBytes`: the page passes its configured cap; default `AUTOSAVE_MAX_BYTES`, 200 MiB; a voice is written into every save) is refused with its size and the limit named, as a limit per file (the tour's other files are not counted); the "added" toast names the size too (`sizeWords`).

## Invariants

- One action runs at a time. While it runs, its button carries the running words ("Adding the voice...", "Importing...", "Lining up...", "Removing..."), every action button is disabled, and the section is `aria-busy`. Once it ends, the section re-reads and draws what the tour holds.
- A timing file that does not read (`TimingFileError`), is over 20 MB, or has nothing of the text in it is never written. The `.ln-err` box (`role="alert"`) names the file and says the text and the current timing are unchanged, and the toast says it too.
- A timing is written as compact JSON (`JSON.stringify` of the `TourTiming`), since the format's cap counts bytes.
- A timing can only be imported once there is a voice. Removing the voice removes the timing with it (the session's rule), and one undo brings both back.
- The switch is an async action like the others: disabled and `aria-busy` while it runs, then checked as the tour holds it (a refusal shows the tour's mark again); while its write runs it keeps the creator's tick. While any action runs the credit field is read-only; a change entered meanwhile is not taken, and the creator is told to enter it again. A refused credit leaves the field showing the tour's credit again.
- The "who speaks it" part is one node for the section's life, in place while there is a voice: a redraw (a save, an edit elsewhere) never takes the field out from under a creator typing in it, and the field's value follows the tour only while it is not focused, or right after its own edit (then shown as stored), or when another text is selected: the field leaves the page while that text is read ("Reading the narration..."), which takes its focus, so it then shows that text's credit.
- The words row ("While the voice plays, show the words": on screen, in the box, or on the sign, while it can be read) is a fieldset of two radios, one node for the section's life like the credit part. It shows only with a voice on a text shown as a reading sign; before a timing it holds only its legend and "The words show once the voice has a timing." Its change is an async action like the switch ("Where the words show is still being changed" while it runs, the radios disabled, the pick kept), then checked as the tour holds it; a refusal shows the tour's choice again. A stored "sign" survives a change of the text's view while the row is hidden (the row hides, the choice stays in the tour); switching the view back to a reading sign shows the row with "on the sign" checked again. The radios' group name carries the section's number, so two sections on one page never share a group.
- Reads are numbered, so a read landing late after a newer one draws nothing.
- The file names follow what the tour holds, never the file chosen last: a voice's name is kept by its audio asset id (`NarrationFacts.audioId`), a timing's by the timing text written, through a short key (its length and a 32-bit FNV-1a hash, `timingKey`) so the map never holds whole timings. After an undo the row names the voice or timing the tour holds again (or the generic words, for one not chosen here).
- The result card belongs to the timing it wrote: it is shown only while the tour holds that timing text, and dropped by the first read that finds another (an undo, an import elsewhere).
- A result or an import error that lands after the creator selected another text is dropped, never drawn in that text's section.
- A voice the asset shelf made smaller (Ogg Opus) reads about 6.5 ms (rounded: 7 ms) longer than its original: Chromium's `<audio>.duration` for Ogg Opus counts the encoder's pre-skip (312 samples at 48 kHz), while the decoded sound is exactly as long as the original. This is known and accepted (below one frame); `editor-asset-optimizers.spec.js` pins it as `original + preSkip / 48` ms.

## Examples

```ts
const section = createNarrationSection({
  document,
  read,
  edit,
  say,
  onSummary,
});
section.update({ blockId: "essay", body, key: model.narrationKey });
await section.takeFiles([new File([vtt], "voice.vtt")]);
```

## Tests

`narration-section.test.ts` (jsdom), against a fake session that holds the facts:

- adding a voice, with its running state, and a refused voice that reverts;
- a replaced voice that had a credit and the mark: the "added" toast says both were cleared and Undo brings them back; one without either says nothing of them;
- a voice above the autosave cap refused with its size, the page's cap taken when given, the size in the "added" toast;
- the voice's and the timing's names after an undo, and the undone import's card dropped;
- a late import result or failure dropped once another text is shown;
- a file dropped while another action runs is not taken, with a word to wait;
- a file of neither kind;
- an import (running state, compact JSON, the result card and folding it away);
- a malformed file that never reaches the tour;
- a refused import;
- the stale notice and its Show link, given plain-text offsets;
- lining up again, its running state, and a refusal that keeps the notice;
- following the selection;
- who speaks the voice: neither control without a voice, the labels, the switch's running state and its refusal (both pinned while the write is held), the credit written once per entry, read-only while it is written, its refusal, a credit entered while another action runs, a credit of astral letters at the cap and shown as stored, letters typed past a credit at the cap named in the toast, the same credit again as no edit, an emptied credit taken off, the field kept with its typing across a redraw, and the next text's credit shown when another text is selected while the field is focused.
