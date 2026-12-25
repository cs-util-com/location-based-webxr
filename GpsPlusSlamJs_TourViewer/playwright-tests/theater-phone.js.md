# theater-phone.js

## Purpose

What the specs of the theater page share: a phone without AR and without a microphone, and the steps of a hand that records a take.

## Public API

- `replaceTheDevice(page)` - before the page opens. It hands parts to `window.__theaterDevice`, which only the dev server's page listens to.
- `voicesPlayed(page) -> Promise<number>` - how many voices have begun to play since the page was opened.
- `handOn(page, root?)` - `button(name)`, `isIn(state, timeout?)`, `until(press, state)`, `tap(name, state)`, `act(name)`, which records until the take is a second long, and `hold()`, which ends it. `root` names the element whose `data-flow` holds the state: another for the prototype of the page.
- Each step rejects as an `expect` does.

## Invariants & assumptions

- Only AR, the microphone and the loudspeaker are replaced. The recorder, the files, the locks, the decoder and the painted figures are the browser's own.
- The phone walks a circle of 1 m at a height of 1.5 m. Below it is a surface at 0.4 m. No figure is on its picture, so none can be touched.
- The voice is a tone that swells three times a second. No recording of a person is used.

## Example

```js
await replaceTheDevice(page);
await page.goto("/theater.html");
const { tap, act, hold } = handOn(page);
```

## Tests

- `theater.spec.js` and `theater-layout.spec.js` use it.
