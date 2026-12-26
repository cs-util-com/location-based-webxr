# Theater: the timeline, round 2

The play of `../theater-pauses/`, with the same voices, sound and rule. One person recorded all the figures alone and now corrects when each voice speaks. Every change is heard at once, so that one can listen whether the pause sounds natural.

## The same in all three

- **It plays by itself.** After every change, undo and redo included, it plays from 2 s before the changed gap and goes on until the pause button. While the finger is down nothing plays. A new change stops the playing and starts it again before its own gap. A tap on the line with the number, or on a grip, plays that place again.
- **A gap** is counted from the last voice of anybody to the next one, and is marked over all lanes. Its seconds stand above the lanes while one pulls. Red stripes: they talk at once.
- **A speech** is moved by its block or by the grip before it. That is one rule: what comes after moves along, and nobody goes before a voice that began earlier.
- **Crop:** a tap on a speech gives it a handle at both ends. What stays is heard when it was heard before, and only the pause beside it changes. The part that is cut is pale while one crops, and the words in it are silent. It can be taken back up to the block as it was found.
- **Zoom:** two fingers, from the whole play to 2 s across. "Whole play" shows all, "Back" returns. Below 12 px a second one finger only looks around: a tremble would move a speech by a tenth of a second there.
- **The natural pause** of 0.4 s draws a pull that is within 9 px of it, at most 0.12 s; the number turns orange.
- **The edges of the screen are left to the phone:** lanes end 18 px before the right one, names stand at the left one. After a change, the first back gesture warns instead of leaving.

## What differs

- **A: the head stands still** in the middle and the lanes run under it. Sliding the lanes is moving through the play, so the stage always shows what is under the middle. A speech has to be held for a third of a second, or be tapped first, before it can be moved.
- **B: the head runs over the lanes.** A slide on a speech moves it at once. Above is the whole play with a window: slide it to go elsewhere, pull its ends to zoom, tap beside it to play there. After a change the lanes stay where they are, also when the head has left them: the grip waits where the thumb is.
- **C: gap by gap.** As B, but a tap on a gap opens it large: the voice before and the voice after with waves and words, one slider from the shortest possible pause to 3 s or more, play again, the gap before and the next. Each one that is opened is played.

Another third variant was thought about: the text of the play as a list, with the pauses between its lines. It needs a text, and this recording can also be made without one. C needs only the sound.

## Which one to build: C

It holds all of B, and it is the only one that leads through a play from the first pause to the last. On the slider a second is about twice as wide as on the lanes at their first size, and the thumb does not have to hit anything.

**The strongest case against it:** there are two places that change the same pause. In B the grip already waits under the thumb while one listens, so the large view may save nothing, and it costs a second screen with its own buttons. It also takes away the tap that plays from an empty place in a lane; only the ruler, the blocks and the overview still do that. And it shows two voices: a third one that talks in between is not seen. If people who try it close it after one gap, B is the better one.

**Against A:** after a change the lanes run away from under the finger, and before a long pause the grip is out of sight as soon as it plays. The whole play fits only into half of the width. **Against B alone:** a finger that wants to slide the lanes and hits a speech moves it; undo is the answer to that.

## What the real strip needs to take this over

`src/theater/timeline-strip.ts` draws takes, always the whole scene, and one finger drags the head. It would need:

- a view of its own (`view.js` can be taken as it is) in place of its fixed scale, and its touch area kept through every redraw as it is now;
- speeches inside a take. A take has its pauses already; a crop at both ends of a speech is new;
- room for pins, which lie on the same lanes, and lanes that go up and down when there are more than three. Neither was tried here.

## What was measured

Driven by touch events in Chromium at 390x844 and 360x740, in all three variants, and looked at in pictures:

- **Two fingers:** the moment between them stays within 2 px; the page itself does not zoom. The smallest view is 2.0 s across.
- **Playing by itself:** starts 2.0 s before the end of the voice before, and still runs 5 s later. Three voices are started for each change, none twice.
- **From letting go to the start of the sound:** 0.11 to 0.14 s on a desktop, 0.33 to 0.39 s with a processor slowed down 4 times, 0.57 to 0.65 s with 6 times. Making all gaps anew took 0.32, 1.3 to 1.5 and 1.8 s; now only those that changed are made.
- **Also:** a pull that is called off, a second finger during a pull, sliding on after a finger lets go, crop and back, undo and redo, muting while it plays, the switch between variants with all changes kept. No button is smaller than 44 px.
- Property tests hold for zoom about a point, limits, sliding on, moving, cropping, snapping and where the playing starts.

## What is open

- **Nobody has tried it, and no real phone was used:** neither the feel of the two fingers, nor the phone's own back gesture, nor the sound. Not tried on an iPhone or in Safari.
- **Values that rest on one guess:** 2 s before the gap, 0.12 s and 9 px of snapping, a third of a second to lift a speech, 12 px a second. None was varied.
- A crop does not close the hole that it leaves. Closing it would keep the pause as it was; which one people expect has to be asked.
- A speech cannot be made longer than the block that was found. Up to 70 ms of a word can lie outside of it.
- Where two voices begin within 0.3 s of each other they move together, so the pause between those two cannot be changed.
- "Only this character", "Tidy up" and one's own voice are not on this page; `../theater-pauses/` has them.
- An undo stays available after a switch of the variant, but all changes are gone when the page is closed.

## Files

- `view.js` which part of the play is seen (`view.test.js`), `edit.js` move, crop, snap and where to listen (`edit.test.js`)
- `lanes.js` the lanes, their fingers and the overview, `gap-desk.js` one gap large, `main.js` the page
- From `../theater-pauses/`: the rule, the sound, the voices, the player, the figures
