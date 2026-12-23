# `main.ts`

**Purpose:** the script of the page "GPS is a distribution, not a position". It
connects the text, the story, the picture and the reader's hand.

## Public API

- None: the blog build bundles it as the page's module script.
- `html` gets `data-now` with the name of the scene, by which `style.css`
  colours the page, and the class `touched` after the reader's first action.

## Invariants & assumptions

- **The article is readable at every moment:** without scripts, `style.css`
  hides the map and shows a still.
- A scene never changes while the reader holds the person.
- With reduced motion each scene is run to its telling end at once, and only the
  reader's own hand moves things.
- The clock stands still when the map is off the screen, the tab is hidden or
  the story is at rest.
- **Only what the reader did is announced** (`#told`), when it has come to its
  end. The caption under the map changes by itself and stays silent.
- A resize that leaves the map as it is paints nothing.
- On a low, narrow screen the map scrolls away with the page (`style.css`);
  everywhere else it stays in view.
- An element that `page.html` lacks is an error at once, with its id.

## Example

`pnpm run preview:blog --wiki <wiki clone>` and open the page.

## Tests

None of its own: it only connects modules that have tests.
