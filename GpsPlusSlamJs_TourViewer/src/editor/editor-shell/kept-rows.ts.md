# kept-rows.ts

## Purpose

A model's notes and sections have no id in the tour format; their fields
name them by their place in the list (`note-title:1`). A text the tour
refused, kept in such a field, must not turn up in another note once a row
above is deleted. This file tells which row it belongs to after a change of
the list.

## Public API

- `keptRowOf(stations, selected, field)` -> `KeptRow | null`: the row that
  `note-title:<i>`, `note-text:<i>` or `section-name:<i>` of the model
  `selected` names, with the whole list as it is then. Null for any other
  field, and for a row or a model the tour lacks.
- `followRow(stations, row)` -> the row in the tour of now (its new `index`,
  the list of now), `null` when it is gone or cannot be told from another,
  `"elsewhere"` for a tour without the model (an undo may bring it back).
- `fieldOfRow(row)` -> its field's name; `rowGoneWords(row)` -> the sentence
  said when it is gone.

## Invariants & assumptions

- A list of the same length whose rows all stand where they stood, or still
  have all their words, was edited in place: every row keeps its number.
- Otherwise a row is found by being the only one in both lists that is
  exactly itself. Two equal rows, or a row deleted and changed at once, give
  `null`: a text is given up rather than guessed into another row.
- Nothing is reordered in either list by the editor (`model-edits.ts`); a
  reordered list would be followed by the same rule.
- Notes and sections are two lists: a change of one moves no text of the
  other.

## Examples

```ts
const row = keptRowOf(stations, "m", "note-text:1");
// note 1 is deleted ...
const now = followRow(after, row); // { ..., index: 0 }
```

## Tests

- `kept-rows.test.ts`: each change of a list one press or its undo makes.
- In the shell: `editor-shell-kept-texts.test.ts`, "a text the tour refuses for
  one of a model's rows".
