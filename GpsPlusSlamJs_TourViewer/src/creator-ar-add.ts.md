# creator-ar-add.ts

## Purpose

"Add" in AR as the creator's page drives it. The button loads the late part of the page (`ar-edit-loader.ts`), makes the list (`ar-edit/ar-add-list.ts`) once and opens it.

## Public API

- `wireCreatorArAdd({ loader, host, button, label?, allowed, pressed })` returns a `CreatorArAdd`:
  - `follow()`: the page's store changed, or its buttons were drawn. While the code is on its way the button is off, busy (`aria-busy`) and reads "Opening…"; while a chosen file is read, "Reading…".
  - `endVisit()`: the list goes, also one still on its way.
- `ADD_NOT_LOADED`, `ADD_BROKEN`: what a failure says through `host.say`. Without a connection the next press tries again; code that broke off on its way needs a reload (`ar-edit-loader.ts` says why).

## Invariants & assumptions

- What is open is the store's (`creator-add-slice.ts`).
- `pressed()` runs as the list is asked for: the page gives up a station's sheet that is still on its way, or it would come over the list.
- `allowed()` is asked at the press: placing may have been locked since the button was drawn. The placement asks again when an item is chosen.
- The page calls `follow()` after `CreatorPlacement.renderButtons()`, which enables the button.
- A list given up while its code loads stays closed, and its failure is not said.

## Example

```ts
const arAdd = wireCreatorArAdd({ loader, host, button, allowed });
store.subscribe(() => arAdd.follow());
```

## Tests

`creator-ar-add.test.ts`: the wait, both failures and a second try, a visit that ended meanwhile, a locked placement.
