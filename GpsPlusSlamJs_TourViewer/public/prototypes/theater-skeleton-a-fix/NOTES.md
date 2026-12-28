# Theater skeleton, variant A: already moving, then fix

The figure is seen moving before anybody marks anything. Only when it moves
badly does a person open its skeleton. The core is
`../theater-skeleton-shared/`; its `NOTES.md` tells how the figure bends.

- **First screen:** the figure acts the demo path. "Looks good" keeps the skeleton, "Fix" opens it.
- **Who:** the name at the top opens the list: characters saved on this device, a picture file, the built-in ones. The newest saved character is shown first.
- **Fix:** the still picture with a stick figure. Its own right is orange, its own left is blue.
  - A pull takes the nearest point up to 90 px away, and the point moves as far as the finger. The magnifier shows the bare picture at that spot.
  - A hollow point is one the guess was not sure of.
  - The small copy goes on moving. It jumps to a look round or to the walk, whichever shows the moved point.
  - A tap on an arm or a leg asks: swings or stays, and in front or behind. A dotted line stays with the body.
  - "More points" adds the crown, hips, elbows and knees.
- **Kept** in `localStorage` for each figure. "Copy" gives the skeleton as JSON.

## What to look at on a phone

- Whether 90 px is right for a thumb. Only a mouse pointer was tried.
- How quickly the small copy follows. It is built again about every 120 ms, from a picture of 300 px, which takes about 50 ms on a desktop computer.
- Where points are close to each other, a finger that lands between them may take the wrong one. Undo brings it back.
