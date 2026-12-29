# camera-frames.js

## Purpose

A steady run of camera frames for the specs on the AR fakes
(`ar-fakes.js`), which send a frame only when a spec asks for one. A code
needs at least five frames to stand still and ten to spend its votes. At one
frame per look of `expect.poll`, whose pauses grow to a second, each such
wait took 3 to 10 s in which the page had nothing to do.

## Public API

- `framesUntil(page, read, { timeout?, message? })`: an `expect.poll` over
  `read` that sends one frame before each look, 50 ms apart. The default
  timeout is 15 s. Fails as `expect.poll` does.
- `whileFramesCome(page, wait)`: runs `wait` while the page sends itself a
  frame every 50 ms, and stops them after it, also when it throws.
- `lockFixtureCode`, `measureWithGpsFirst`, `waitForTheGuess`,
  `enterArAndMeasure`: those of `ar-fakes.js`, with frames coming.

## Invariants & assumptions

- Outside these waits no frame comes by itself, so a spec that counts frames
  or votes still decides how many there are.
- A fake frame moves the page's frame clock by one second (`ar-fakes.js`).
  A spec that rests on that clock sends its frames itself.
- `page` has the AR fakes installed and is not loaded anew inside `wait`.

## Tests

The specs that import it: each asserts the state that its wait is for.
