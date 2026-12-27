# Theater: pull the pauses

One person recorded a small play alone, one figure after the other. The voices do not fit together: here a gap is too long, there two talk at once. The page asks whether a finger on the timeline can turn that into a talk without touching the voices.

- **A grip sits at the end of every gap.** Pull it, and the speech behind it comes later or earlier, with all that follows. When the finger lets go, the sound around the gap is heard.
- **How a finger hits it on a narrow phone:** the grip looks slim (14 px) and is felt over 44 px. The timeline always shows about 10 s, so 0.1 s is 3 px; the small map above holds the whole play and is dragged to go elsewhere. At the edge the lanes go along while one pulls. There is no zoom to learn.
- **While pulling:** the quiet in seconds, how long after the voice before it that is, a white line around everything that comes along, everything else pale. A grip that cannot go further turns red, and so does the gap that has nothing left to give.
- **"Everyone after it" or "Only this character"** is one switch in words, under the lanes.
- **"Tidy up"** first shows what it would do, with the old and the new pause at each place, and can be played before it is kept or left.
- **"Try it with my voice"** records a King and then a Jester who hears him. Both stay in the page's memory, with their pulls: the button at the top goes between them and the play, "Record again" makes new ones, and a first back gesture warns before the page is left.
- **`?order=keep`** tries the better rule of the first weak case below.

## The rule (`pauses.js`)

`d` seconds are put in or taken out at the scene's second `g`, where the speech behind the pulled gap begins.

- Every speech in every lane that begins at `g` or later moves by `d`. One that begins up to 0.3 s before `g` belongs together with it and moves too.
- A speech that is running at `g` stays; its lane takes the change in its next gap.
- Taking out stops where the first lane has 0.1 s left between two speeches.
- In a gap the movement is stretched evenly. Beyond double length the figure stands in the middle of the gap, with a second to settle and a second to start.
- A gap that was longer than 0.5 s keeps its grip when it is pulled short. Otherwise it could be pulled shut and never open again.
- Seconds are counted from voice to voice. A block holds 0.1 s of room at each end, so blocks that are 0.1 s apart are 0.3 s of quiet to the ear, and that is the number shown.

"Tidy up" goes through the speeches in order and applies the same rule: a pause that is off by more than 0.3 s becomes 0.4 s, or what the text plans. It leaves the one who falls in on purpose, a breath inside a sentence, and gaps pulled by hand. A speech that only goes on beside the others is not waited for.

## Where the rule is wrong

### A question can come before what it asks about

![The King asks who is counting before the Squirrel counts; with the better rule he stops just after its first word](rule-order.png)

Left, the rule as it is: the Squirrel counts, the King's gap is pulled short, and he asks "Who is counting down there?" 0.5 s before the counting begins. Nothing stops him, because the Squirrel's speech was running and only its next gap is asked.

- The order of the talk is broken, and pulling the grip back does not mend it: the counting now begins after the King and moves along with him. Undo does mend it.
- **Better rule (right, `?order=keep`):** a pulled speech also stops 0.3 s after the start of the last speech that began before it. Then pulling back always gives the play of before; the property test holds for that rule, and for the plain rule only while nobody is passed.
- What it costs: a speech can no longer be pulled in front of another one, except with "Only this character".

### A listener's movement slips away from what he listens to

