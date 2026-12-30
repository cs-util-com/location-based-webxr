# `camera-to-ar-check.html` - on-phone check of the change from camera to AR

## Purpose

A prototype page that answers one question on an Android phone: when a page
first shows an ordinary camera picture (`getUserMedia`, back camera) and then,
on a tap, starts an `immersive-ar` WebXR session, how long is the change, is
the picture black in between, and does AR start at all while or just after the
camera was in use?

It is linked from nothing and is reached by typing its URL.

## Where it is served

- Site build and branch previews: `/recorder/camera-to-ar-check.html`.
- Dev server: `/camera-to-ar-check.html`.
- `?way=stop-first` (default): the camera tracks stop in the tap, then the
  session is requested.
- `?way=stop-after`: the session is requested first, the tracks stop once it
  is there.

## On the phone

1. Android Chrome with ARCore. Open the page and allow the camera.
2. Tap **Start** and watch the change. The last camera picture stays as a
   still one until AR has drawn its first frame with a pose; then a coloured
   knot hangs one metre ahead and the three times stand at the bottom.
3. Tap **End**, answer "Was the picture black in between?", and repeat, three
   times in a row.
4. Tap **Copy**. Do the same with the other way.

The first start on a phone may include the browser's own question about AR;
its time then holds the person's answer too, so read the later tries.

## What it shows

- Tap to session, tap to first frame, tap to first pose; "not reached" when a
  step did not happen.
- Every error of the camera and of AR by name, in the same list.
- The copied text adds the browser, the build and the granted features.
- The list lives until the page is reloaded; nothing is stored or sent.

## Limits

- The still picture lies in the `dom-overlay`. Whether the browser itself
  shows black before the overlay appears is what the person is asked.
- The times end when the page has drawn, not when the screen shows it.
- The three.js renderer exists before the tap, so its creation is not in the
  times. The recorder creates it after the tap, so its own start is longer.

## Invariants

- Element ids are the contract with `camera-to-ar-page.ts`.
- All CSS inline, no third-party host. One main action per screen.

## Tests

- `src/camera-to-ar-check/*.test.ts`; `playwright-tests/camera-to-ar-check.spec.js`
  opens the page with a canvas as the camera and starts without AR.
- AR itself runs only on a phone.
