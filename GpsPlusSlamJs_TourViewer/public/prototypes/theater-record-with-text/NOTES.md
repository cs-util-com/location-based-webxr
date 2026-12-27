# Theater: record a figure with its text

The recording screen of the theater page (`theater.html`) with a play loaded, and the text of the play as one part of it. The King is recorded already, the Jester is acted now, the Squirrel comes later. The page asks where the text should stand: `?v=a` or `?v=b`, also a switch at the top.

![From the left: the theater page before a take and this one; the theater page while a take is made, the band and the bubbles; the theater page after a take and this one](beside-the-theater.webp)

The theater page's camera picture is empty in these pictures, since they were made without AR.

## What both variants do

- **One tap on "Record the Jester"** opens the microphone, and the first line is there. There is no count: the first line is the person's own, and nobody waits for it.
- **The own line stands still.** The scene and everybody in it wait until one tap on the large place at the bottom, with a short vibration. No clock runs meanwhile: the red sign counts lines, not seconds, and the play head stands.
- **The King** is heard, and his words fill as he speaks. **The Squirrel** is silent, and its words fill at four syllables a second. Then it is the person's turn by itself. Two seconds before, the frame of the next own line turns solid and "You are next" stands there.
- **Told apart without colour:** the own line is black on white, large, with a thick frame, and the place for the thumb is filled. Others are white on dark with their picture, and the place for the thumb is only an outline. The next own line has a dashed frame and can be read ahead.
- **The microphone moves nothing on.** A calm ring around its sign says that a voice is heard. After the tap it is used to find where the voice begins and ends.
- **"Say it again"** goes back to the line just said, also while the King answers already. In the middle of an own line it begins that line anew. The old try is kept until the new one is said.
- **Stop, the back gesture, leaving AR and a hidden page** stop and keep all, also a line that was half said. Throwing away, recording again and leaving ask first.
- **Afterwards** the text is gone, and the voice lies on the strip, a block for each line. A tap on a block opens it large, with a grip at each end; letting go plays it. Nobody else moves when a line is cropped.
- **The King's longer pauses are striped** on his lane, and one sentence gives their sum.

## The two variants

- **a, a band at the top:** the line at hand first, what comes next below it, always in the same place.
- **b, speech bubbles:** the others' line at the figure that says it, the own one right above the thumb. The place for the thumb is a quarter of the height instead of a third, or the own line would cover faces.

**The band should be built into the app.** It is found without looking for it, it does not depend on where a figure stands or whether the phone sees it, and it leaves the stage free below it. On the smaller phone the bubble of the Squirrel lay over the King's face, and a real room will do that more often.

**The strongest case against it:** the band has nothing to do with the figures. Whoever reads at the top does not look at the King, and has to read his name to know who speaks. The bubble shows that by its place, and the own line is where the thumb is. If people look at the text all the time and never at the stage, the bubbles are the better way.

## Decided here

- **A quicker answer than planned brings the King in earlier.** He speaks 0.35 s after the tap, always. Waiting for his old gap to pass would feel like a tap that was not heard. The strip marks only pauses that became longer.
- **The time before the very first word is left out** but for half a second: nobody in the scene waits there.
- **Nobody talks into another's line** in this play. A recorded figure that cuts in needs a rule of its own: an own line ends only by a tap.
- **The Squirrel stands pale on the stage** although it has no take, so that its line has a place. The theater page shows nobody without a take.
- **No mute buttons on the strip:** their place goes to the blocks.

## Measured

`node sweep.js`: 48 spoken lines (three made voices), each with 2 s before it, a tap 0.1 to 2 s behind it, two rooms, two taps, and a page that hears of the tap 0.02 to 0.1 s late. That gives 2304 turns a row, one value changed at a time. An end counts as wrong from 0.05 s on.

- **As chosen** (8 dB over the room, a sound that begins within 0.2 s before the tap is the finger): every voice found, no word cut, no tap in a block.
- **Level over the room:** 4 to 18 dB make no difference worth naming (at most 0.2 % cut ends).
- **Tap right behind the word:** with 0.1 s between them all is well. With 0.04 s or none, the tap is in the block in 33 % of the turns: nothing separates the two sounds.
- **A page that hears of the tap late:** fine up to 0.2 s. At 0.3 s the tap is in the block in 37 %; the 0.2 s then has to grow.
- **Noise:** fine up to -40 dB. At -35 dB 2.1 % of the ends are cut and 1.3 % hold the tap.

The shape of the tap is made up: five values, falling. A real finger on real glass can be longer or softer.

In a browser (Chromium, a made microphone with hiss, spoken lines and a knock before each tap) the whole play was gone through in both variants at 390x844 and 360x740. All six lines became blocks of 2.6 to 3.2 s, also where 3 s passed before the tap. Repeating, stopping with the back gesture in half a line, going on, ending early, cropping, a refused microphone and the question before leaving were gone through too.

## Open

- **Not tried: a real phone and a real speaker.** So the vibration, the sound of a finger, the King's voice coming back through the microphone, and sunlight are open. Sound reaches the page late on a phone, and by how much is not known: a tap right behind the word could then cost its end.
- **AR was tried only as steps of the page,** with a stand-in for the session. Only the King is seen there, and the Jester not even after the take. The bubble at his head in AR has never been seen.
- **Whether anybody hits the place for the thumb without looking** needs people.
- **Many lines make narrow blocks.** Six fit well. With 30 lines the strip needs a zoom, or the arrows in the panel are the only way.
- **Reading along with the King is estimated:** his words fill evenly by syllables over the length of his voice, and a pause in it can be off.
- **The figures only sway.** The movement of the person is not recorded, and what a longer pause does to a recorded movement is not shown.
- The recording is in the memory of the page and gone with it.

## Files

- `play.js` the text, `turns.js` whose turn it is, `voice-span.js` where the voice lies in a turn, `scene.js` who sounds when and how much longer others wait. All pure, with tests.
- `text-view.js` the text, `strip.js` the strip, `crop-view.js` the panel for one line, `stage.js` the drawn room, `levels.js` loudness, `recorder.js` the recording screen for any page that brings a play and a place for its text, `main.js` this page. `sweep.js` is never loaded by it.
- `theater-script-page/` uses all of these except `text-view.js` and `play.js`'s own lines. For it `turns.js` and `scene.js` also know a line that cuts in and a way back to an earlier line; this page offers neither.
- From other prototypes: microphone, speaker, wake lock, AR and voices (`theater-prompter/`), room, figures and back gesture (`theater-flow-shared/`). The looks are copied from `src/theater/theater.css`.
