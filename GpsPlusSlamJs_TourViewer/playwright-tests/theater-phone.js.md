# theater-phone.js

## Purpose

What the specs of the theater page share: a phone without AR and without a microphone, and the steps of a hand that records a take.

## Public API

- `replaceTheDevice(page)` - before the page opens. It hands parts to `window.__theaterDevice`, which only the dev server's page listens to.
- `putScenes(page, scenes) -> Promise<string[]>` - writes scenes to the disk before the page opens, and gives their ids. Each has takes with a length, but no voices: it can be seen, opened, renamed and deleted, not played. `lost` puts that many recordings beside them that a later version of the page wrote.
- `watch(page)` - the phone stands still from here on, 3 m from the middle, with all of the stage on its picture.
- `figureOn(page, upM?) -> Promise<{ x, y }>` - where the only figure that is seen is on the page, px, `upM` above its feet. Rejects when none or several are seen.
- `areApart(a, b) -> boolean` - whether neither of two boxes covers a part of the other.
- `voicesPlayed(page) -> Promise<number>` - how many voices have begun to play since the page was opened.
- `voiceHeard(page) -> Promise<number>` - which voice began to play last: a number for each, the same whenever it begins again.
- `handOn(page, root?)` - `button(name)`, `isIn(state, timeout?)`, `until(press, state)`, `tap(name, state)`, `act(name)`, which records until the take is a second long, and `hold()`, which ends it. `root` names the element whose `data-flow` holds the state: another for the prototype of the page.
- Each step rejects as an `expect` does.

- `putCompany(page, players, lengthS)` - before the page opens: a scene with a take for each of any number of players, with a voice made of a buzz where they speak and a movement that stands still. It can be played and heard.

## Invariants & assumptions

- Only AR, the microphone, the loudspeaker and the save dialog are replaced. The recorder, the files, the locks, the decoder and the painted figures are the browser's own.
- The phone walks a circle of 1 m at a height of 1.5 m. Below it is a surface at 0.4 m. Only after `watch` are the figures on its picture, so that they can be touched and dragged.
- The picture has no colours: nothing is drawn of the stage.
- The voice is a tone that swells three times a second. No recording of a person is used.

## Example

```js
await replaceTheDevice(page);
await page.goto("/theater.html");
const { tap, act, hold } = handOn(page);
```

## Tests

- `theater.spec.js`, `theater-layout.spec.js`, `theater-pins.spec.js` and `theater-voice.spec.js` use it.
