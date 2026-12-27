# inspector-fields.ts

## Purpose

The item inspector's small DOM pieces: elements, typed fields, number fields, chip groups and icon buttons. They are shared by the dock (`shell-inspector.ts`) and the kinds' panels (`../kind-panels/`).

## Public API

- `el(tag, className, text?)`: an element of `tag` with the class `className` (required; `""` for none) and, given, its text.
- `fixed(value, digits)`: a number as the inspector shows it.
- `fieldId()`: a page-unique id for a field and its label or count (one counter shared by every inspector piece).
- `iconButton(icon, label, act)`: an icon button with `data-act`, its label as `aria-label` and title.
- `labelled(label, value, shown?)`: a row (`div.f`) of a `<label>` tied to `value` (given a fresh `fieldId()` here) and `shown` (the value, or a box holding it).
- `NOT_SAVED` ("Not saved"): the words for a text that stands in its field and is not in the tour, here and in the long text's writer.
- `markNotSaved(input, on)`: those words under the field's row (beside a title in the head), read with the field by a screen reader (`aria-describedby`), and `data-not-saved` on the field for its border. Off takes all of it away again.
- `oneLine(value)`: `value` on one line, each run of line breaks with the spaces around it one space (what `typed` shows, and the inspector head's name of a pin text).
- `typed(field, value, className)`: a one-line text input under a field name (`data-field`), which `inspector-host.ts` commits; a value of several lines is shown, and taken as its default, on one line. No textarea is made here.
- `numberBox`, `numberField(label, field, value, unit)`, `lineField(label, field, value, placeholder)`: labelled fields.
- `chipGroup(label, act, choices, current)`: a label plus a radio-like chip row (`data-act="<act>:<value>"`, `aria-pressed`).

## Invariants & assumptions

- Pure DOM builders, with no state apart from the id counter. They were moved out of `shell-inspector.ts` unchanged, so the DOM they make is the same as before.
- They never commit a field: they only set `data-field`, and `inspector-host.ts` writes it.

## Examples

```ts
const size = numberField("Size", "size", fixed(2.5, 2), "m");
const [label, chips] = chipGroup(
  "View",
  "view",
  [{ value: "placed", label: "Placed" }],
  "placed",
);
```

## Tests

Covered through their users: `shell-inspector.test.ts`, `../kind-panels/kind-panels.test.ts` and `editor-shell.test.ts`.
