# Theater: record with a page of the script

The recording screen of `theater-record-with-text/` with the text as a page of a theater script. `?v=a` is paper, `?v=b` is glass, also a switch at the top. The play has 19 lines; the Jester is acted, the King is recorded, the Squirrel is not recorded yet.

![From the left: paper in an own line and while the King speaks; glass in an own line and while the King speaks](paper-and-glass.webp)

## What both variants do

- **The page:** name, words and notes in brackets, one line below the other. It takes 44 % of the height, at the upper edge. The place for the thumb is 16 % of the height, never below 96 px, and between the two the stage is free for about 195 px on the smaller phone.
- **The line at hand always stands at the same height,** with about two rows of what was said above it. The page glides there in half a second. It sets off 0.6 s before the own turn, so that it rests when the turn is there.
- **Own lines are found at a glance:** the figure's colour, larger, bold, with a thick bar at the edge. The bar, the size and the weight are there without the colour too. One that was said keeps only a frame and a small arrow.
- **Whoever speaks now** has a pointer at the edge, and the words fill. An own line at hand has a double frame; nothing fills and nothing scrolls until the tap.
- **A finger scrolls ahead;** two seconds after the page has come to rest it goes back. The own turn brings it back at once, also under a finger that still holds it.
- **A tap on an own line that was said** goes back to it and says everything from there again. Nothing is asked. The old tries stay until new ones replace them: stop and "End here" keep them.
- **Cut in:** while the King speaks and the own line comes next, the place for the thumb says so. One tap, and the own line is there; the King speaks on to his end. On the strip both lie over each other.

## The two variants

- **a, paper:** an opaque page, dark on cream, serif.
- **b, glass:** the same page, white on a dark film of 70 %. The room is seen through it, and its last 52 px melt into the stage.

**Paper should be built.** Its contrast does not depend on what the camera sees, and its last row can be read, where glass spends one or two rows on melting. The marked lines stand out about equally well on both.

**The strongest case against it:** paper hides 44 % of the camera picture completely, and the person walks while they act. Glass shows at least that something is there: an edge, a chair, a figure that is taller than expected. If people stumble or lose the King behind the page, glass is the better one, with the same text.

## Decided here

- **A line that cut in is said again together with the voice it cut into.** "Say it again", a tap on it, and going on after a stop all begin with the King's line, so that the moment can be tried anew. An overlap without the other voice would be a guess.
- **Whoever comes next waits until both are over.** A short line thrown in does not make the King silent, nor does he answer into his own sentence.
- **A tap within 0.3 s after the King began does nothing,** or the second tap of a nervous thumb would cut him off.
- **When cutting in or going back the page glides within the own line,** for half a second: nobody can know of it before the tap.
- **The marker is a little stronger than the Jester's colour on the strip;** that one is too pale on cream. Another figure needs its own.
- **No new voices:** the King's six recorded lines are enough, one of them new in this play. The Squirrel is silent.

## Measured

In Chromium with touch, a made microphone and Noto Serif, the serif of Android.

- **How many rows are seen at once,** average over the play, the first of them partly said (page at 44 %; others' lines / own lines in px):
  - 360x740: 16/19 gives 11.5, 18/21 10.2, 19/22 9.9, **20/23 9.8**, 21/24 9.1, 23/27 8.5, 28/28 7.8.
  - 390x844: 13.2, 12.0, 11.2, **11.0**, 10.5, 9.8, 8.9.
  - Chosen is 20/23: 9 to 11 rows, which are 3 to 4 whole lines of the play. At 19 px one gains next to nothing; from 25 px on the next own line is seen in only 8 of 13 places on the smaller phone, instead of 11.
- **How high the page is** (at 19/22, 360x740): 36 % gives 7.9 rows, 40 % 8.9, 44 % 9.9. A row costs about 4 % of the height.
- **Text of the phone at 130 %:** 8.0 and 8.9 rows, and the next own line is seen in 8 and 11 of 13 places. The line of three sentences still fits whole, with 34 px to spare.
- **Contrast,** from the pixels, over a white, a grey and a black picture; the lowest of the three:
  - Paper: others 16.7, own 12.2, words that are filled 9.0, what was said 6.0.
  - Glass: others 7.2, own 12.2, filled 7.2, said 5.8. All over white. In the melting 52 px it falls to nothing: text there announces, it is not for reading. With a film of 66 % what was said came to 4.3 over white, so the film must not get thinner.
- **Cutting in,** `node sweep.js`: 48 spoken lines over another voice that comes back from the speaker for 0.5 to 4 s, 192 cases a row.
  - The own voice is found with both ends as long as the other one comes back below -35 dB. At -35 dB 12.5 % of the blocks begin too early, at -30 dB 77 %: then the wait before the own line is in the block. Nothing is cut off.
  - The limit itself: -30 dB would do as well, -45 dB gives 14.6 % too early, -20 dB 23 % too late.
  - A voice 12 dB softer loses its end in 2.6 %, one 18 dB softer its beginning in 49 %.

**Gone through by touch:** the whole play in both variants at 360x740 and 390x844 and at 130 %, each with a cut and with the last line said again: 8 own lines, 8 blocks, the own line that cut in lying within the King's block. In every own line that came by itself the page stood still at the same height. Also scrolling ahead in an own line and while the King speaks, a finger that still holds the page when the own turn comes, a tap on an earlier own line, a cut that is taken back, the back gesture in a take and after it. No target is below 48 px. The page before was gone through again in both variants: it never offers to cut in.

## Open

- **Not tried: a real phone, a real room, AR.** Whether 20 px are read in one glance at arm's length while walking is the first thing to find out. In sunlight glass will be weaker than measured, since the screen itself reflects.
- **How loud the King comes back** through the microphone of a phone at full volume. Above -35 dB the block of a line that cuts in begins too early and has to be cropped, and his voice is heard twice in the scene.
- **The text size of Android** was tried as a larger root size. How a phone's own setting enlarges the text can differ.
- **Is a tap on a said line hit by mistake** while one walks and scrolls? It costs the way back to where one was. The tries are kept, but there is no "undo".
- **Does somebody who cut in wrongly expect the King's line again,** or only their own?
- **Is the small arrow enough** to tell that a said line can be tapped?
- **A long own line** of more than about 38 words does not fit the page at 100 %, and nothing scrolls in it but the finger. It needs a rule.
- Reading the whole script before the take, or while it is stopped, is not possible: the page is there only during a take.

## Files

- `play.js` the text, `script-text.js` words and notes, `follow.js` where the page stands. All pure, with tests; `cut-in.property.test.js` goes any way through the play.
- `script-view.js` the page, `script.css` its looks, `main.js` puts them into the recording screen. `sweep.js` is never loaded.
- All else is `theater-record-with-text/`: the recording screen (`recorder.js`), the turns with cutting in and going back (`turns.js`), the scene, the strip, the crop panel, the stage.
