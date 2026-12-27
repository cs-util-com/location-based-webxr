# look-only.ts

## Purpose

The one name of the mark that a control of the desktop's page carries when it
changes no tour. `edit-lock.ts` leaves marked parts alone while the draft
question is open. The name has a module of its own because a video's preview
sets it, and the panels it belongs to are drawn in AR too, where the lock is
not loaded.

## Public API

- `LOOK_ONLY_ATTR` - the attribute's name, `data-look-only`.

## Invariants & assumptions

- `edit.html` writes the same name by hand.
- Imports nothing.

## Examples

```ts
slider.setAttribute(LOOK_ONLY_ATTR, "");
```

## Tests

- `edit-lock.test.ts` - a control under the mark is not held.
- `edit-entrances.test.ts` - which parts carry it.
- `../ar-edit/ar-edit-imports.test.ts` - AR loads the mark and not the lock.
