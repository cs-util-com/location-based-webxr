# theater-room.js

## Purpose

A room for the specs of the theater page: WebXR as a phone answers it. Everything above the browser's own interface is the page's and the framework's real code: the session, the stage, the camera, the hit tests and what is drawn.

## Public API

- `openTheRoom(page)` - before the page opens. The microphone and the loudspeaker come from `theater-phone.js`; AR is not replaced.
- `hold(page, { eye, yaw?, pitch? })` - how the phone is held from the next frame on: metres, and degrees to the left and upwards.
- `onPage(page, point) -> Promise<{ x, y } | null>` - where a point of the room is on the page, px; `null` behind the phone.
- `seenOf(page, foot, tallM) -> Promise<{ x, y } | null>` - the middle of what is seen of an upright line over `foot`, where the room can be touched; `null` when nothing is.
- `TABLE` - where the table stands: its middle, half its sides, the height of its top, metres.
- Each rejects as the page's own calls do.

## Invariants & assumptions

- The floor is at height 0, the table over a part of it. Both are level, and a hit test is answered in the frame that asks.
- The camera is 64 degrees wide along the longer side of the page, as a phone's is, so it follows a page that is turned.
- There is no picture of a camera, but the figures are drawn: the layer of the session is the page's own canvas.
- `seenOf` keeps 24 px from everything that can be pressed. A browser gives a tap right beside a button to that button.
- Drawing by software is slow: a spec waits for states and not for times.

## Example

```js
await openTheRoom(page);
await page.goto("/theater.html");
await hold(page, { eye: [0, 1.2, 0.7], pitch: -30 });
const at = await seenOf(page, [0, 0, 0], 1.7);
```

## Tests

- `theater-room.spec.js` uses it.
