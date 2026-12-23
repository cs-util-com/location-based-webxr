# reading-edit-flow.ts

## Purpose

The page's run of an edit that reads first: Paste and Duplicate (`edit-main.ts`'s `pasteSelection`,
`duplicateItemSelection` and `duplicateFolderSelection`). It shows the work
running, says how it ended, and never says an edit was made before the
tour holds it.

## Public API

- `runReadingEdit(flow): Promise<void>` - while `flow.running()` (another
  Paste or Duplicate still runs) it runs nothing and says
  `EDIT_STILL_RUNNING` as a toast: the key that asked for it gets the
  answer the Edit menu's title gives. Otherwise it runs `flow.run()` with
  `flow.busy(true)` and a held working toast (`flow.toast(working, true)`,
  marked `aria-busy="true"`); both go however the run ends, a throw
  included (the throw then rejects `runReadingEdit`). Then:
  - a tour switched meanwhile (`flow.current()` false): nothing said;
  - a refusal (`{ kind: "refused", reason }`): `flow.refresh()`, then
    the reason as a toast;
  - a made edit: `flow.refresh()`, then `flow.made(result)`.
- `ReadingEditFlow<T>` - what the page passes: `working`, `run`, `current`,
  `running`, `busy`, `toast`, `refresh`, `made`.
- `EDIT_STILL_RUNNING` - "A paste or a duplicate is still running", the
  words of that toast and of the Edit menu's Paste and Duplicate titles
  meanwhile (`editor-shell.ts` imports it).
- The toast `flow.toast` returns is used only through `setAttribute` and
  `remove` (the module's own `WorkingToast` type).

## Invariants & assumptions

- Pure of the DOM and the store: the page passes its own toast and its
  store's `duplicating` flag (`edit-main.ts`'s `readingEditOnPage`).

## Examples

```ts
await runReadingEdit({
  ...readingEditOnPage(mine, "Pasting..."),
  run: () => mine.paste(plan),
  made: (pasted) => toast(`Pasted ${String(pasted.objects.length)} copies`),
});
```

## Tests

`reading-edit-flow.test.ts`: the busy toast and flag around a made edit, a
refusal said (an unreadable picture), a throw still clearing both, a
switched tour said nothing, and an edit asked for while another runs saying so and running nothing.
