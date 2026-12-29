# theater.html

## Purpose

Act out a scene with a phone: one person plays a character with their voice and by moving the phone, and sees it played back in AR, the voice coming from the figure. Served at `/tour/theater.html`; no page links to it yet.

## What it does

- Start page: the open scene is the large card, the others are tiles below it, or beside it on a phone held sideways. A tap on a tile opens that scene.
  - "Start AR" stays at the lower edge, the only filled button. Below it the page asks for headphones once somebody plays along: without them the microphone hears those takes, and the first voice is in the second one's take as well.
  - The card draws who plays and when, and says whether there is a copy of the scene and whether something changed since. "Save a copy" is beside that.
  - "Who plays" on the card opens the page on which the cast is put together.
  - "New play" and "Open a file" are above the tiles. A new play opens that page with an empty stage; when nobody is added it leaves no scene behind. A file becomes a new scene beside the others and is open at once.
  - A scene that another version of this page made cannot be opened. It can be deleted from the list, after one question.
  - Behind the three dots: the name, what a copy holds, the log, and what can be deleted.
  - The first time there is nothing but what the page is for and the ways to begin. When the scenes on the phone cannot be read, it says so and offers another try.
- Cast page: everybody who plays, side by side and to one scale. "Add somebody" offers the characters saved on this phone, the built-in ones, a picture file and the character maker. "Act it" goes into AR.
  - A tap on somebody opens them, large: they nod twice and speak, which shows whether the head was cut in the right place. Name, picture, neck and height can be changed, and an even background taken away.
  - Below the stage one quiet line leads to the text of the play, which nobody needs: typed, pasted or out of a file, `Name: words` line by line. Names that nobody has are asked about on one sheet and come onto the stage without a picture. The text is taken when its page is left; one that cannot be used yet waits beside the play. A prompt for an AI app outside can be copied; the page asks none.
  - Undo and redo are for all of that. Somebody with takes is removed only after a question that counts them.
  - The back gesture closes what lies on top.
- In AR: put the stage on the floor, tap a name on the strip, record, watch, keep. Then the next character, while the ones before play along.
- Three characters: a king and a jester as tall as a person, played from inside, and a squirrel that is led like a puppet, 0.6 m in front of the phone, while its lines are spoken: it walks along with the phone, ducks when that is pressed down and jumps when it swings up from there, also onto a chair. It is seen all the while. It stands on whatever is below it, a table or the floor.
- With a text the take runs along with it. A page of the script stands above the stage, the own lines in the colour of the character, and one place for the thumb below: "Done" when an own line is over, "Cut in" while the voice before it still speaks.
  - The others speak and move when their line comes. A line that nobody recorded passes by estimate. An own line waits for the person.
  - "Say it again" goes back to the last own line, a tap on an earlier one to that. The failed try stays in the recording and is skipped when the take is played.
  - Keeping the take also moves the others to the times at which they were heard; one undo takes back both.
  - Before the take the page says about how long the text is, where the take will end when it does not fit, and who was recorded without the text and stays silent. Somebody with as many speeches as lines can be matched after a look at them.
- A take ends by resting a thumb on the screen, after 3 minutes, or when anything interrupts it.
- A take that was interrupted, also by a crash, is there the next time and waits for a decision.
- A figure that stood in the wrong place is put elsewhere by hand: open the takes or pause, touch the figure, and drag it to the floor, the table or the chair where it belongs. Two fingers size and turn it. That sets a pin at the play head, a numbered dot on the strip; the first one moves the whole way along, and between two pins the figure goes over by itself.
- When each voice speaks can be changed on the open strip: two fingers zoom, a finger moves a speech with all that comes after it, and a tap on one gives it two handles that crop it. Every change is heard at once.
  - What is cropped stays in the recording and in a saved file, which the page says.
- At a pin the figure can look at another one or tilt its head, and the pin can be removed. Each change is saved at once and can be undone.
- A take that is deleted can be brought back until the page is closed or the bin is emptied.

## Behaviour

- Recordings stay in this browser on this phone. No recording is sent; the saved file is the copy that travels. It holds the voice and movement of the takes that were kept or not decided about. Reports of errors are sent, without any of a take.
- `?script=glass` lets the room be seen through the page of the script.
- `?lead=0` asks for no depth and carries small figures stiffly in front of the phone.
- `?voice=raw` turns off the browser's voice processing. The settings of the sound are those of `src/theater/hearing.ts`.
- Needs Chrome on an Android phone with Google Play Services for AR. Without AR the page says so; saving still works.
- The page opens with the scene used last. A scene without a name is called by day and time.
- A second copy of a scene that is here already is marked as a copy; the first one is not.
- Behind the three dots, outside of AR, things can be deleted for good: the takes in the bin, recordings that cannot be read, or the whole scene. Each asks first, names what goes, and offers the file where it holds any of it. A file from which a recording could not be opened again is saved, says so, and does not count as a copy. A deletion that is interrupted is finished when the page opens the next time.
- Two tabs cannot have the same scene open: the second one says so.

## Code

- `src/theater/theater-page.ts` draws the page, `theater-director.ts` runs the flow, `start-page.ts` and `start-view.ts` are the page before and after AR and its words, `page-view.ts` holds the words in AR, `design.css` type, surfaces and buttons, `theater.css`, `cast.css` and `acting.css` where things are (no class is styled at large in two of them: they dress one page), `cast-page.ts` and `cast-view.ts` the page of who plays, `text-page.ts` and `text-view.ts` its text.
- **Colours for a host:** all that the page adds to `design.css` are the `--theater-*` variables in the first block of `theater.css`. A rule for `:root` sets others, wherever it stands. The lanes have six colours, by the place of a character in the scene.

## Tests

- `src/theater/theater-page.test.ts`: this file in jsdom, with the phone replaced.
- `playwright-tests/theater.spec.js`: a take survives a reload in the middle of it, a second one is recorded while the first plays, nothing of them is left after the scene is deleted, a saved scene is opened again and played, and fifteen scenes fit a phone held either way and one that is unfolded, in Chromium without AR.
- `playwright-tests/theater-cast.spec.js`: a play with figures of its own, from the first picture into AR, in Chromium.
- `playwright-tests/theater-text.spec.js`: a text is pasted, brings somebody new, is there after a reload and is taken out, at three sizes, in Chromium.
- `playwright-tests/theater-acting.spec.js`: two characters are acted with a text, the second one hears the first and says a line again, and both are there after an undo and a reload, in Chromium without AR.
- `playwright-tests/theater-layout.spec.js`: strip, dock and the main button as in the prototype, at three sizes, with a picture of both, and the page alone with the word that the browser may clear the recordings.
- What only a phone can show: the stage on a real floor, a real microphone, where a voice seems to come from.
