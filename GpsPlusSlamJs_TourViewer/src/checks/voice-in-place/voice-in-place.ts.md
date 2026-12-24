# voice-in-place.ts

## Purpose

Wires `voice-in-place.html`: start AR, record the voice and the movement, play both in place, record again.

## Public API

- `startVoiceInPlace(doc, search?)` - call once on the loaded page. `search` is the address's query, by default the page's own: `?sound=a|b|c` picks the sound setting (`hearing.ts`), `?check=tone` turns the stereo check on. Never throws later: each failure becomes a text of `TEXT`.
- `TEXT` - every word the code shows.

## Invariants & assumptions

- The microphone is opened once before `requestSession`, so its question never appears inside AR, and closed again at once. A long look at that question can use up the press the browser needs to start AR; the page then asks for a second one.
- The microphone is closed and the sound output restarted before the voice plays: with an open microphone Android may play sound as in a phone call.
- Restarting the sound output (`context.resume()`) can fail for two reasons: AR was left, or the phone's sound output cannot start. Neither is reported. In the second case the clock of the sound does not run either, so the king stands still and says nothing; "Record again" tries once more.
- The track's second 0 is the sound's second 0. Every frame adds a pose until the recorder has stopped, and every frame of the replay asks the voice how far it is, so figure and sound cannot drift apart.
- Assumed: the recorder starts at once. `startedMs` is read just before it starts, so a start lag makes king and voice move that much behind the words. The lag is neither measured nor corrected. `durationMarks` in `src/theater/mic-recorder.ts` can measure it on a phone: it is the part by which the file is shorter than the time from `startedMs`. Below about 50 ms it is hardly visible.
- The button waits for the first pose. A phone that loses its place later still hears from its last one. The king too rests at his last known pose while the phone had none, then jumps to the next (`hold` in `theater/pose-track.ts`).
- The stereo check plays its tone once before the microphone was ever open and once after each recording, before the voice: the microphone may change how Android plays sound from then on. The later tones wait until the sound output runs again, or they would overlap the voice. The first tone takes 2 of the about 5 seconds in which a press may start AR.
- Leaving AR at any moment stops the voice and closes the microphone; a recording still being prepared is dropped.
- The button's state is held by the button alone: nothing else reads it, so there is no store. The track and the decoded sound are held here for one recording and never leave the page.
- `theater/ar-session.ts` is not used: it runs a timed script and has no place for a button.

## Tests

- `voice-in-place.test.ts` - the order of microphone and voice, recording again, leaving AR at each stage, every failure text, the movement on the clock of the recording, the address.
