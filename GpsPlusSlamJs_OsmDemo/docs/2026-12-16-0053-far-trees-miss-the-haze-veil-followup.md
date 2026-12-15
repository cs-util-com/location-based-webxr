# The far trees miss the distance haze: follow-up

**Status:** filed, not acted on. Found by reading the code and by a trial in
the browser; nothing in the app changed for it.

## What happens

`AtmosphereHaze.applyToObject` leaves every `ShaderMaterial` alone, and the
forests' stand-in trees are drawn with one. They keep three's plain fog: no
veil colour and no fade at the ground's edge. The ground below them has both,
so far trees stand dark on ground that has already turned pale. It shows most
in the painted colours, whose veil is bright, and from far above, where the
trees past 2.5 km from the eye are in view.

## What a trial showed

The haze's own patch was put on the stand-ins' materials in the running page.
It compiled, and the trees faded with the ground. At a wooded place, 2800 m
from the target, over the pixels that the trees between 3500 and 4800 m
cover:

- contrast against the bare ground: 70.6 before, 6.7 after (0 to 255);
- flicker while the camera turns by a third of a pixel a frame: 16.4 before,
  2.2 after (the bare ground itself: 0.4).

At 1500 m, over the trees between 2500 and 3500 m: contrast 70.6 and 17.4,
flicker 20.9 and 7.9.

## What it would take

- `AtmosphereHaze.apply` on the stand-ins' material when a forest batch is
  made. Its shader already has every chunk the patch looks for.
- A test that the stand-ins hold the haze, and a look at AR, which switches
  the haze to the plain fog.
- It changes far trees in **every** colour scheme, not only the painted one,
  so each scheme wants a look before and after.
