# The night view is black with building shadows on: follow-up

**Status:** filed, not acted on. Seen in every scheme tried, so it does not
belong to one look.

## What is there

With `cityShadows=low` or `cityShadows=high` and the sun below the horizon, the
3D view is black: no building, no street, and not the region slabs either,
which glow at night without shadows.

- Steps: open `?site=heidelberg-altstadt&date=2026-06-21&time=23:30`, then the
  same link with `&cityShadows=high`.
- Without the key the darkest half of the 3D view is about 3 of 255 and the
  slabs are clearly visible; with it every pixel is 0.
- The schemes `painted` (high) and `oldtown` (low, high) do the same.
- At 08:00, 12:30 and 17:00 the shadows draw as they should. Seen on one
  desktop GPU (Direct3D 11) in Chromium.

## What to do

- Find the sun height at which it starts: at 20:00 and 21:30 the view with
  shadows still draws, dimly; at 23:30 it is gone.
- Likely places: the shadow light below the horizon (`city-shadows.ts`, the
  framework's shadow fit), a value that is not a number there, or the exposure.
- Add a test at a sun below the horizon, then check the light dialog's switch
  at night too.
