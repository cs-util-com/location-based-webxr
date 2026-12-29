# left-out.ts

## Purpose

What a saved draft keeps without offering it over the opened file, as both pages
count it and say it. The rules that decide it are `authoring-draft.ts`
(`draftLeftOut`) and `settings-record-kept.ts`; this module has none, so the view
(`kept-changes-view.ts`) and the store may use it.

## Public API

- `LEFT_OUT_KINDS`, `LeftOutKind` - `gone` (changed items the file lacks),
  `changed` (changed items it has in another version), `fileless` (items whose
  own sound, picture or model is missing) and `stations` (changed stations it
  lacks).
- `LeftOut` - the ids of each kind; `NOTHING_LEFT_OUT`.
- `leftOutCounts(leftOut) -> LeftOutCount[]` - `{ kind, count }` for each kind
  that has some, in the order of `LEFT_OUT_KINDS`.
- `withoutLeftOut(leftOut, id) -> LeftOut` - without the item `id`, which the
  creator changed over this file. Stations are left as they are.
- `leftOutLine(kind, count) -> string` - why they do not show, and that they come
  back.

Pure; nothing here throws.

## Invariants & assumptions

- No line says that a change was replaced by a newer one or could not be read:
  nothing tells an older file of the tour from one that was changed elsewhere,
  and either reads like a loss.

## Example

```ts
for (const { kind, count } of leftOutCounts(open.leftOut)) {
  say(leftOutLine(kind, count));
}
```

## Tests

`left-out.test.ts`.
