# page-button.ts

## Purpose

A button of the theater page as a value: its words, whether it runs, whether it can be tapped. Used by the views in AR and outside.

## Public API

- `startButton(state, kind, [label, doing], isUsable?) -> StartButton` - the button that starts `kind` of `page.busy`; `kind` is `null` for one that only opens or asks. `doing` is its label while that runs. `isUsable`: whether there is what it needs, an open scene unless given.
- `troubleOf(state) -> Trouble | null` - what is not on the disk and the button that writes it again; `null` when everything is there.
- None throws.

## Invariants & assumptions

- One thing at a time: while something runs, or the page is on its way to another scene, no such button can be tapped.

## Example

```ts
startButton(state, "log", ["Save the log", "Writing the log"], true);
```

## Tests

- `start-view.test.ts`, `page-view.test.ts` - through the views.
