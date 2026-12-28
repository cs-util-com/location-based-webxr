# script-page.ts

## Purpose

The page of the script while a take is counted down or made with it: the text that runs along by itself, and what a hand does below it.

## Public API

- `createScriptPage(box, asks) -> { render(view | null) }` - `box` is `.acting` of `theater.html`. Throws when a part of it is missing.
  - `render` is called with every change and every frame. `null` hides the page and empties it.
  - `asks.tap` and `asks.stop` get the taps (`take-maker.ts`), `nameOf` and `colourOf` answer for an actor, `clockS` is any clock that goes on, and `isCalm` says that nothing should glide.

## Invariants & assumptions

- The page decides nothing: it draws the run of the session (`script-turns.ts`), and every tap goes to the take.
- **The line at hand always stands at the same height** (`scroll-padding-top` of the style sheet). The page glides there in 0.5 s and rests before the own turn begins (`script-follow.ts`).
  - It glides with the frames of AR and asks the browser for none: a browser may give none to a page while AR runs.
- **A finger moves the page** and has it for 2 s after it came to rest. The own turn takes it back at once.
  - An own line that is longer than the page is read by scrolling in it. It stays where the finger left it until the line is over.
- **"Done" counts when the thumb comes down,** not when it is lifted. A thumb that slides while somebody walks gives no click. A keyboard gives only the click.
- An own line that was said is a button: a tap says it again, and all that comes after it.
- While it is counted down the text can be read, and nothing below it is there.
- The lines are made anew only for another text.

## Example

```ts
const page = createScriptPage(box, asks);
page.render(textView(state, take.ranS(), take.hears()));
```

## Tests

- `script-page.test.ts` - in jsdom, with made-up places of the lines: what is printed, the words that light up, the way of the page, a finger on it, a long own line, going back, the place for the thumb.
- `theater-page-text.test.ts` - on the whole page: a take from the choice to the review.
- `playwright-tests/theater-acting.spec.js` - in Chromium: two figures are acted, one line is said again.
