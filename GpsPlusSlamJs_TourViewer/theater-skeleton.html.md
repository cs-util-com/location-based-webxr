# theater-skeleton.html

## Purpose

The character maker: a person brings a drawn sheet, puts the points of the figure's rough skeleton where they belong and sees at once how it moves. The characters of this device are kept and managed here. The Tour Editor opens it in a dialog, the theater links to it, and `characters.html` leads here (`/tour/theater-skeleton.html` on the site).

## The address

- `?start=new` begins with a new character: a built-in figure is on the canvas, not the newest character, and "New character" is open.
- `?in=editor` is the page in the dialog of the Tour Editor. Without `start=new` it begins with the list open ("Rename or delete characters"): the list has no link to the editor and says instead how to get back to the tour.
- Both can come together, and are read once, when the page starts (`src/characters/maker-frame.ts`).

## What it does

- In the middle of an endless canvas is the still picture with its fifteen points, guessed at once, each with its name. Two fingers or the wheel zoom, one finger on the ground pans.
- A finger on or near a point moves it by as much as the finger moves. A dotted ring is only a guess.
- Around it eleven copies move all the time and follow each change. A copy is dragged by its body and turned by the ring at its feet.
- A tapped point says what it is for. For an arm or a leg it asks whether it moves in a walk and what is before what, where that changes anything.
- A tapped hand asks what it holds. "Something stiff" has three points: its two ends and its side, such as the corner of a blade. All between them stays in shape and moves with the hand.
- "How far it moves" goes from calm to wild. "More" has the way back to the guess, the first arrangement of the copies, and the skeleton as JSON.
- "Open a picture file", a paste or a drop takes a sheet of the character maker (4, 8 or 16 drawings), the file of a character, or a picture of one figure. A sheet is saved at once as "Guide N" and a character's file is imported with its skeleton; one figure alone is only shown. A second picture waits for the first.
- What could not be saved is there with the reason and "Save it again".
- "Choose a figure" is the library: how many characters this device has, and each with picture and age, each with rename, save as file and delete with Undo. The pencil names the one that is shown.
- "New character" says in three steps how a picture is made elsewhere. It has the description, some ideas for one, the prompt to copy, and the ways to bring the finished picture. An empty description is not copied. Beside the privacy link is the switch for error reports.
- A drawing and the talking figure are seen on dark, on light, on both, or on one of four outdoor pictures ("Seen on").
- Escape closes the open sheet, else the panel of a point. Only an Escape that the page had no use for reaches the dialog around it.
- A saved character comes with its drawings, too. They lie small beside the copies, each with its name.
- The copies of strike, cast and guard show the drawing of that name while their arms are up or the weapon comes down: bent by the skeleton where it stands as the first drawing does, or as it is, which is said there.
- The skeleton is kept on this device for each figure, and the places of the copies for all. That of a saved character goes with its file ("Save as file") and is removed with it.

## Code and tests

- `src/checks/theater-skeleton/`: `skeleton-page.ts` wires it. What is made to last is in `src/theater/`: `skeleton.ts`, `figure-skin.ts`, `figure-bend.ts`, `figure-poses.ts`, `figure-player.ts`, `posed-figure.ts`, `kept-skeleton.ts`, `held-guess.ts`.
- Looks: `design.css`, `src/theater/theater.css` and `src/checks/theater-skeleton/skeleton-page.css`.
- `playwright-tests/theater-skeleton.spec.js` drives it at a phone's size, `character-maker.spec.js` follows a sheet into the character's file and back, `editor3d-characters.spec.js` has it in the dialog of the Tour Editor.
