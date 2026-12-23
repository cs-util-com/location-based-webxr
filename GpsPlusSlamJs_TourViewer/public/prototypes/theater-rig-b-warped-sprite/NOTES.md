# Variant B: one warped picture

The whole figure is one picture on a grid of 24 by 40 cells. `rig.js` moves the grid's points; nothing is cut apart and no new picture is needed.

## The answer to the flat card

- **The picture never turns away.** It stands square to the viewer from every side, so it can not become a thin card. Which way he faces is drawn into it instead, from the angle between his look and the viewer.
- **Up to a quarter turn** he narrows by at most 24 % (the head 8 %), leans towards the side he looks to, and his face and the front of his robe slide that way while the outline stays. It stops there: at 90 degrees it still reads as a quarter view, not as a profile. A full wrap round a cylinder would be the bent picture that must not happen.
- **Past a quarter turn he shows his back:** hair, crown and robe without a face. The back is made from the front picture, by carrying the colour just inside the outline across, so any character of a sheet gets one. The change comes at 110 degrees and goes back at 95, so a look along the border does not flicker.
- **Nods and leans** are split by the viewer's side: across the line of sight they turn the head about the neck; along it they shorten the head and slide the face down.

## What it does well

- The feet, the size and the outline are steady from every side; no gap or seam can open at the neck.
- A nod reads from all three viewpoints, and from the side it points the way he looks.
- It needs only the idle picture, so it works with characters that exist already.

## Where it breaks

- **No profile.** From the side he looks past the viewer at an angle, with both eyes showing.
- **From behind, left and right are weak:** only the lean and the narrowing tell them apart, as the back has no features.
- **The change from face to back is a hard swap.** It was judged in stills, not in motion.
- **One picture has one side.** The head decides which. When head and body differ, a look over the shoulder shows the front of the robe too, though the body faces away.
- **The back is plain:** the hem's white band and the sleeves are lost. An outline that is very different on its two sides, such as an arm held out, was not tried.
- On the side he looks to, the white cut edge gets thin and the crown's outer point narrow, most of all in a nod seen from the side.
- It shows the idle pose only; the talking poses are not used.

## Slider values

- **Best:** head turns alone up to 0 to 20 degrees, body turns at most 3 rad/s, body's part 33 %, head lag 0.1 s: the starting values, with a small dead zone allowed.
- **The verdict would flip at:**
  - a dead zone somewhere between 20 and 60 degrees (both tried; the limit is not found): at 60, seen from 135 degrees round, a look back shows the front of a body that faces away. A rig with a separate head is better there;
  - a body turn of about 1 rad/s or less, for the same reason, while the body trails the head. At 0.5 the look-around already shows a body that lags; the limit of 1 is an estimate;
  - a body's part near 100 %: the 20 degree lean tips him over like a board. At 0 % the head alone bends, which still reads;
  - the head lag hardly matters: 0 and 0.4 s look nearly the same in stills of the walk.
- **Fixed numbers in `rig.js` that the verdict rests on too:** the face's slide (0.34; at 0.4 the eye on the far side crowded the outline, near 0, not tried, only the lean would show the look) and the head's shortening in a nod (0.42; at 0.55 the crown looked crushed). Each was tried at those two values only.

## What the screenshots showed

Seen at 412x915, 915x412 and 1440x900, and as close-ups of the nods, walk and look tracks from the front, side and behind at both sizes.

- **Look:** from the front he plainly looks right, then left. From the side he shows his back when he looks away and his face when he looks towards the viewer. From behind only the head's lean changes sides.
- **Nods:** the clearest track. From the side the crown dips forward, from the front the face sinks and the head gets shorter, from behind the crown sinks.
- **Walk:** the step shows as a small stretch and squash. It is slight in stills, at the squirrel's size most of all.
- **Squirrel size:** the face, the back and a nod stay readable on the phone. In landscape the figure is small and the look from behind is hard to tell.
- **Fixed on the way:** the crown's points tore apart, since each row was warped by its own outline (rows near each other now share one); cuffs and ink lines ran across the back as stripes (a stripe of a few rows is now left out).
