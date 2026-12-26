# Theater: prepare a new play

What comes before acting a play in AR: who takes part, how they look, what they say. It answers three questions: does one begin with the figures or with the text, can one flat picture become a figure without any work, and what does a person see when words change after they were spoken.

Phone first. Nothing is stored and nothing is sent; a reload starts anew. `?dir=cast|text&start=nothing|handed|spoken` begins at a certain place.

## The two directions

The switch at the top keeps the play, so both can be looked at with the same one. The page of one figure, the sheet of one line and "Act it" are the same in both: only the way in differs.

- **Cast first**
  - The figures stand on a small stage, all to one scale. A tap opens one, "Add somebody" makes one.
  - The words come second, as a conversation: tap who speaks, write the line, tap the next one.
  - Good at: a name and a picture are enough, and the page looks like a play from the first tap.
  - Weak at: a long text. Writing 20 lines means choosing a speaker 20 times. The whole text can be pasted here too, but one has to go looking for it.
  - Weak at: a large cast. With more than about five figures they get small, then the stage scrolls sideways.
- **Text first**
  - The page is a sheet of paper. A name before a colon becomes a figure at once; its head stands above the text with a dashed ring until it has a picture. After one picture it offers the next figure that has none.
  - Good at: a text that exists already, and checking a play that was handed over, since all words are in sight.
  - Weak at: the empty beginning. A blank sheet with a rule about colons is a hurdle for somebody who only has a picture.
  - Weak at: the phone's keyboard hides the heads while one writes, so that names become figures is seen only afterwards.
- **Handed over:** in both everything is filled in and "Act it" is one tap away. Text first shows more of what is to be checked; cast first shows at a glance that somebody has no picture.
- **A way to join them,** not built: begin on the stage when nothing is there, and on the text when a play was handed over.

## One picture

- **The neck** is found in the outline alone (`outline.js`). It is the narrow place that has a head above it and shoulders below it. A hand is too small to be a head; below the arms a narrow place is most likely the waist.
- The figure nods twice and speaks as soon as it has a picture. The neck line is shown only on "Head".
- **A picture with a background** is noticed by its edge. One even colour can be taken away with one tap. Anything else moves as a whole card, and the page says how to get a cut-out picture.
- **The back** carries the colours just inside the outline across the figure. It is good for people in robes and coats, poor for an animal seen from the side.

### How often the neck is right

On 32 outlines drawn for this (`outlines.js`; "Neck finder" in the menu at the top right shows them all). The rows where a person would cut were written down from the drawings.

- **28 of 32 are right.** The finder of `theater-rig-c-split-sheet/` gets 25 of the same 32.
- The numbers inside the finder were set on 26 of them, of which 23 are right. The other six were drawn afterwards: 5 of 6 are right. Six are few.
- Each outline at half and full size, with three thicknesses of its line, and mirrored: 336 of 384 (88 %), against 296 (77 %).
- Wrong:
  - hair that hangs over the neck: cut below the shoulders. The page says that it sees no neck and offers the line;
  - a very small head on a wide body: cut at the waist;
  - a helmet with a plume: cut under the plume;
  - a dog from the side: 9 of 800 rows too high, at the chin.
- **For the last three the page does not know that it is wrong.** Only the nod shows it.
- Right although there is hardly a neck: a ghost and a penguin, by the guess of a third of the height.
- **What the result rests on:** the numbers were swept. How much the size of the head counts (0.35 to 0.5), how good the upper of two places must be (0.6 to 0.7) and how much less a place below the arms counts (0.25 to 0.4) change the 26 by one or two. If the narrowness counts plainly and not squared, the cap of the jester is taken for a head in most of the settings tried.
- All outlines are drawn with a clean edge. Real photos that were cut out by a phone were not tried, and are the test that counts.
- The painted jester and squirrel have one empty row between chin and neck. Pieces that close now hang together; a wider gap would lose the head.

## Talking with one picture

"How one picture talks" shows three at once with the same made-up sound: the page's figure if one is open, the jester otherwise.

- **Stretch and nod:** the head grows by up to 10 % with the loudness and leans a little. It suits every picture, also with a wrong neck. In stills it is weak; it reads as speech only while it moves.
- **Head opens:** what is above the lips lifts by up to 12 % of the head, like a lid. It is clearly speech, also when small, and comic. It needs the mouth line in the right place, which is worked out from the neck and the width of the face: within 5 % of the figure's height in the drawings that have a neck and where it was right. In the tree it was far off. A picture whose mouth is drawn shows both mouths. For an animal from the side the opening goes through the whole head.
- **Drawn mouths** are still the clearest.
- Stretch and nod is what a new figure starts with, because it is never wrong. 12 % was chosen by eye over 17 %, and 10 % is the only value tried, on a screen and not in a room.

## The text

- `text.js` reads and writes `Name (a note): words`; an empty line starts a part. A line that does not fit is kept, shown and can be given to a figure. Bold names, as AI apps like to write them, are read too.
- A line keeps its identity with other words, another name or another place, also when the whole text was edited (`play.js`). When a line is split in two, or two neighbours are both rewritten and one is added, it can go to the wrong one of them.
- A figure that only the text had made goes when its last line goes, so that a name can be corrected while it is typed.
- A name with a colon or a bracket in it is not possible. A name is at most 40 letters long.

## Words that changed after they were spoken

"Spoken once" in the menu shows it. The line is marked in the list, on the first page and while acting. In the line itself: what the voice still says, hear it, speak it anew, keep the voice, take the spoken words back. Other signs or capitals alone do not mark a line, since nobody hears them.

Open: a spoken line that goes to another figure is not marked, although another figure would now have that voice.

## What is only shown

- "Act it" leads to a picture of acting: the room is drawn, the lines are stepped through, nothing is recorded. The made-up speech stands in for every voice.
- "Examples" among the pictures is for trying this page only.
- The play's name cannot be changed here.
- It was looked at in a desktop browser at phone sizes, never on a phone with its own keyboard, gallery or back gesture.
