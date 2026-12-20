# voice-in-place.ts

## Purpose

Wires `voice-in-place.html`: start AR, record, play in place, record again.

## Public API

- `startVoiceInPlace(doc)` - call once on the loaded page. Never throws later: each failure becomes a text of `TEXT`.
- `TEXT` - every word the code shows.

## Invariants & assumptions

- The microphone is opened once before `requestSession`, so its question never appears inside AR, and closed again at once. A long look at that question can use up the press the browser needs to start AR; the page then asks for a second one.
- The microphone is closed and the sound output restarted before the voice plays: with an open microphone Android may play sound as in a phone call.
- The voice's place is the phone's pose when "Record voice" is pressed, not when the recording ends. The button waits for the first pose.
- Leaving AR at any moment stops the voice and closes the microphone; a recording still being prepared is dropped.
- The button's state is held by the button alone: nothing else reads it, so there is no store.
- `theater/ar-session.ts` is not used: it runs a timed script and has no place for a button.

## Tests

- `voice-in-place.test.ts` - the order of microphone and voice, recording again, leaving AR at each stage, every failure text.
