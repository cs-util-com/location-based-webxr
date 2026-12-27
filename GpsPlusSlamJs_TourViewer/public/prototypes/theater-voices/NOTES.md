# Voices for the theatre: notes

A test page without a build step. A person says one sentence into the phone and turns it into the voice of a character. It answers two questions: which way of changing a voice sounds best, and do people find their way with ready voices and three sliders.

## What the page does

- One action first: "Record a sentence" (20 s at most), or "Use a file". The recording lives in the page's memory only; nothing is saved or sent.
- The sentence then loops with a figure. Six ready voices, the sliders Pitch, Size and Rough, and a button to hold for the untouched recording.
- Pitch takes Size along by half until the person touches Size. A line between the two sliders says so, and ties them again when tapped.
- Each character keeps its own voice. A mix made with the sliders stays under "Your own mix" while ready voices are tried.
- A new recording does not destroy the one before: "Back to the last one" brings it back.
- "Compare methods" is a closed part with the listening test: two settings (squirrel: pitch +10, size +5 smaller; boar: pitch -5, size 4 larger), three methods as numbers, the names behind "Which is which". "Copy result" copies times, settings, the number marked as best and the browser, never sound.
- The methods always have the same numbers; they are not shuffled.

## Files

- `render.js` lists the methods and holds the shared path: find the pitch once, change the voice, then roughness, equal loudness and limiter. `render-worker.js` runs it off the main thread, `workshop.js` is the page's side of it.
- `pitch.js` finds pitch and period marks, `resample.js` reads a sound at any speed.
- `psola.js`, `signalsmith.js` and `film.js` are the three methods, `finish.js` is what comes after each of them.
- `voice-model.js` holds the ready voices and the rule that ties Size to Pitch.
- `mic.js`, `player.js`, `figure.js`, `main.js` are the page itself. The figures need the network (three.js); without it the page works with the character's name in place of the picture.
- `made-speech.js`, `measure.js` and `sweep.js` exist for the tests and the table below. The page never loads them.
- `vendor/SignalsmithStretch.mjs` is the unchanged file of the npm package `signalsmith-stretch` 1.3.2. That package says MIT but holds no licence text; `vendor/SignalsmithStretch.LICENSE.txt` comes from the project's own repository.

## The methods

1. **Our own.** Cuts one short piece around every period of the voice. The spacing of the pieces sets the pitch, the speed at which each is read sets the size, both in one pass. Parts without a pitch (s, f, t, breath, pauses) are copied sample by sample, so they never move in time, and also do not get smaller or bigger.
2. **Signalsmith Stretch.** Works on the tones of the sound and corrects the resonances on its own. It gets the found pitch as a hint.
3. **The film chipmunk's way.** Plays faster or slower, then stretches back to the old length. Pitch and size always move together, so it follows the Pitch value and ignores Size.

4. **Signalsmith Stretch, finer.** The same with half the pitch as its hint. The engine smooths over about twice the hint when it looks for the resonances, so the whole pitch smooths them away: 0.9 semitones off in the mean against 0.4. Which of the two sounds better is open.

The sliders above the comparison use method 2.

After each: loudness brought to the same level (-18 LUFS, measured only where somebody speaks) and a limiter at 0.9. "Rough" makes the loudness flutter at a fraction of the pitch. "Old" adds a slow tremble of pitch and loudness.

## Measured

Made speech (vowels, consonants and pauses with known pitch and resonances), 5 voices from 90 to 250 Hz, pitch -8 to +12, size -6 (bigger) to +7 (smaller): 240 combinations a method. Each number is the **worst** in its row. Again with `node sweep.js`.

- **pitch off**: distance of the pitch from the wanted one.
- **size off**: distance of the resonances from the wanted place, in semitones.
- **onset off**: how far the start of a consonant moved.
- **step**: largest jump between two samples, 1 is that of the recording. A click would show here.
- **pauses**: what is left in the pauses.

### Our own: moves each period of the voice

