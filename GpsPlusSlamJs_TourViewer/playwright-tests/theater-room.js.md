# theater-room.js

## Purpose

A room for the specs of the theater page: WebXR as a phone answers it. Everything above the browser's own interface is the page's and the framework's real code: the session, the stage, the camera, the hit tests and what is drawn.

## Public API

- `openTheRoom(page, { hasChair?, hasDepth? })` - before the page opens. `hasChair` puts a chair before the table, `hasDepth` lets the phone give the depth of all that is there. The microphone and the loudspeaker come from `theater-phone.js`; AR is not replaced.
- `hold(page, { eye, yaw?, pitch? })` - how the phone is held from the next frame on: metres, and degrees to the left and upwards.
- `glide(page, stops)` - the phone goes from how it is held to each stop `[seconds, held]` in turn, softly at both ends.
- `onPage(page, point) -> Promise<{ x, y } | null>` - where a point of the room is on the page, px; `null` behind the phone.
- `seenOf(page, foot, tallM) -> Promise<{ x, y } | null>` - the middle of what is seen of an upright line over `foot`, where the room can be touched; `null` when nothing is.
- `drawn(page, "ghosts" | "figures") -> Promise<number[][]>` - the feet in the room of everybody who is drawn now, pale or not, as three.js has them.
- `partOn(page, "ring" | "knob" | "dot" | "handle") -> Promise<{ x, y } | null>` - where that control of the figure at hand is on the page, px; `null` while it is not drawn. It is read from the scene that three.js draws.
- `ringOf(page) -> Promise<{ x, y, z, ringM } | null>` - the middle of the ring in the room and its radius, metres; `null` for nobody at hand.
- `fingersOn(page) -> Promise<{ go, lift }>` - fingers as the browser gets them from the glass. `go(paths, steps?)` lets one land for each path and go along it (`path(share)`, 0 to 1); they stay down until `lift()`.
- `TABLE`, `CHAIR` - where they stand: its middle, half its sides, the height of its top, metres.
- Each rejects as the page's own calls do.

## Invariants & assumptions

- The floor is at height 0, the table over a part of it. Both are level, and a hit test is answered in the frame that asks.
- The camera is 64 degrees wide along the longer side of the page, as a phone's is, so it follows a page that is turned.
- There is no picture of a camera, but the figures are drawn: the layer of the session is the page's own canvas.
- The size of the page is set before AR starts: the picture of a session keeps the size it began with.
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

- `theater-room.spec.js` and `theater-lead.spec.js` use it.