![The King's nod is 2.5 s late when his gap is shrunk evenly, and stays on the word when the seconds are taken out at the pulled gap](rule-listener.svg)

The King is silent from second 4 to 15 and moves all the time. Pull the Jester's first gap 3.7 s shorter and the King's gap is shrunk evenly over its whole length: what he did at the Jester's first word is seen 2.5 s after it. After "Tidy up" the worst case in this play is 2.4 s.

- **Better rule:** in the lanes of the listeners the seconds are put in or taken out where the gap was pulled, not over their whole gap. From `g` on everything is in step again by construction. This is not built; it needs a list of cuts for each gap instead of one length.

### A short gap makes a figure rush

Movement in a gap has to fit, however short the gap becomes. In the recording nobody goes faster than 0.6 m/s. After "Tidy up" the Squirrel crosses its way at 7.9 m/s, because its counting ends just before its next word; with every gap pulled shut it would be 36 m/s.

- **Better rule:** a gap whose movement would run at more than about twice its speed lets the figure go on walking into its next speech. The factor 2 is a guess.

### "Tidy up" cannot always reach the planned pause

The text plans 1.2 s before "Nobody." and it becomes 2.0 s: the Squirrel's own counting runs until just before it. The page shows the pause it reaches, not the one it wanted.

## What was measured

All of it on made-up speech; `node sweep.js` repeats the first part.

### Finding the speeches (`speech.js`)

13 spoken parts in 11 lines, two of them with a breath inside (0.36 and 0.42 s), in 15 recordings: a quiet, a normal and a loud room (0.001, 0.004, 0.012 of full scale), and the King leaking into the Jester's take with 0, 5, 10, 20 and 30 percent. One number is changed at a time.

- **As set (0.3 s, 0.1 s, level 0.1):** nothing missed, no leaked speech taken for a block, no two lines joined. The two breaths break their lines in all 15 (30 breaks). At most 70 ms of a word lie outside of its block, 40 ms with a leak of 20 percent or less. They are not lost: they are heard in the gap as recorded.
- **Quiet that ends a speech:** 0.2 s gives 70 breaks and 0.1 s gives 345. From 0.25 to 0.4 s nothing changes. 0.5 s leaves 11 breaks, 0.7 s none, and even 1.2 s joins no two lines. **0.5 to 0.7 s would be better than 0.3 s:** a shorter break is below the 0.5 s of a grip, so it cuts a sentence in two and gives nothing to pull.
- **Room around a speech:** without any, 190 ms of a word are cut; 0.05 s cuts 120 ms, 0.1 s 70 ms, 0.15 s 20 ms, 0.2 s nothing. **0.15 s would be better than 0.1 s.**
- **Level:** from 0.02 to 0.3 of the loud moments nothing is missed or added; the cut parts grow from 0.6 to 1.4 s over all 15 recordings. It is not delicate, because three times the room's noise is the lower limit anyway.
- **Gaps with a grip:** from 0.35 to 0.8 s the same 11 of 13 gaps get one.
- **A leak of 10 percent becomes a block of its own** when the page is not told that the King was heard; with his recording at hand it never does.

### Sound

- **The largest step between two samples in a gap is 0.008** over 2400 gaps pulled at random, more than 0.1 s away from the words. The untouched room alone has 0.006, the King's own voice 0.82. Nothing clicks.
- Every speech is played sample by sample as it was recorded.
- Added time is within 2.5 dB of the take's own room, measured every quarter of a second.
- Where the King leaked into a gap of the Jester, other room of the same take is laid over it. He would be heard there at the wrong moment.
- After a pull only the gaps that changed are made anew. A phone was not measured.

### Fingers

Driven by touch events in Chromium at 360x740, 412x915, 740x360 and 840x900: pulling, a pull that stops, a pull past the edge, one that is called off, a second finger, sliding the lanes beside a grip. No target is smaller than 44 px.

## What is real and what is made up

- **Real:** finding the blocks, the rule, the sound, "Tidy up", undo, the microphone.
- **Made up:** the play. The words are spoken by the speech program Flite 2.2 with its voices `rms`, `awb` and `slt`, made higher or lower, rendered once by `make-voices.mjs` and stored with 4 bits a sample (`voices.bin`, 209 kB). Flite and these voices come under the free licence of Carnegie Mellon University: it allows any use and distribution, and asks to keep its notice with the program. The program is not part of this page, only what it said. Room noise and leak are added when the page loads, so that the measurements can vary them.
- **Made up too:** the movement (`movement.js`), and the text with its planned pauses (`play-text.js`).
- With one's own voice the figures only stand and turn a little: no movement is recorded, and there is no text, so an overlap on purpose cannot be told from a mistake and "Tidy up" pulls both apart.

## What is weak

- No person has tried it, and nothing was heard on a phone. A machine's voices have cleaner borders than a person's.
- A loud noise, a laugh or a cough becomes a block like a word.
- The leak is learned from the loudness alone. Somebody who speaks during more than two thirds of the other's words may lose a soft word.
- With one's own voice the second take is set back by the delay that the browser names. A microphone's own delay is not in it: the Jester may lie some hundredths of a second late.
- Words in a short block are cut off at 360 px; the full words are over the figure while it speaks.
- While a gap is long its beginning is outside of the picture; the seconds and the map have to do.
- The middle of a gap is where a figure comes to rest, also when it is halfway through a step there. It stands with its feet on the ground, but the calmest moment nearby would look better.
- Everything on the page works without the figures, but they need three.js from the network.

## Files

- `pauses.js` the rule, the movement in a gap, tidying (`pauses.test.js`); `speech.js` finding the speeches; `sound.js` the sound of a lane (`sound.test.js` for both)
- `play-text.js`, `made-take.js`, `adpcm.js`, `voices.js`, `voices.bin`, `make-voices.mjs`: the made-up recording; `sweep.js`: the measurements
- `timeline.js` the lanes and their fingers, `stage.js` and `movement.js` the figures, `player.js` the sound's clock, `own-voice.js` the two takes (`own-voice.test.js`), `main.js` the page
- `play-doc.js` a recording with all that is worked out from it, `cast-view.js` the figures at one moment with their words: `../theater-timeline-2/` uses them too
- From other prototypes: the figures, the undo and the microphone
