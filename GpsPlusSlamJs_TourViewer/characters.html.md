# characters.html

**Purpose:** leads to the character maker, `theater-skeleton.html`. Characters were once made here, so saved and shared links to `/tour/characters.html` exist outside the code. Deleting the page would turn them into a 404.

## Behaviour

- An inline script calls `location.replace` with the address of the maker beside it, and with the query and the hash that came. So `?start=new` and `?in=editor` go along, and the browser's Back button does not land here again.
- Without a script the body has a plain link. There is no `<meta http-equiv="refresh">`: it would lose the query.
- It loads nothing else, sends no error reports and reads nothing of this device. The characters and the description of the next one belong to the origin, so the maker finds them.
- A Vite entry of its own (`vite.config.ts`, `characters`), so it is built and deployed.

## Linked from

Nothing in the app: every link goes to the maker itself.

## Tests

`playwright-tests/character-maker.spec.js`: query and hash, the Back button, the link without a script, characters and a description that were there before.
