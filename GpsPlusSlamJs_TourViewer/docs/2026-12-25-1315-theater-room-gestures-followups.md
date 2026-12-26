# AR theater: what is left around moving figures and opening scenes

Status: open. Nothing here loses a recording. Found by reading the code and by tests in a browser with a fake AR device; none of it was seen on a phone yet.

## Moving figures in the room

- **Reach:** a figure can be dragged up to the shared default of 30 m (`src/ar-edit/`), while a room needs about 10 m. Far away a finger moves it only slowly, so it is not thrown there by accident. A shorter reach needs a fake camera with a true scale in the tests first: with the present one 29 tests fail at 10 m.
- **Onto a sofa in one go:** a figure that is dragged keeps its height. To put it on a sofa it has to be lifted, too. A help that offers the surface below, and never forces it, is conceivable.
- **A phone on its side whose picture does not turn along:** a figure outside of the picture, or one that stands about as high as the phone, cannot be dragged, and the page says that it is too far away.
- **Refusals without a word:** a touch behind an open sheet, or one that comes too soon after another, does nothing and says nothing. The log names both.
- **Small beside large:** a small figure that stands inside a large one can be covered by the large one's ring. Tapping the same place again takes the next figure, and the names in the strip always work.
- **Several at one place:** figures that share one place flicker where their pictures cut each other.
- **Strip over the handles:** the strip at the lower edge can hide a dot of the ring or the height handle.
- **Playing a character again:** where the takes are open, the first tap on a name takes the figure at hand and the second one plays the character. Nothing on the page says so.
- **A new take before it is kept:** its figure cannot be moved. The page says that the take has to be kept first, and a person who wants to place it right away has to read that.
- **Between two takes** of one character, with a pause in which it stands about, it still goes over to the next one shortly before that begins. Two pins make a slow way of it only where both belong to the same take.

## Sound

- **A pause of the sound clock** in the middle of a take is only noted in the log. Smallest remedy: store when and how long in `take.json`, and offer to repeat the take once the gap grows by more than 0.15 s. Rests on one recording, in which voice and movement still agreed within about 0.07 s.

## Setting the stage down

- **One side only:** the scene turns along with whoever walks around the ring, so from every side the same side of it is seen. How it looks from elsewhere is seen only after it was put down.
- **In a bright room** the ghosts, which are drawn at 35 %, may be hard to see. They were looked at over a dark page only.
- **The delay of 0.15 s** with which they follow rests on a made-up tremble (`src/theater/stage-aim.ts.md`).

## Voices below a sheet

- **Six characters on a phone held upright:** the strip shows between four and five lanes and three to four rows of the settings; the rest is scrolled to. Nothing but the cut edge says so.
- **A long name** is cut off in its lane.
- **A mute that was forgotten** is seen in a thin strip only by its paler lane, which has no button there.

## Start page

- A voice in several files whose first file is empty is judged differently by the list and by opening the scene.
- A scene that was opened from a file says "No copy saved yet", although the file is a copy.

## Tests

- `reuseExistingServer` can serve the pages of another checkout when two of them test on one machine.
- `playwright-tests/theater-pins.spec.js`: the drag of the king with one finger moves nothing in most runs on a fast machine (4 of 6, with and without what the strip and the stage gained since). After a wait of 0.4 s before the drag it is all of them, so it is no tap that comes too soon. Likely, but not verified: by then a control is drawn where the finger lands, which turns or sizes the figure instead.
- `playwright-tests/theater-voice.spec.js` has one assertion at 360x740 that depends on timing.