| over all of | pitch off % | size off, semitones | onset off ms | step | peak | pauses | length off | finite |
| - | - | - | - | - | - | - | - | - |
| base Hz 90 | 0.54 | 0.7 | 0.0 | 1.04 | 0.90 | silent | 0 | yes |
| base Hz 120 | 0.39 | 0.8 | 0.0 | 1.03 | 0.88 | silent | 0 | yes |
| base Hz 160 | 0.40 | 1.0 | 0.0 | 1.06 | 0.84 | silent | 0 | yes |
| base Hz 200 | 0.28 | 2.2 | 0.0 | 1.09 | 0.73 | silent | 0 | yes |
| base Hz 250 | 0.24 | 1.6 | 0.0 | 1.03 | 0.73 | silent | 0 | yes |
| pitch -8 | 0.54 | 0.8 | 0.0 | 1.09 | 0.90 | silent | 0 | yes |
| pitch -5 | 0.48 | 0.8 | 0.0 | 1.06 | 0.90 | silent | 0 | yes |
| pitch -2 | 0.48 | 0.7 | 0.0 | 1.04 | 0.86 | silent | 0 | yes |
| pitch 0 | 0.27 | 0.7 | 0.0 | 1.03 | 0.75 | silent | 0 | yes |
| pitch 4 | 0.34 | 0.9 | 0.0 | 1.04 | 0.75 | silent | 0 | yes |
| pitch 8 | 0.32 | 0.9 | 0.0 | 1.04 | 0.64 | silent | 0 | yes |
| pitch 10 | 0.30 | 2.2 | 0.0 | 1.03 | 0.64 | silent | 0 | yes |
| pitch 12 | 0.32 | 2.2 | 0.0 | 1.03 | 0.62 | silent | 0 | yes |
| size -6 | 0.53 | 2.2 | 0.0 | 1.06 | 0.74 | silent | 0 | yes |
| size -4 | 0.53 | 2.2 | 0.0 | 1.06 | 0.79 | silent | 0 | yes |
| size 0 | 0.53 | 0.9 | 0.0 | 1.07 | 0.86 | silent | 0 | yes |
| size 3 | 0.53 | 1.6 | 0.0 | 1.08 | 0.90 | silent | 0 | yes |
| size 5 | 0.53 | 1.6 | 0.0 | 1.09 | 0.90 | silent | 0 | yes |
| size 7 | 0.54 | 0.9 | 0.0 | 1.09 | 0.90 | silent | 0 | yes |
| everything | 0.54 | 2.2 | 0.0 | 1.09 | 0.90 | silent | 0 | yes |

### Signalsmith Stretch: works on the sound's tones

| over all of | pitch off % | size off, semitones | onset off ms | step | peak | pauses | length off | finite |
| - | - | - | - | - | - | - | - | - |
| base Hz 90 | 0.34 | 1.7 | 1.8 | 2.45 | 0.81 | -78 dB | 0 | yes |
| base Hz 120 | 0.27 | 1.8 | 1.3 | 2.65 | 0.68 | -77 dB | 0 | yes |
| base Hz 160 | 0.59 | 5.8 | 1.8 | 3.21 | 0.63 | -80 dB | 0 | yes |
| base Hz 200 | 0.21 | 7.4 | 1.8 | 3.22 | 0.67 | -73 dB | 0 | yes |
| base Hz 250 | 0.36 | 7.2 | 1.8 | 3.81 | 0.54 | -73 dB | 0 | yes |
| pitch -8 | 0.59 | 7.4 | 0.5 | 1.43 | 0.81 | -79 dB | 0 | yes |
| pitch -5 | 0.55 | 6.0 | 0.5 | 1.41 | 0.80 | -78 dB | 0 | yes |
| pitch -2 | 0.51 | 4.5 | 0.5 | 1.45 | 0.77 | -84 dB | 0 | yes |
| pitch 0 | 0.25 | 3.7 | 0.3 | 1.45 | 0.66 | -92 dB | 0 | yes |
| pitch 4 | 0.43 | 3.0 | 0.8 | 2.09 | 0.62 | -78 dB | 0 | yes |
| pitch 8 | 0.25 | 4.6 | 1.5 | 2.77 | 0.61 | -77 dB | 0 | yes |
| pitch 10 | 0.24 | 3.7 | 1.8 | 3.38 | 0.60 | -77 dB | 0 | yes |
| pitch 12 | 0.29 | 4.1 | 1.5 | 3.81 | 0.54 | -73 dB | 0 | yes |
| size -6 | 0.59 | 4.6 | 1.8 | 3.81 | 0.63 | -73 dB | 0 | yes |
| size -4 | 0.53 | 4.1 | 1.5 | 3.73 | 0.65 | -73 dB | 0 | yes |
| size 0 | 0.44 | 4.1 | 1.8 | 2.48 | 0.66 | -75 dB | 0 | yes |
| size 3 | 0.34 | 6.5 | 1.8 | 2.17 | 0.72 | -76 dB | 0 | yes |
| size 5 | 0.33 | 7.4 | 1.8 | 1.77 | 0.76 | -77 dB | 0 | yes |
| size 7 | 0.33 | 7.2 | 0.8 | 1.49 | 0.81 | -78 dB | 0 | yes |
| everything | 0.59 | 7.4 | 1.8 | 3.81 | 0.81 | -73 dB | 0 | yes |

