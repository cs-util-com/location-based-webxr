# Theater prompter: notes

One person records a small play alone, one figure after the other, and there is a text. They act one figure from the first line to the last: others' lines in grey, read silently; own lines in white, spoken. The page answers three questions: which way of moving on feels calm, where the text belongs, and how much of the other figure's voice comes back through the microphone.

Open `index.html` over https (AR, camera and microphone need it). three.js comes from the network; without it the page still works with the camera only.

## How it goes

- **Who:** King, Jester or Squirrel. Another figure is already recorded and is heard; the third is not recorded yet, and its lines pass silently for an estimated time. The one who cuts in, or is cut off, is always the recorded one.
- **Where:** AR (a tap on the floor puts the recorded figure there), the camera without a figure, or a drawn room for a desk.
- **Before each part** a card names it, says who begins and shows the person's first line. Then three beats with the text already in view.
- **While others speak** a bar runs out towards the person's turn, with "Your turn in 5 s, after two lines". The next own line is always in view.
- **The text:** the line at hand large, the next own line below, the one before small on top. A tap on the small one goes back to it; a tap on the rest goes on.
- **One round button** at the bottom also goes on. The small one at the side stops everything and opens the one sheet with all settings. After a stop the line at hand begins again.
- **Afterwards:** each line with its seconds, the scene played with its text, and two edges to drag for each own line. Letting go plays the line. The waits between the lines are left out.

## The three ways of moving on

- **Waits for you:** the line ends when enough was said for its length and then nothing for a moment. The words take the figure's colour only while a voice is heard, so they never run ahead of a silent person. Somebody who has spoken and is then quiet for 3.5 s is told that a tap goes on. A line that another figure falls into ends after 80 % of its estimated time, without any silence.
- **Fixed pace:** the words run at the estimated pace, and the line ends with its time.
- **Tap:** nothing moves until the tap.

Without a microphone the page says so, offers the last two, and records nothing.

## The estimated time

Groups of vowels / 6 a second, plus written pauses (`(pause)` is 1 s). After three own lines the person's own rate replaces the 6. `pace.js`.

**Six a second is too fast.** A speech program says these lines with 3.0 (slow voice, 120 words a minute), 3.9 (middle, 155) and 5.2 (fast, 200) groups a second. So silent lines, and own lines at a fixed pace, hurry until three own lines were heard. 4 would fit better. "Waits for you" therefore measures "enough" with 4 until it knows the person (`LISTEN_RATE`). The rate can be learned from the voice, or from the taps in "Tap"; "Fixed pace" without a microphone never learns it.

## The ear, measured

`node sweep.js` says each of the 16 spoken lines in three voices, with 0 to 1 s of hesitation in the middle and noise 20 to 45 dB below the voice: 576 cases a row. One value is changed at a time. "Too early" means that a part of the line was still to come; "never" that the person has to tap.

Chosen: quiet for 0.8 s after a full line (90 % of the estimate), rising to 2.5 s where only half was said; 8 dB over the noise of the room. Result: 0.9 % too early, 0.7 % never, 1.09 s of waiting on average.

- **Quiet time after a full line:** 0.4 s gives 1.2 % too early and 0.77 s of waiting, 0.6 s 0.9 % and 0.93 s, 1.0 s 0.3 % and 1.24 s, 1.5 s 0 % and 1.65 s. Take 0.5 for somebody who knows the lines by heart, 1.2 to 1.5 for slow and thoughtful acting.
- **Quiet time where only half was said:** this one matters most. With 0.9 s, which is nearly one quiet time for all, 15.1 % of the lines are taken away too early; 1.5 s 5.4 %, 2 s 1.0 %, 4 s 0.3 % with 1.39 s of waiting.
- **Just enough:** 0.5 of the estimate. From 0.7 on a fast speaker is never done (20.8 %).
- **Level over the room:** with noise only 15 dB below the voice added to the cases, 4 dB gives no "never", 8 dB 1.3 %, 12 dB 16.5 %, 18 dB 47 %. Take 12 only in a quiet room where steps and rustling end up as voice.
- **Hesitation:** 1 s in the middle costs 2.1 % of the lines, 1.5 s 7.6 %, 2.5 s 26.4 %. Somebody who reads each line for the first time wants a longer quiet time.
- **Noise:** good down to 15 dB below the voice (3.1 % never). At 10 dB 63 % never end: then "Tap" is the better way. Noise that swings by 9 dB to each side leaves 13.4 % open.
- **Rate of the estimate:** 3 gives 13 % never, 4 the values above, 6 12.3 % too early.

All of this is made speech, with one hesitation a line. Real voices fade, laugh and breathe; a whisper may stay below the 8 dB.

**In a browser** (Chromium with a sound file as its microphone, a fourth made voice, a pause of 0.7 s in the middle of nearly every line, "Waits for you", the whole play): the King, the Jester and the Squirrel each came to the end, all 16 own lines ended by themselves and at their end. The page went on 0.8 to 1.9 s after the last word; the longer waits belong to lines spoken faster than estimated.

## The other figure's voice in the microphone

While the person acts, the page measures how loud the recorded voice arrives. The result says it in one sentence and gives the numbers: dB of full scale, above the room, below the person's own voice. "Compare it on and off" plays one line twice into a quiet room, with echo cancellation on and off. Noise suppression stays on and automatic gain off in both. While that voice sounds, only what is 6 dB louder than its echo counts as the person's.

**No number from a real speaker exists yet:** a browser without a loudspeaker hears no echo, so only the way through the page was tried, not its values.

## What is real and what is made

- **Real:** the microphone, the recording, the listening, the camera, AR.
- **Made:** the voices of the King and the Squirrel, by the speech program eSpeak NG; `speech-levels.json` too, which holds loudness only. The program is under the GPL and not part of this page, only what it said. The play and the pictures are the project's own.
- **Kept nowhere:** the recording is in the page's memory, about 6 MB a minute, and gone with a reload.
- **Not recorded:** the person's way through the room. This page is about the text.

## Weak points

- AR was run only against a made-up phone, not on a real one. Whether the microphone, the speaker and AR get along there is open.
- "Waits for you" cannot know words. A sentence of the same length said about something else also ends the line.
- Taking the phone away from the mouth, or a loud second person, is not handled.
- A line can be repeated only by going back to it, one line at a time, and only within its part.
- The figure stands still and shows the older stand-in pictures for the Jester and the Squirrel.
- Held sideways, a low text of two lines and its button together cover more than half of the picture.

## Files

- `play.js` the text, `pace.js` the estimated time, `ear.js` when a line was said, `run.js` the way through the lines, `playback.js` the scene and its edges, `echo.js` the verdict on the echo. All pure, each with a test.
- `sweep.js`, `speech-levels.json`: the measurements above. The page never loads them.
- `sound.js`, `ear-worklet.js`, `awake.js` the devices, `stage.js` the room and AR, `prompter-view.js`, `result.js`, `words.js` what is seen, `main.js` the page.
- From other prototypes: the drawn room and its figures (`theater-flow-shared/`).
