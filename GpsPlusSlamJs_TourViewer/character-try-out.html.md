# character-try-out.html

## Purpose

A prototype page: someone who has just made a character (`theater-skeleton.html`) sees how it looks and moves in the AR theater before they use it in a play. A build entry linked from nothing (`/tour/character-try-out.html` on the site).

## The address

- `?v=a` a finger moves the figure (the default), `?v=b` the phone does, `?v=c` a small play. The switch at the top goes between them.
- `?character=<id>` chooses a saved character by its library id, or `builtin:king`, `builtin:jester`, `builtin:squirrel`. Without it the newest saved one is chosen, and the King when there is none. The page keeps both values in the address.

## Markup contract

- `#stage` holds the one canvas and `#hint`; it is `aria-busy` while the chosen character is not on it.
- `#hold` is the place that lets the phone be the head; hidden where the phone is not.
- `#faces` is filled by the page; `#none` links to the maker; `#note` says what is wrong with a character.
- `#talk` is a toggle.

## Styles

`design.css`, then `src/theater/theater.css`, then `src/checks/character-try-out/character-try-out.css`.

## Code and tests

- `src/checks/character-try-out/`: `try-out-page.ts` wires it. `NOTES.md` there says what each variant does and what was found.
- `try-out-page.test.ts` runs this markup in jsdom; `playwright-tests/character-try-out.spec.js` drives the page.