### The film chipmunk's way: faster, then stretched

| over all of | pitch off % | size off, semitones | onset off ms | step | peak | pauses | length off | finite |
| - | - | - | - | - | - | - | - | - |
| base Hz 90 | 0.35 | 0.0 | 19.3 | 1.11 | 0.64 | -105 dB | 0 | yes |
| base Hz 120 | 0.41 | 0.0 | 19.3 | 1.11 | 0.59 | -103 dB | 0 | yes |
| base Hz 160 | 0.41 | 0.0 | 19.3 | 1.10 | 0.49 | -105 dB | 0 | yes |
| base Hz 200 | 0.55 | 0.0 | 19.3 | 1.12 | 0.49 | -99 dB | 0 | yes |
| base Hz 250 | 0.53 | 0.0 | 19.3 | 1.12 | 0.48 | -100 dB | 0 | yes |
| pitch -8 | 0.38 | 0.0 | 6.0 | 0.80 | 0.64 | -113 dB | 0 | yes |
| pitch -5 | 0.35 | 0.0 | 7.0 | 0.94 | 0.63 | -111 dB | 0 | yes |
| pitch -2 | 0.37 | 0.0 | 2.5 | 1.12 | 0.62 | -110 dB | 0 | yes |
| pitch 0 | 0.25 | 0.0 | 0.0 | 1.03 | 0.61 | -109 dB | 0 | yes |
| pitch 4 | 0.19 | 0.0 | 5.8 | 0.87 | 0.59 | -107 dB | 0 | yes |
| pitch 8 | 0.37 | 0.0 | 10.8 | 0.69 | 0.58 | -103 dB | 0 | yes |
| pitch 10 | 0.48 | 0.0 | 17.8 | 0.63 | 0.56 | -101 dB | 0 | yes |
| pitch 12 | 0.55 | 0.0 | 19.3 | 0.58 | 0.55 | -99 dB | 0 | yes |
| everything | 0.55 | 0.0 | 19.3 | 1.12 | 0.64 | -99 dB | 0 | yes |

How to read it:

- Our own method has the resonances within 1 semitone for voices up to 160 Hz. Its worst value, 2.2, belongs to the 200 Hz voice with pitch +10 or more and a bigger body (size -4 and -6), a pair nobody needs often. In high voices the harmonics lie so far apart that the resonances are hard to measure at all, so a part of every "size off" from 200 Hz on may come from the measuring.
- Signalsmith Stretch is as good in pitch but moves the resonances far less reliably in voices from 160 Hz on. Its larger steps are sharper attacks, not proven clicks.
- The film method is exact in what it can do, but its consonants move by up to 19 ms.
- The tests hold our own method to: pitch 1 %, resonances 1.2 semitones (2.5 above 160 Hz), length exact, onsets 1 ms, pauses below -70 dB. The other two: pitch 2 %, onsets 25 ms, pauses below -50 dB.

Four sentences from a computer's speech engine (not in this folder), as a step closer to real speech: our own method had the right pitch in 92 to 98 % of the voiced stretches, with at most one jump by an octave a sentence. The film method was weakest at +10, with 85 to 92 %.

Work for each second of speech on one desktop PC, best of 12 runs in Node, loudness and limiter included:

- finding the pitch, once a recording: 21 ms
- our own: 14 ms
- Signalsmith Stretch: 25 ms
- film: 28 ms

In a browser on the same PC under heavy load the numbers were two to four times as high, once far higher. The times shown on the page are single first runs.

## What only an ear can decide

None of this was heard by anybody. The numbers say that pitch, resonances and timing arrive where they should, not that it sounds good. Open:

- Which of the three sounds most natural, and whether every word is still understood at "Tiny squeak".
- Whether the squirrel sounds like a small animal or like a tape played too fast.
- Whether "Rough" is a growl or a broken loudspeaker, and "Old" a tremble or a wobble.
- Whether it bothers that s, f and t of our own method stay the size of the speaker while the vowels change.
- How it holds up when the speaker acts: whispering, growling, shouting, laughing.
- Which values the ready voices should really have. They are first guesses.

## Known weak points

- At the edges of voiced sounds, 5 to 20 ms can stay at the old pitch, seen in the deepest of the four engine voices.
- Creaky voices below 50 Hz and pitches above 650 Hz are not followed; those parts stay as recorded.
- The melody of the sentence is moved but not widened. Many cartoon voices also widen it.
- The page has not run on a real phone yet. Times, microphone quality and the feel of the sliders there are open.
