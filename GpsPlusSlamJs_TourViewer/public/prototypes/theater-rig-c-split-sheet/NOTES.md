# Theater rig C: head cut from the sheet

One front picture in, no new pictures: the figure is cut at its neck and played as two thick pieces of card with a short neck between them. `rig.js` is the rig, `rig.test.js` pins its pure parts.

## The cut

- `findNeck` looks for the row that is narrow against the widest row above and below it, in the run under the head only. It does not read `sheet.layout`.
- On the king it cuts at row 328 of 1024 (0.320) in all four poses; `layout.neck` says 0.33.
- A figure without a neck is cut at a third of its height, and `found` is false.

## How facing shows without side or back pictures

- **The card never stands long at an angle a flat picture does not survive.** `shownTurn` bends the figure's turn against the viewer: at 60 degrees the card stands at 32, at 90 at 39. Between 104 and 122 it hurries past its edge to the back.
- **From the side the figure is a three-quarter front, not a profile.** Which way it looks shows in three things: the head sits before the neck and leads, the side turned away is darker, and the card's brown edge shows there.
- **From behind there is a back without a face.** `backOf` fills each row with the colours just inside the outline, so the crown stays gold, the hair grey and the robe red. It is worked out from the front picture.
- **Tilts are the true ones from every side.** Only the turn is bent, so a nod seen from the side rotates in the picture, and a lean seen from behind goes the right way.
- From the front a flat card hides a nod, so the head also slides along the neck.

## What it does well

- Front and behind are unmistakable at both sizes, and nothing is redrawn or warped.
- Nods read from all three sides, best from the side.
- It looks like a paper puppet on purpose, because the card has a thickness.

## Where it breaks

- **Exactly beside the figure is its weakest place.** It reads as "turned that way", not as a profile, about 50 degrees short of the truth.
- **From above and beside, the turned card looks slanted,** which can be taken for a lean. It shows at squirrel size.
- **The flip is a jump in what is seen.** A slow turn through 104 to 122 degrees passes a thin card; at 113 only its edge is left, with a gap at the neck.
- **Head and body can flip at different times.** From the side, the face then sits on the body's back.
- **The neck shows its seams close up:** a small nick beside the collar, and scraps of outline when the head leads.
- **The back is only as good as the outline's colours.** A long beard becomes hair, a pattern or a backpack is lost, and hair drawn only inside the outline is missing.
- **A hand raised as high as the top of the head spoils the cut.** `findNeck` takes the head's place from the top 12 % of the figure, and a hand up there pulls it to the side. In made-up silhouettes the neck was then not found, and the figure was cut at a third of its height, beside its real neck. No pose on the king's sheet does this.
- Everything above the cut goes with the head, a raised hand or a tail beside it too.
- Only the king was seen on the stage. Small, off-centre, neckless figures and a hand beside the head are covered by made-up silhouettes in the unit test, not by real pictures. Only the idle pose is shown.

## Slider values

- Best: head alone up to 0 degrees, body at most 3 rad/s, body's part 33 %, head lag 0.10 s: the starting values.
- Where the verdict flips:
  - **Head turns alone:** at 20 degrees, seen from the side, the face already sat on the body's back for part of the look-around; at 40 the body was caught almost edge-on, and at 75 the back of the head sat on the body's front. From the front and from behind all values up to 75 looked right. If a wide dead zone is wanted, this variant loses unless both pieces flip together.
  - **Body turns at most:** at 0.5 rad/s the same mismatch comes back without a dead zone. 1.5, 3 and 12 looked alike on the look-around; a faster turn was not tried.
  - **Body's part:** at 0 the body stands stiff under a moving head, at 70 % and more the whole figure tips like a board and the cut head adds little.
  - **Head lag:** 0 to 0.4 s differ by a few pixels in stills, so stills do not settle it.

## What the screenshots showed

Stills of nods, walk and look-around from the front, side and behind at person size, and of those and the hop at squirrel size, at 412x915 and 915x412; single views and the small walk at 1440x900; one round of 16 viewing angles.

- Nods: from the front the head sinks towards the collar and rises to show the neck; from the side it tips forward and back over a leaning body; from behind the head sinks the same way.
- Walk: a small bob and sway, upright from all sides. From the side the head leads the way he walks.
- Look-around: from the front head and body turn together and the head moves over to the side he looks to; from the side the figure changes between front and back; from behind the back turns and stays a back.
- Squirrel size, seen from above: front and behind read the same. From the side the turned card is seen as slanted, so an upright walk looks like a slight lean.
- In landscape the figure is small, and front and back still tell apart by colour alone.
- Motion was judged from stills only, never from a phone in the hand.
